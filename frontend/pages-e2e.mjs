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
    const release = JSON.parse(await page.locator("#published-release").textContent());
    if (release) {
      expect(release.version).toMatch(/^v\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/);
      const repo = "https://github.com/NESHTAT/openbrand/releases";
      const assets = `${repo}/download/${release.version}`;
      await expect(page.locator(".release-notes")).toHaveAttribute("href", `${repo}/tag/${release.version}`);
      const files = await page.locator(".desktop-option a[href]").evaluateAll(links => links.map(a => a.href));
      for (const name of ["OpenBrand-Windows-x64.exe", "OpenBrand-Linux-x64.AppImage",
                          "OpenBrand-macOS-arm64.dmg", "SHA256SUMS"]) {
        expect(files).toContain(`${assets}/${name}`);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.goto(`${root}?section=guide`);
    await expect(page.getByText("Повторно выбирать файл не нужно.", { exact: false })).toBeVisible();
    await expect(page.getByText("Нет RSS?", { exact: false })).toBeVisible();
    await expect(page.getByText("Доля новых", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading",{name:"Как проверить сигнал"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Что изменилось за неделю"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Как проверить инцидент"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Как уменьшить шум"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Диагностика источников"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Аудит проекта"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Центр мониторинга"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Отчёты по расписанию"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Как оптимизировать стратегию"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Сводка для руководителя",exact:true})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Как сравнить бренды"})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.goto(`${root}?section=reports`);
    await expect(page.locator(".report-totals dd").first()).toBeVisible();
    await page.goto(`${root}?section=reports&company=kontur&limit=3&period=1`);
    await page.locator("#language").press("Enter");
    await expect(page.locator("html")).toHaveAttribute("lang","en");
    await expect(page.locator("#reading h2")).toHaveText("Report · Kontur");
    await expect(page.locator(".report-totals dd").first()).toHaveText("3");
    await expect(page).toHaveURL(/\/en\/\?section=reports&company=kontur&limit=3&period=1/);
    await page.locator("#language").press("Enter");
    await expect(page.locator("#reading h2")).toHaveText("Отчёт · Контур");
    for(const section of ["home","research","monitor","analytics","reports","downloads","guide","docs","about","faq","code","source","install"]){
      await page.goto(`${root}en/?section=${section}`);
      if(section==="guide")await expect(page.getByText("You only need to choose the file once.", {exact:false})).toBeVisible();
      if(section==="guide")await expect(page.getByRole("heading",{name:"What changed this week"})).toBeVisible();
      if(section==="guide")await expect(page.getByRole("heading",{name:"Review an incident"})).toBeVisible();
      if(section==="guide")await expect(page.getByRole("heading",{name:"Reduce noise"})).toBeVisible();
      if(section==="guide")await expect(page.getByRole("heading",{name:"Source diagnostics"})).toBeVisible();
      if(section==="guide")await expect(page.getByRole("heading",{name:"Project audit"})).toBeVisible();
      if(section==="guide")await expect(page.getByRole("heading",{name:"Monitoring center"})).toBeVisible();
      if(section==="guide")await expect(page.getByRole("heading",{name:"Scheduled reports"})).toBeVisible();
      if(section==="guide")await expect(page.getByRole("heading",{name:"Optimize a strategy"})).toBeVisible();
      if(section==="guide")await expect(page.getByRole("heading",{name:"Executive brief",exact:true})).toBeVisible();
      await page.evaluate(()=>document.fonts.ready);
      expect(await page.locator("body").innerText(),section).not.toMatch(/[а-яё]/i);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth),section).toBe(width);
      if(section==="home"){
        await page.locator("#see-app").press("Enter");
        await preview.locator("img").evaluate(img=>img.decode());
        await page.keyboard.press("Escape");
      }
      if(section==="downloads"){
        expect(JSON.parse(await page.locator("#published-release").textContent())).toEqual(release);
        await expect(page.locator('.desktop-option a[href*="/releases/download/"]')).toHaveCount(4);
      }
    }
    expect(errors).toEqual([]);
    await page.close();
  }
} finally {
  await browser.close();
}
