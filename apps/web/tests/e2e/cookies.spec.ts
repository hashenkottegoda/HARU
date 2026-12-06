// /cookies/, the sample feature: the page renders at every width, passes axe, and lists the
// cookie types from the database (or says none are ready yet). Photos come from the public
// image route, which refuses anything that isn't a listed cookie's id.
import { expect, test } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow } from "./helpers";

test("lists the cookies, passes axe and never scrolls sideways", async ({ page }, testInfo) => {
  await page.goto("/cookies/");
  await expect(page.getByRole("heading", { level: 1, name: "Our cookies" })).toBeVisible();
  await expect(page.locator(".flavours, .cookie-empty").first()).toBeVisible();
  await expect(page.getByText("Loading the cookies…")).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
});

test("the image route answers 404 for an id that isn't a listed cookie", async ({ request }) => {
  for (const id of ["not-a-uuid", "0190f3a2-6c1e-7b3a-9f00-5a1b2c3d4e5f", "..%2F..%2Fetc"]) {
    const response = await request.get(`/cookies/${id}/image/`);
    expect(response.status(), id).toBe(404);
  }
});

test("sends the security headers from the app", async ({ request }) => {
  const response = await request.get("/cookies/");
  const headers = response.headers();
  expect(headers["content-security-policy"]).toContain("default-src 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-powered-by"]).toBeUndefined();
});
