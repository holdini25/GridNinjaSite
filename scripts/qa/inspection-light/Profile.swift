// Read-only, system-wide counters sampled beside the Blender process. These
// indicate machine load and pressure. They cannot assign work to a process.
import Foundation
import IOKit

guard CommandLine.arguments.count == 2, let pid = Int32(CommandLine.arguments[1]) else { exit(2) }
let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOAccelerator"))
guard service != IO_OBJECT_NULL else { exit(3) }
defer { IOObjectRelease(service) }

while kill(pid, 0) == 0 {
    var pressure: Int32 = 0
    var length = MemoryLayout<Int32>.size
    guard sysctlbyname("kern.memorystatus_vm_pressure_level", &pressure, &length, nil, 0) == 0,
          let values = IORegistryEntryCreateCFProperty(service, "PerformanceStatistics" as CFString, nil, 0)?.takeRetainedValue() as? NSDictionary,
          let percent = values["Device Utilization %"] as? NSNumber,
          let bytes = values["In use system memory"] as? NSNumber else { exit(4) }
    let sample: [String: Any] = [
        "time": Date().timeIntervalSince1970,
        "gpuUtilizationPercent": percent, "acceleratorBytes": bytes,
        "thermalState": ProcessInfo.processInfo.thermalState.rawValue,
        "memoryPressureLevel": pressure
    ]
    var row = try JSONSerialization.data(withJSONObject: sample, options: [.sortedKeys])
    row.append(10)
    FileHandle.standardOutput.write(row)
    Thread.sleep(forTimeInterval: 0.25)
}
