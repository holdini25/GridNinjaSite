import AxeBuilder from "@axe-core/playwright"
import { scrollFacilityIntoView, chooseFacilityStillImage, openAssessmentControls, settleFacilityActivity, waitForFacilityReady, expectFacilityAutomaticAcquisition } from "../support/facility-viewer"
import { expect, test } from "@playwright/test"
import { assessCanvasObservation, observeProductionCanvas } from "../support/canvas-mutation-window"
import { validateSelectedFacility } from "../../scripts/facility/build-selection.mjs"

test.describe("facility inspection", () => {
  test("a browser receives the approved decoded model through negotiated HTTP compression", async ({ page }) => {
    const { manifest: facilityManifest } = await validateSelectedFacility()
    const model = facilityManifest.files.find(file => file.file === "facility.glb")!
    await page.goto("/robots.txt")
    const result = await page.evaluate(async path => {
      const response = await fetch(path, { cache: "no-store" })
      const bytes = await response.arrayBuffer()
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
      return {
        status: response.status,
        decodedBytes: bytes.byteLength,
        sha256: Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join(""),
      }
    }, `/assets/facility/${facilityManifest.release}/${model.file}`)
    expect(result).toEqual({ status: 200, decodedBytes: model.bytes, sha256: model.sha256 })
  })

  test("native automatic loading or an explicit software fallback preserves assessment quantities", async ({ page }, testInfo) => {
    await page.addInitScript(() => { window.__GN_FACILITY_DIAGNOSTICS__ = true })
    const models: string[] = []
    page.on("request", request => { if (new URL(request.url()).pathname.endsWith("/facility.glb")) models.push(request.url()) })
    await page.goto("/demo?interactive=1")
    const inspector = page.getByTestId("facility-inspection")
    await scrollFacilityIntoView(inspector)
    await expectFacilityAutomaticAcquisition(page, inspector, models)
    await waitForFacilityReady(page, inspector)
    const caption = await page.getByRole("region", { name: "Fixture B decision", exact: true }).textContent()
    await expect(page.getByRole("region", { name: "Fixture B decision", exact: true })).toContainText("7.0 MW")
    await expect(page.getByRole("region", { name: "Fixture B decision", exact: true })).toContainText("5.8 MW")
    for (const name of ["Power", "Cooling", "Storage", "Workloads"]) {
      await inspector.locator(".facility-systems").getByRole("button", { name, exact: true }).click()
      await expect(page.getByRole("region", { name: "Fixture B decision", exact: true })).toHaveText(caption!)
    }
    const canvas = inspector.locator("canvas")
    expect(await canvas.evaluate((element: HTMLCanvasElement) => element.__gnFacilitySnapshot!().drawCalls)).toBeLessThanOrEqual(39)
    expect(await canvas.evaluate((element: HTMLCanvasElement) => element.__gnFacilitySnapshot!().triangles)).toBeLessThanOrEqual(60_000)
    await settleFacilityActivity(page, inspector, testInfo)
    await inspector.getByLabel("Display options", { exact: true }).focus()
    await page.keyboard.press("Enter")
    await expect(inspector.getByRole("button", { name: "Use still image", exact: true })).toBeVisible()
    await inspector.getByRole("checkbox", { name: "Equipment motion" }).focus()
    await page.keyboard.press("Escape")
    await expect(inspector.getByLabel("Display options", { exact: true })).toBeFocused()
    await expect(inspector.getByRole("button", { name: "Use still image", exact: true })).toBeHidden()
    await expect(inspector.getByRole("button", { name: "Workloads", exact: true })).toHaveAttribute("aria-pressed", "true")
    await chooseFacilityStillImage(inspector)
    await expect(page.locator("canvas")).toHaveCount(0)
    await expect(inspector.getByRole("button", { name: "Explore in 3D" })).toBeFocused()
    await page.waitForTimeout(1_600)
    await expect(inspector).toHaveAttribute("data-phase", "poster")
  })

  test("normal production rendering exposes no diagnostic snapshot or per-frame DOM mutations", async ({ page }, testInfo) => {
    await page.goto("/demo?interactive=1")
    const inspector = page.getByTestId("facility-inspection")
    await scrollFacilityIntoView(inspector)
    await waitForFacilityReady(page, inspector)
    const { manifest: facilityManifest } = await validateSelectedFacility()
    await expect(inspector).toHaveAttribute("data-release", facilityManifest.release)
    const observation = await inspector.locator("canvas").evaluate(observeProductionCanvas)
    const assessment = assessCanvasObservation(observation, facilityManifest.profile.engineering!.rendering)
    await testInfo.attach("canvas-mutations", { body: Buffer.from(JSON.stringify({ observation, assessment })), contentType: "application/json" })
    expect(assessment.failures).toEqual([])
    expect(assessment.diagnostics).toEqual({ hook: "undefined", framesAttribute: false, mutations: [] })
  })

  test("reduced motion, fixture D, keyboard selection and reset retain authoritative records", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/demo?scenario=d&perspective=engineering")
    const inspector = page.getByTestId("facility-inspection")
    await scrollFacilityIntoView(inspector)
    await waitForFacilityReady(page, inspector)
    await inspector.locator(".facility-settings summary").click()
    await expect(inspector.getByRole("checkbox", { name: "Equipment motion" })).toBeDisabled()
    await expect(inspector.getByRole("button", { name: "Pause", exact: true })).toHaveCount(0)
    await inspector.locator(".facility-systems").getByRole("button", { name: "Cooling", exact: true }).focus()
    await page.keyboard.press("Enter")
    await expect(inspector).toContainText("missing")
    await expect(page.getByTestId("assessment-summary")).toContainText("Unknown")
    if (await inspector.getAttribute("data-night-inspection")) {
      await inspector.getByTestId("facility-contextual-inspector").locator("summary").filter({ hasText: /^Evidence$/ }).click()
      await expect(inspector.getByRole("link", { name: "Read this versioned decision brief" })).toHaveAttribute("href", /demo-01-d\/v1.0.0/)
    } else await expect(inspector.getByRole("link", { name: /published decision brief/ })).toHaveAttribute("href", /demo-01-d\/v1.0.0/)
    await openAssessmentControls(page)
    await page.getByRole("button", { name: "Reset example" }).click()
    await expect(inspector).toHaveAttribute("data-scenario", "b")
    await expect(inspector.locator('.facility-systems [aria-pressed="true"]')).toHaveCount(0)
    const scan = await new AxeBuilder({ page }).include('[data-testid="facility-inspection"]').withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()
    expect(scan.violations).toEqual([])
  })

  test("failed transfer restores poster, requires explicit retry and closes stale loads", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.addInitScript(() => Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true, effectiveType: "4g" } }))
    await page.route("**/facility.glb", route => route.abort())
    await page.goto("/demo?interactive=1")
    const inspector = page.getByTestId("facility-inspection")
    await scrollFacilityIntoView(inspector)
    await inspector.getByRole("button", { name: "Explore in 3D" }).click()
    await expect(inspector).toHaveAttribute("data-phase", "failed")
    await expect(inspector.locator(".facility-poster")).toBeVisible()
    await expect(page.getByRole("region", { name: "Fixture B decision", exact: true })).toContainText("7.0 MW")
    await page.unroute("**/facility.glb")
    await inspector.getByRole("button", { name: "Retry 3D" }).click()
    await expect(inspector).toHaveAttribute("data-phase", "ready")
    await chooseFacilityStillImage(inspector)
    await page.route("**/facility.glb", async route => { await new Promise(resolve => setTimeout(resolve, 1_000)); await route.continue().catch(() => {}) })
    await inspector.getByRole("button", { name: "Explore in 3D" }).click()
    await chooseFacilityStillImage(inspector)
    await page.waitForTimeout(1_200)
    await expect(inspector).toHaveAttribute("data-phase", "poster")
    await expect(inspector.locator("canvas")).toHaveCount(0)
  })

  test("Save-Data blocks automatic downloads while manual activation works", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true, effectiveType: "4g" } }))
    const models: string[] = []
    page.on("request", request => { if (request.url().endsWith("facility.glb")) models.push(request.url()) })
    await page.goto("/demo?interactive=1")
    const inspector = page.getByTestId("facility-inspection")
    await scrollFacilityIntoView(inspector)
    await page.waitForTimeout(1_700)
    expect(models).toEqual([])
    await inspector.getByRole("button", { name: "Explore in 3D" }).click()
    await expect(inspector).toHaveAttribute("data-phase", "ready")
    expect(models).toHaveLength(1)
  })
})
