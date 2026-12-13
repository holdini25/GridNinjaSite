// Private, deterministic Metal ray dispatch. Python supplies verified geometry
// and receiver points, never untrusted user-uploaded models.
import Foundation
import Metal

enum BakeError: Error { case device, malformed(String), allocation, command, inconsistentField }

func input(_ name: String, stride: Int, limit: Int) throws -> Data {
    let data = try Data(contentsOf: URL(fileURLWithPath: name))
    guard !data.isEmpty && data.count % stride == 0 && data.count <= stride * limit else {
        throw BakeError.malformed(name)
    }
    return data
}

func allocate<T>(_ value: T?) throws -> T {
    guard let object = value else { throw BakeError.allocation }
    return object
}

func execute(_ command: MTLCommandBuffer) throws -> Double {
    command.commit()
    command.waitUntilCompleted()
    if let error = command.error { throw error }
    guard command.status == .completed else { throw BakeError.command }
    return 1000 * (command.gpuEndTime - command.gpuStartTime)
}

func bake() throws {
    let started = ProcessInfo.processInfo.systemUptime
    guard let device = MTLCreateSystemDefaultDevice(), device.supportsRaytracing else { throw BakeError.device }
    guard CommandLine.arguments.count == 2,
          var samples = UInt32(CommandLine.arguments[1]), (1...16384).contains(samples)
    else { throw BakeError.malformed("sample count") }
    let geometry = try input("triangles.bin", stride: 36, limit: 24000)
    let probes = try input("probes.bin", stride: 32, limit: 65536)
    let lights = try input("lights.bin", stride: 48, limit: 3)
    guard lights.count == 144 else { throw BakeError.malformed("three rectangular emitters required") }
    // Only the private replay opts in. This process owns a single device and
    // queue. Never include capture overhead in the candidate timings.
    let capture = ProcessInfo.processInfo.environment["GN_CAPTURE_BAKE"] == "1"
    if capture {
        let manager = MTLCaptureManager.shared()
        guard manager.supportsDestination(.gpuTraceDocument) else { throw BakeError.device }
        let descriptor = MTLCaptureDescriptor()
        descriptor.captureObject = device
        descriptor.destination = .gpuTraceDocument
        descriptor.outputURL = URL(fileURLWithPath: "Inspection.gputrace")
        try manager.startCapture(with: descriptor)
    }
    defer { if capture { MTLCaptureManager.shared().stopCapture() } }
    let count = probes.count / 32
    func gpuInput(_ data: Data) throws -> MTLBuffer {
        try data.withUnsafeBytes { raw in
            try allocate(device.makeBuffer(bytes: raw.baseAddress!, length: raw.count, options: .storageModeShared))
        }
    }

    let library = try device.makeLibrary(URL: URL(fileURLWithPath: "Inspection.metallib"))
    let pipeline = try device.makeComputePipelineState(function: allocate(library.makeFunction(name: "bake")))
    let queue = try allocate(device.makeCommandQueue())
    let triangles = MTLAccelerationStructureTriangleGeometryDescriptor()
    triangles.vertexBuffer = try gpuInput(geometry)
    triangles.vertexStride = 12
    triangles.vertexFormat = .float3
    triangles.triangleCount = geometry.count / 36
    triangles.opaque = true
    let scene = MTLPrimitiveAccelerationStructureDescriptor()
    scene.geometryDescriptors = [triangles]
    let sizes = device.accelerationStructureSizes(descriptor: scene)
    let structure = try allocate(device.makeAccelerationStructure(size: sizes.accelerationStructureSize))
    let scratch = try allocate(device.makeBuffer(length: max(1, sizes.buildScratchBufferSize), options: .storageModePrivate))
    let build = try allocate(queue.makeCommandBuffer())
    build.label = "GridNinja / fixed rack geometry"
    let encoder = try allocate(build.makeAccelerationStructureCommandEncoder())
    encoder.build(accelerationStructure: structure, descriptor: scene, scratchBuffer: scratch, scratchBufferOffset: 0)
    encoder.endEncoding()
    let buildTime = try execute(build)

    let source = try gpuInput(probes), emitters = try gpuInput(lights)
    let output = try allocate(device.makeBuffer(length: count * 16, options: .storageModeShared))
    func trace() throws -> (milliseconds: Double, field: Data) {
        let command = try allocate(queue.makeCommandBuffer())
        command.label = "GridNinja / plug direct irradiance and visibility"
        let tracer = try allocate(command.makeComputeCommandEncoder())
        tracer.setComputePipelineState(pipeline)
        tracer.setAccelerationStructure(structure, bufferIndex: 0)
        tracer.setBuffer(source, offset: 0, index: 1)
        tracer.setBuffer(emitters, offset: 0, index: 2)
        tracer.setBuffer(output, offset: 0, index: 3)
        tracer.setBytes(&samples, length: 4, index: 4)
        tracer.dispatchThreads(MTLSize(width: count, height: 1, depth: 1),
                               threadsPerThreadgroup: MTLSize(width: pipeline.threadExecutionWidth, height: 1, depth: 1))
        tracer.endEncoding()
        let duration = try execute(command)
        return (duration, Data(bytes: output.contents(), count: count * 16))
    }
    let first = try trace()
    var measured = [Double]()
    for _ in 0..<3 {
        let result = try trace()
        guard result.field == first.field else { throw BakeError.inconsistentField }
        measured.append(result.milliseconds)
    }
    try first.field.write(to: URL(fileURLWithPath: "field.bin"), options: .withoutOverwriting)
    let receipt: [String: Any] = [
        "device": device.name, "supportsRaytracing": device.supportsRaytracing,
        "metal4": device.supportsFamily(.metal4), "simdWidth": pipeline.threadExecutionWidth,
        "activeProcessors": ProcessInfo.processInfo.activeProcessorCount,
        "physicalMemory": ProcessInfo.processInfo.physicalMemory,
        "unifiedMemory": device.hasUnifiedMemory, "workingSetLimit": device.recommendedMaxWorkingSetSize,
        "allocatedBytes": device.currentAllocatedSize, "accelerationStructureBytes": structure.size,
        "buildMilliseconds": buildTime, "warmupMilliseconds": first.milliseconds,
        "measuredMilliseconds": measured, "traceMilliseconds": measured.sorted()[1],
        "elapsedMilliseconds": (ProcessInfo.processInfo.systemUptime - started) * 1000,
        "thermalState": ProcessInfo.processInfo.thermalState.rawValue,
        "triangles": triangles.triangleCount, "samples": samples, "probes": count
    ]
    let json = try JSONSerialization.data(withJSONObject: receipt, options: [.prettyPrinted, .sortedKeys])
    try json.write(to: URL(fileURLWithPath: "metal.json"), options: .withoutOverwriting)
}

do { try bake() } catch {
    FileHandle.standardError.write(Data("Inspection bake failed: \(error)\n".utf8))
    exit(1)
}
