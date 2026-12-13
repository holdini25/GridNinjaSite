import { expect, test, type Page } from "@playwright/test"

async function checkCase(page: Page, id: string, request: number, outcome: string) {
  const decision = page.locator("#decision-brief")
  const record = `demo-01-${id}/v1.0.0`
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Can you commit another ${request} MW?`)
  await expect(decision.locator("article")).toHaveAttribute("data-scenario", id)
  await expect(decision.getByRole("status")).toContainText(outcome)
  await expect(decision.locator(".gn-case-basis a")).toHaveAttribute("href", `/evidence/assessments/${record}`)
  await expect(decision.locator(".gn-case-links a").nth(1)).toHaveAttribute("href", `/downloads/assessment/${record}/pdf`)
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
    const examples = page.getByRole("navigation", { name: "Read another synthetic example" })
    for (const id of ["a", "b", "c", "d"]) {
      await expect(examples.getByRole("link", { name: new RegExp("Example " + id.toUpperCase()) })).toHaveAttribute("href", new RegExp("scenario=" + id))
    }
  } finally {
    await page.close()
  }
})
