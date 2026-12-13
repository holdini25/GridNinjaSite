import { expect, test, type Page } from "@playwright/test"

async function checkCase(page: Page, id: string, request: number, outcome: string) {
  const decision = page.locator("#decision-brief")
  const record = `demo-01-${id}/v1.0.0`
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Can you commit another ${request} MW?`)
  await expect(decision.locator("article")).toHaveAttribute("data-scenario", id)
  await expect(decision.getByRole("status")).toContainText(outcome)
  await expect(decision.locator(".gn-case-basis a")).toHaveAttribute("href", `/evidence/assessments/${record}`)
  await expect(decision.locator(".gn-case-links a").nth(1)).toHaveAttribute("href", `/downloads/assessment/${record}/pdf`)
  const navigation = page.locator("a[data-sample-brief]")
  await expect(navigation).toHaveCount(3)
  for (const link of await navigation.all()) {
    await expect(link).toHaveAttribute("href", id === "b" ? "/demo#decision-brief" : `/demo?scenario=${id}&version=1.0.0&perspective=business#decision-brief`)
  }
  await expect(page.locator(".gn-home-secondary-button")).toHaveAttribute("href", `/demo?scenario=${id}&version=1.0.0&perspective=business#decision-brief`)
  await expect(page.locator(".gn-home-figure-inspect")).toHaveAttribute("href", `/demo?scenario=${id}&version=1.0.0&perspective=business&activate=1#facility-construction`)
  await expect(decision.getByTestId("capacity-scale")).toHaveCount(id === "d" ? 0 : 1)
}

test("the request, service minimum and cooling records govern a single decision", async ({ page }) => {
  await page.goto("/")
  await checkCase(page, "b", 7, "REPAIR")
  await page.locator(".gn-case-review summary").click()
  await page.getByRole("radio", { name: "Unspecified" }).press("ArrowRight")
  await checkCase(page, "c", 7, "REJECT")
  await expect(page.locator(".gn-home-decision")).toContainText("1.2 MW")
  await expect(page.locator(".gn-case-answer")).toContainText("0.7 MW short of the 6.5 MW minimum")
  await expect(page.locator(".gn-case-links")).toBeVisible()
  await page.getByRole("combobox", { name: "Request" }).selectOption("a")
  await checkCase(page, "a", 5, "ALLOW")
  await expect(page.locator(".gn-home-decision")).toContainText("0.8 MW")
  await page.getByRole("radio", { name: "Missing" }).check()
  await checkCase(page, "d", 5, "NO-PROOF")
  await expect(page.locator(".gn-case-reading dd").nth(1)).toHaveText("Unknown")
  await page.goBack()
  await checkCase(page, "a", 5, "ALLOW")
  await page.goForward()
  await checkCase(page, "d", 5, "NO-PROOF")
})

test("rapid changes restore the last condition for each request", async ({ page }) => {
  await page.goto("/")
  const request = page.getByRole("combobox", { name: "Request" })
  await page.getByRole("radio", { name: "6.5 MW" }).check()
  await request.selectOption("a")
  await page.getByRole("radio", { name: "Missing" }).check()
  for (const value of ["b", "a", "b", "a", "b"]) await request.selectOption(value)
  await checkCase(page, "c", 7, "REJECT")
  await request.selectOption("a")
  await checkCase(page, "d", 5, "NO-PROOF")
})

test("the initial screen and all four brief destinations work without JavaScript", async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false })
  try {
    await page.goto("/")
    await checkCase(page, "b", 7, "REPAIR")
    const illustrations = page.locator("#solutions .gn-editorial-thumbnail img")
    await expect(illustrations).toHaveCount(2)
    for (const image of await illustrations.all()) {
      await image.scrollIntoViewIfNeeded()
      // Firefox does not settle page-side promises with scripting disabled.
      // Check that real pixels can be drawn from the loaded, visible source.
      await expect(image).toBeVisible()
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => {
        if (!img.complete || !img.naturalWidth || !img.naturalHeight) return false
        const context = document.createElement("canvas").getContext("2d")!
        context.drawImage(img, 0, 0, 1, 1)
        return context.getImageData(0, 0, 1, 1).data[3] > 0
      })).toBe(true)
    }
    const examples = page.getByRole("navigation", { name: "Read another synthetic example" })
    for (const id of ["a", "b", "c", "d"]) {
      await expect(examples.getByRole("link", { name: new RegExp("Example " + id.toUpperCase()) })).toHaveAttribute("href", new RegExp("scenario=" + id))
    }
  } finally {
    await page.close()
  }
})

test("the complete modeled result fits the laptop opening and remains readable with enlarged text", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/")
  await expect(page.locator(".gn-case-answer")).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId("capacity-scale")).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 320, height: 844 })
  await page.addStyleTag({ content: "html { font-size: 200% !important }" })
  await page.getByRole("combobox", { name: "Request" }).selectOption("a")
  await page.getByRole("radio", { name: "Missing" }).check()
  await checkCase(page, "d", 5, "NO-PROOF")
  await page.locator(".gn-case-review summary").click()
  const outside = await page.locator(".gn-home-hero :is(h1, h2, h3, p, dt, dd, select, summary, a, label)").evaluateAll(elements =>
    elements.filter(node => {
      const rect = node.getBoundingClientRect()
      return rect.left < -1 || rect.right > innerWidth + 1 || node.scrollWidth > node.clientWidth + 1
    }).map(node => node.textContent))
  expect(outside).toEqual([])
  const status = await page.locator(".cinematic-status").boundingBox()
  expect(status).toBeTruthy()
  for (const selector of [".cinematic-toggle", ".gn-home-figure-inspect"]) {
    const control = await page.locator(selector).boundingBox()
    expect(control?.y).toBeGreaterThanOrEqual(status!.y + status!.height - 1)
  }
})

test("a refused history change leaves the published selection and links intact", async ({ page }) => {
  await page.goto("/")
  await page.getByRole("radio", { name: "6.5 MW" }).check()
  await page.evaluate(() => {
    window.history.pushState = () => { throw new DOMException("History unavailable", "SecurityError") }
  })
  await page.getByRole("radio", { name: "Unspecified" }).click()
  await expect(page.getByRole("radio", { name: "6.5 MW" })).toBeChecked()
  await expect(page.locator("#decision-brief").getByRole("status")).toContainText("could not be changed")
  await expect(page.locator(".gn-case-basis a")).toHaveAttribute("href", "/evidence/assessments/demo-01-c/v1.0.0")
})

test("changing the request after Back uses the conditions from that history entry", async ({ page }) => {
  await page.goto("/")
  const request = page.getByRole("combobox", { name: "Request" })
  await page.getByRole("radio", { name: "6.5 MW" }).check()
  await request.selectOption("a")
  await page.getByRole("radio", { name: "Missing" }).check()
  await request.selectOption("b")
  await checkCase(page, "c", 7, "REJECT")

  await page.goBack()
  await checkCase(page, "d", 5, "NO-PROOF")
  await page.goBack()
  await checkCase(page, "a", 5, "ALLOW")
  await page.goBack()
  await checkCase(page, "c", 7, "REJECT")

  // This earlier 7 MW entry predates the missing cooling records.
  await request.selectOption("a")
  await checkCase(page, "a", 5, "ALLOW")
  await page.goBack()
  await checkCase(page, "c", 7, "REJECT")
  await page.goForward()
  await checkCase(page, "a", 5, "ALLOW")
})

test("the two buyer illustrations load as their cards approach, with space reserved", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  const requests: string[] = []
  page.on("request", request => {
    const asset = new URL(request.url()).pathname.split("/").at(-1) ?? ""
    if (/^(ai-workload|colocation-hall)-\d+\.webp$/.test(asset)) requests.push(asset)
  })
  await page.goto("/")
  await page.getByRole("radio", { name: "6.5 MW" }).check()
  await expect(page.locator(".gn-case-answer")).toContainText("REJECT")
  expect(requests).toEqual([])
  for (const name of ["ai-cloud", "colocation"]) {
    const slot = page.locator(`#solutions [data-artwork-slot="${name}"]`)
    const size = await slot.evaluate(node => node.clientHeight)
    await slot.scrollIntoViewIfNeeded()
    await slot.locator("img").evaluate((img: HTMLImageElement) => img.decode())
    expect(await slot.evaluate(node => node.clientHeight)).toBe(size)
  }
  expect(requests).toHaveLength(2)
})

test("the iPhone opening keeps every decision clear of Safari's expanded bars", async ({ page }) => {
  // The 390 × 844 iPhone capture reserves 47 px for status and 85 px at
  // the bottom. Use the unobstructed region, without hiding browser chrome.
  await page.setViewportSize({ width: 390, height: 712 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/")
  await page.evaluate(() => document.fonts.ready)
  const request = page.getByRole("combobox", { name: "Request" })
  for (const scenario of ["b", "c", "a", "d"]) {
    if (scenario === "c") await page.getByRole("radio", { name: "6.5 MW" }).check()
    if (scenario === "a") await request.selectOption("a")
    if (scenario === "d") await page.getByRole("radio", { name: "Missing" }).check()
    await expect(page.locator(".gn-home-decision")).toHaveAttribute("data-scenario", scenario)
    const layout = await page.evaluate(() => {
      const controls = Array.from(document.querySelectorAll(".gn-home-actions a, .gn-case-controls :is(select,input)"))
      return {
        scroll: window.scrollY,
        width: window.innerWidth,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        targets: controls.map(el => el.getBoundingClientRect().height),
        bottom: document.querySelector(".gn-case-answer")!.getBoundingClientRect().bottom,
        axis: document.querySelector(".gn-scale-axis")?.getBoundingClientRect().bottom,
      }
    })
    expect(layout.scroll).toBe(0)
    expect(layout.width).toBe(390)
    expect(layout.overflow).toBe(0)
    expect(layout.targets).toHaveLength(5)
    expect(Math.min(...layout.targets)).toBeGreaterThanOrEqual(44)
    expect(layout.bottom, scenario).toBeLessThanOrEqual(712)
    if (scenario === "d") expect(layout.axis).toBeUndefined()
    else expect(layout.axis, scenario).toBeLessThanOrEqual(712)
  }
  await page.goto("/demo")
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator("[data-decision-question]")).toBeInViewport({ ratio: 1 })
})
