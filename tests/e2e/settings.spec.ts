// M1: the oven rate can be changed (validated, persisted, shown after reload).
import { expect, test, type Locator } from "@playwright/test";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  viewportWidth,
  waitForHydration,
} from "./helpers";

// The form streams in and then hydrates; typing before that can merge with the old value.
async function fillRate(field: Locator, value: string) {
  await waitForHydration(field);
  await field.fill(value);
  await expect(field).toHaveValue(value);
}

test("the oven rate can be changed and survives a reload", async ({ page }) => {
  // The rate is shared state, so only one viewport changes it.
  test.skip(viewportWidth(page) !== 1280, "writes shared settings; one viewport only");
  await page.goto("/settings");
  const field = page.getByLabel("Oven rate (Rs. per hour)");
  await expect(field).toHaveValue(/^\d+\.\d{2}$/);

  await fillRate(field, "165.5");
  await page.getByRole("button", { name: "Save oven rate" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved: Rs. 165.50 per hour");

  await page.reload();
  await expect(page.getByLabel("Oven rate (Rs. per hour)")).toHaveValue("165.50");
  await expect(page.getByText(/Last changed .* by E2E Admin\./)).toBeVisible();

  // Put the plan's rate back for other runs.
  await fillRate(page.getByLabel("Oven rate (Rs. per hour)"), "150");
  await page.getByRole("button", { name: "Save oven rate" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved: Rs. 150.00 per hour");
});

test("an invalid oven rate shows an error linked to the field", async ({ page }, testInfo) => {
  await page.goto("/settings");
  const field = page.getByLabel("Oven rate (Rs. per hour)");
  await fillRate(field, "0");
  await page.getByRole("button", { name: "Save oven rate" }).click();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(/The oven rate must be more than Rs\. 0/);
  await expect(field).toBeFocused();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  await fillRate(field, "150.555");
  await page.getByRole("button", { name: "Save oven rate" }).click();
  await expect(field).toHaveAccessibleDescription(/at most 2 decimal places/);
});
