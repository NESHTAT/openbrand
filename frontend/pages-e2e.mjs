import { chromium, expect } from "@playwright/test";

const root = new URL("http://127.0.0.1:18741/");
const browser = await chromium.launch();
try {
  for (const width of [320, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => {
      if (response.status() >= 400) errors.push(new URL(response.url()).pathname);
    });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === root.origin && !url.pathname.startsWith("/api/")) return route.continue();
      errors.push(url.pathname);
      return route.abort();
    });
    await page.goto(root.href);
    await page.locator("#see-app").press("Enter");
    const preview = page.locator("#app-preview");
    await expect(preview).toBeVisible();
    await preview.locator("img").evaluate(img => img.decode());
    await page.keyboard.press("Escape");
    await page.locator("#theme").click();
    await page.goto(`${root}?section=downloads`);
    await expect(page.locator(".view-screens")).toBeVisible();
    await page.goto(`${root}?section=reports`);
    await expect(page.locator(".report-totals dd").first()).toBeVisible();
    expect(errors).toEqual([]);
    await page.close();
  }
} finally {
  await browser.close();
}
