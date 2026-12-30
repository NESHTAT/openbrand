import { chromium, expect } from "@playwright/test";
import {readFile} from "node:fs/promises";
const url = `http://127.0.0.1:${process.argv[2]}`;
const browser = await chromium.launch();
try {
  // Start with a saved light preference, then exercise switching to dark and system.
  const page = await browser.newPage({storageState:{cookies:[],origins:[
    {origin:url,localStorage:[{name:"openbrand:app-theme",value:"light"}]},
  ]}});
  await page.goto(url);
  const desktop=page.viewportSize();
  async function checkBrand(scope) {
    await expect(page).toHaveTitle("OpenBrand");
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href","/app/dish-white.svg");
    const brand=page.locator(`${scope} .brand-home [role="img"]`);
    await expect(brand).toBeVisible();
    await expect(brand).toHaveAttribute("aria-label","OpenBrand");
    await expect(brand).toHaveText("OpenBrand");
    const symbol=brand.locator("img.brand-symbol");
    await expect(symbol).toBeVisible();
    await expect(symbol).toHaveAttribute("src","/app/dish.svg");
    await expect.poll(()=>symbol.evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  }
  await checkBrand(".login");
  const plate=page.locator(".auth-cover .signal-plate");
  await expect(plate).toHaveAttribute("aria-hidden","true");
  const waves=plate.locator(".signal-waves");
  await page.emulateMedia({reducedMotion:"no-preference"});
  await expect.poll(()=>waves.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(3);
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect.poll(()=>waves.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
  await page.emulateMedia({reducedMotion:"no-preference"});
  await expect(page.getByRole("heading",{name:"Вход",exact:true})).toBeVisible();
  await expect(page.locator('[href^="/site"],[src^="/site"]')).toHaveCount(0);
  for(const width of [320,390,620,800,801,900,901]){
    await page.setViewportSize({width,height:800});
    await expect(page.locator(".login input[name=email]")).toBeVisible();
    const box=await page.locator(".account-entry").boundingBox();
    const cover=await page.locator(".auth-cover").boundingBox();
    await expect(plate).toBeVisible({visible:width>800});
    if(width>800)expect(box.x).toBeGreaterThan(cover.width);
    else expect(box.y).toBeGreaterThanOrEqual(cover.height);
    expect(Math.abs(box.x+box.width/2-(width+(width>800?cover.width:0))/2)).toBeLessThan(1);
    await expect(page.getByRole("button",{name:"Забыли пароль?"})).toBeInViewport();
    await expect(page.getByRole("button",{name:"Войти",exact:true})).toBeInViewport();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  }
  await page.setViewportSize(desktop);
  await page.locator("input[name=email]").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#account-password")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#account-password")).toHaveAttribute("type","text");
  await page.getByRole("button",{name:"Скрыть пароль"}).click();
  await expect(page.locator("#account-password")).toHaveAttribute("type","password");
  const panel=await plate.boundingBox();
  await page.getByRole("button",{name:"Регистрация"}).click();
  await expect(page.getByRole("heading",{name:"Регистрация"})).toBeVisible();
  expect(await plate.boundingBox()).toEqual(panel);
  await expect(page.getByRole("button",{name:"Войти",exact:true})).toBeVisible();
  await page.locator("input[name=email]").fill("browser@example.org");
  await page.getByRole("button",{name:"Продолжить",exact:true}).click();
  await expect(page.locator("#account-password")).toHaveAccessibleDescription("От 14 до 128 символов");
  const repeat=page.locator("input[name=repeat]");
  const beforeTyping=await repeat.boundingBox();
  await page.locator("input[name=password]").fill("Synthetic-account-123");
  await expect(page.locator(".password-meter")).toContainText("Примерная надёжность");
  expect((await repeat.boundingBox()).y).toBe(beforeTyping.y);
  await page.getByRole("button",{name:"Показать пароль"}).click();
  await expect(page.locator("input[name=password]")).toHaveAttribute("type","text");
  await repeat.fill("Synthetic-mismatch-123");
  await repeat.press("Tab");
  await expect(repeat).toHaveAccessibleDescription("Пароли не совпадают");
  await page.getByRole("button",{name:"Создать аккаунт"}).click();
  await expect(repeat).toBeFocused();
  await expect(page.getByRole("alert")).toHaveText("Пароли не совпадают");
  await repeat.fill("Synthetic-account-123");
  await expect(repeat).toHaveAttribute("aria-invalid","false");
  await page.getByRole("button",{name:"Создать аккаунт"}).click();
  await expect(page.getByRole("heading",{name:"Проекты"})).toBeVisible();
  await checkBrand("aside");
  await expect(page.locator('[href^="/site"],[src^="/site"]')).toHaveCount(0);
  // Exercise a larger project list without creating records in the test account.
  const portfolio=await browser.newPage();
  await portfolio.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    const json=path.endsWith("/auth/me")?{id:42,name:"Демо",role:"analyst"}:
      path.endsWith("/openbrand/projects")?["Вектор 42","Маяк","Север","Спутник"].map((subject,id)=>
        ({id:id+1,subject,active:id===0,mentions:0,sources:0})):[];
    return route.fulfill({json});
  });
  for(const width of [320,1280]){
    await portfolio.setViewportSize({width,height:800});
    await portfolio.goto(`${url}/projects`);
    const search=portfolio.getByRole("searchbox",{name:"Найти проект"});
    await search.fill(" вЕкТОр ");
    await expect(portfolio.locator(".project-cover")).toHaveCount(1);
    await expect(portfolio.locator(".project-cover")).toContainText("Вектор 42");
    await search.fill("Нет совпадения");
    await portfolio.getByRole("button",{name:"Сбросить поиск"}).click();
    await expect(portfolio.locator(".project-cover")).toHaveCount(4);
    expect(await portfolio.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  }
  await portfolio.close();
  const trigger=page.getByRole("button",{name:"Быстрое меню"});
  const quick=page.getByRole("menu",{name:"Быстрые действия"});
  await trigger.press("Enter");
  await expect(quick.getByRole("menuitemradio",{name:"Светлая тема"})).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(quick.getByRole("menuitemradio",{name:"Как в системе"})).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(quick.getByRole("menuitemradio",{name:"Светлая тема"})).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  const original=page.viewportSize();
  await page.setViewportSize({width:375,height:720});
  await trigger.click();
  await expect(quick.getByRole("menuitemradio",{name:"Тёмная тема"})).toHaveAttribute("aria-checked","true");
  await expect(quick).toBeInViewport({ratio:1});
  await quick.getByRole("menuitem",{name:"Перейти к разделу"}).click();
  const picker=page.getByRole("dialog",{name:"Быстрый переход"});
  const findSection=picker.getByRole("combobox");
  await expect(findSection).toBeFocused();
  await expect(picker).toBeInViewport({ratio:1});
  await expect(picker.getByRole("gridcell",{name:"Административная панель"})).toHaveCount(0);
  await picker.getByRole("button",{name:"Закрепить: Отчёты"}).click();
  await expect(picker.getByRole("row").first()).toHaveText("Отчёты");
  await expect(findSection).toBeFocused();
  await findSection.fill("несуществующий");
  await expect(picker.getByRole("status")).toHaveText("Раздел не найден");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await quick.getByRole("menuitem",{name:"Поиск по упоминаниям"}).click();
  await expect(page.getByLabel("Глобальный поиск")).toBeFocused();
  await page.setViewportSize(original);
  await trigger.press("ArrowUp");
  await expect(quick.getByRole("menuitem",{name:"Настройки проекта…"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(quick).toBeHidden();
  await trigger.click();
  await quick.getByRole("menuitemradio",{name:"Как в системе"}).click();
  for (const colorScheme of ["light","dark"]) {
    await page.emulateMedia({colorScheme});
    await expect(page.locator("html")).toHaveAttribute("data-theme",colorScheme);
  }
  await page.reload();
  await trigger.click();
  await expect(quick.getByRole("menuitemradio",{checked:true})).toHaveText("Как в системе");
  await quick.getByRole("menuitem",{name:"Свернуть боковое меню"}).click();
  await page.keyboard.press("Meta+Shift+k");
  await expect(picker.getByRole("row",{selected:true})).toHaveText("Отчёты");
  await page.keyboard.press("Alt+Enter");
  await expect(picker.getByRole("row").first()).toHaveText("Проекты");
  await expect(picker.getByRole("row",{selected:true})).toHaveText("Отчёты");
  await findSection.fill("отчеты");
  await expect(picker.getByRole("row",{selected:true})).toHaveText("Отчёты");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(url+"/reports");
  await page.keyboard.press("Control+Shift+k");
  await expect(findSection).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(picker.getByRole("row",{selected:true})).toHaveText("Обзор");
  await page.keyboard.press("ArrowUp");
  await expect(picker.getByRole("row",{selected:true})).toHaveText("Проекты");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(url+"/projects");
  const railHint=page.locator(".rail-hint");
  await page.getByRole("navigation").getByRole("link",{name:"Отчёты"}).hover();
  await expect(railHint).toHaveText("Отчёты");
  await page.keyboard.press("Escape");
  await expect(railHint).toBeHidden();
  await page.getByRole("button",{name:"Развернуть меню",exact:true}).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button",{name:"Найти раздел",exact:true})).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(railHint).toHaveText("Проекты");
  await page.keyboard.press("Meta+b");
  await expect(railHint).toBeHidden();
  await page.getByLabel("Найти раздел").fill("отчеты");
  await page.keyboard.press("Control+b");
  await expect(page.getByLabel("Найти раздел")).toBeFocused();
  await expect(page.getByRole("navigation").getByRole("link")).toHaveCount(1);
  await page.getByLabel("Найти раздел").press("Escape");
  await page.getByLabel("Сменить тему").click();
  await page.getByLabel("Выйти").click();
  await expect(page.getByRole("button",{name:"Войти"})).toBeVisible();
  await page.locator("input[name=email]").fill("browser@example.org");
  await page.locator("input[name=password]").fill("Synthetic-account-123");
  await page.getByRole("button",{name:"Войти"}).click();
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).or(page.getByRole("navigation").getByRole("link",{name,exact:true})).click({ timeout: 5000 });
  await click("Новый проект");
  await page.route("**/api/v1/openbrand/research",async route=>{
    const config=route.request().postDataJSON();
    await route.fulfill({json:{
      config:{...config,queries:[config.subject],competitors:[],sources:[
        {kind:"search_rss",url:"https://synthetic.example/?q={q}",approved:false}
      ]},
      resolution:"single_exact",
      source_candidates:[
        {label:"Веб-лента",url:"https://press.example/feed.json",origin:"https://www.wikidata.org/wiki/Q42#P1019",
          next_step:"review",source:{kind:"jsonfeed",url:"https://press.example/feed.json",approved:false}},
        {label:"Официальный блог",url:"https://blocked.example/",origin:"https://www.wikidata.org/wiki/Q42#P1581",
          next_step:"host_policy",source:{kind:"http",url:"https://blocked.example/"}},
      ],
      peers:[{name:"Вторая мастерская",industry:"Печать",overlap:["продукт"],url:"https://www.wikidata.org/wiki/Q6#P452"}],
      evidence:{"https://synthetic.example/?q={q}":[{method:"operator_template"}]},
    }});
  });
  await page.getByLabel("Компания или тема").fill("Синтетический пример");
  await page.getByLabel("Режим").selectOption("Automatic");
  await click("Подготовить автоматически");
  await expect(page.getByLabel("Подключение")).toHaveValue("search_rss");
  await expect(page.getByText(/Поисковая лента оператора/)).toBeVisible();
  await expect(page.getByLabel(/Разрешён публичный сбор/)).not.toBeChecked();
  await click("Добавить к конкурентам");
  await expect(page.getByRole("textbox",{name:"Конкуренты",exact:true})).toHaveValue("Вторая мастерская");
  await page.getByRole("button",{name:/К проверке источников/}).press("Enter");
  await expect(page.locator("#source-settings")).toBeFocused();
  await expect(page.getByText("Домен не разрешён настройками сервера.")).toBeVisible();
  await click("Добавить в черновик");
  await expect(page.locator(".ob-source")).toHaveCount(2);
  await expect(page.getByLabel("Подключение").last()).toHaveValue("jsonfeed");
  await expect(page.getByLabel(/Разрешён публичный сбор/).last()).not.toBeChecked();
  await expect(page.getByRole("button",{name:"В черновике"})).toBeDisabled();
  await expect(page.getByRole("button",{name:"Проверить источники"})).toBeDisabled();
  await page.route("**/api/v1/openbrand/sources/evaluate",route=>route.fulfill({json:{
    evaluated:4,unique_matches:2,ranking:[0],sources:[
      {slot:0,status:"evaluated",url:"https://news.example/feed",evaluated:4,matched:3,groups:2,
       useful_rate:0.5,additional:2,overlap:0,rejected:{context:1},examples:[{excerpt:"Мастерская открыла выставку"}]},
      {slot:1,status:"skipped",url:"https://news.example/feed.json",reason:"unapproved"}
    ]
  }}));
  await page.getByLabel(/Разрешён публичный сбор/).first().check();
  await page.getByRole("button",{name:"Проверить источники"}).press("Enter");
  await expect(page.getByText(/Доля новых: 50%/)).toBeVisible();
  await expect(page.getByText(/перепечаток внутри источника: 1/)).toBeVisible();
  await page.getByText("Примеры совпадений",{exact:true}).press("Enter");
  await expect(page.getByText("Мастерская открыла выставку",{exact:true})).toBeVisible();
  await page.unroute("**/api/v1/openbrand/sources/evaluate");
  await page.unroute("**/api/v1/openbrand/research");
  await click("Проекты");
  await click("Новый проект");
  await expect(page.locator(".research-summary")).toHaveCount(0);
  await page.setViewportSize({width:320,height:800});
  const narrow=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await expect(page.locator('.setup-path [aria-current="step"]')).toContainText("Объект");
  await expect(page.locator(".setup-path button").last()).toBeDisabled();
  await narrow();
  await page.getByLabel("Компания или тема").fill("Тестовая мастерская");
  await page.getByLabel("Режим").selectOption("Manual");
  await page.getByRole("button",{name:"Настроить стратегию и источники"}).press("Enter");
  await expect(page.getByLabel("Компания или тема")).toHaveValue("Тестовая мастерская");
  await expect(page.getByLabel("Режим")).toHaveValue("Manual");
  await click("Добавить источник");
  await page.getByLabel("Подключение").selectOption("file");
  await narrow();
  await click("Создать проект");
  await expect(page.locator('.setup-path [aria-current="step"]')).toContainText("Проверка и запуск");
  await narrow();
  const file = {
    name: "news.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify([
        { body: "Тестовая мастерская запуск" },
        { body: "Другая мастерская" },
      ]),
    ),
  };
  await page.locator("input[type=file]").focus();
  await page.locator("input[type=file]").setInputFiles(file);
  await expect(page.getByRole("button",{name:"Импортировать"})).toBeVisible();
  await expect(page.locator("input[type=file]")).toBeFocused();
  await expect(page.locator("input[type=file]")).toHaveValue(/news\.json$/);
  await page.locator("input[type=file]").setInputFiles({...file,buffer:Buffer.alloc(250001)});
  await expect(page.getByRole("alert")).toContainText("Файл больше 250 КБ");
  await expect(page.getByRole("button",{name:"Импортировать"})).toHaveCount(0);
  await page.locator("input[type=file]").setInputFiles(file);
  await click("Тестовый сбор");
  await expect(page.locator(".collection-result .result-values")).toContainText("Релевантных: 1");
  await expect(page.getByRole("button",{name:"Запустить мониторинг"})).toHaveCount(0);
  await narrow();
  await expect(page.locator(".ob-toast")).toHaveCount(0);
  await expect(page.locator("input[type=file]")).toHaveValue(/news\.json$/);
  await expect(page.getByRole("button",{name:"Импортировать"})).toBeEnabled();
  const [imported] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().includes("/openbrand/projects/"),
    ),
    click("Импортировать"),
  ]);
  expect(await imported.json()).toMatchObject({ result: { relevant: 1 } });
  await expect(page.getByRole("button",{name:"Импортировать"})).toHaveCount(0);
  await expect(page.locator("input[type=file]")).toHaveValue("");
  await expect(page.locator(".ob-toast")).toContainText("Тестовая мастерская запуск");
  await page.getByRole("button",{name:"Открыть в ленте"}).click();
  await expect(page.locator(".ob-toast")).toHaveCount(0);
  await expect(page).toHaveURL(/mentions\?alerts=true/);
  await expect(
    page.getByText("Тестовая мастерская запуск", { exact: true }),
  ).toBeVisible();
  await narrow();
  await page.locator(".feed-panel summary").first().press("Enter");
  await expect(page.locator(".feed-panel details").first()).toHaveAttribute("open","");
  await expect(page.locator(".feed-panel .rating")).toHaveCount(0);
  await narrow();
  await page.getByRole("button",{name:"Создать инцидент",exact:true}).press("Enter");
  await expect(page.getByLabel("Название инцидента")).toBeFocused();
  await page.getByLabel("Название инцидента").fill("Проверить запуск мастерской");
  await page.getByLabel("Срок ответа, мин").fill("30");
  await narrow();
  await page.getByRole("button",{name:"Создать карточку",exact:true}).click();
  await expect(page).toHaveURL(/incidents\?project=\d+&incident=\d+/);
  const card=page.locator(".ob-card.case-ui");
  await expect(card.locator("blockquote")).toContainText("Тестовая мастерская запуск");
  await expect(page.locator(".case-notice")).toContainText("Нужен ответственный");
  await page.locator(".case-notice button").click();
  await expect(page.locator(".case-notice")).toHaveCount(0);
  const caseProject=new URL(page.url()).searchParams.get("project");
  await page.goto(`${url}/projects`);
  const center=page.locator(".monitor-center");
  await center.getByRole("button",{name:"Центр мониторинга"}).press("Enter");
  await expect(center.locator(".center-row")).toContainText("Назначьте ответственных");
  await center.getByRole("button",{name:"Общая очередь"}).press("Enter");
  await center.getByLabel("Фильтр общей очереди").selectOption("unassigned");
  await expect(center.locator(".center-row")).toContainText("Проверить запуск мастерской");
  if(process.env.OB_CENTER_SHOTS)await center.screenshot({path:`${process.env.OB_CENTER_SHOTS}/queue.png`,animations:"disabled"});
  const totalsReady=page.waitForEvent("download");
  await center.getByText("Скачать итоги в TXT").click();
  const totalsText=await readFile(await (await totalsReady).path(),"utf8");
  expect(totalsText).toContain("Нужен ответственный: 1");
  expect(totalsText).not.toContain("Проверить запуск мастерской");
  await narrow();
  await center.locator(".center-row").press("Enter");
  await expect(card.locator("blockquote")).toContainText("Тестовая мастерская запуск");
  await page.goto(`${url}/dashboard?project=${caseProject}`);
  const caseAudit=page.locator(".project-audit");
  await caseAudit.locator("summary").press("Enter");
  await caseAudit.getByRole("link",{name:/Назначьте ответственных/}).press("Enter");
  await expect(card.getByLabel("Показать инциденты")).toHaveValue("unassigned");
  await card.locator(".case-row").filter({hasText:"Проверить запуск мастерской"}).click();
  await card.getByLabel("Ответственный").selectOption({index:1});
  await card.getByRole("button",{name:"Назначить",exact:true}).click();
  await expect(card.locator(".case-log").first()).toContainText("Назначение · Вы");
  await card.getByRole("button",{name:"Взять в работу"}).press("Enter");
  await expect(card.getByRole("status")).toContainText("В работе");
  await expect(page.locator(".case-notice")).toHaveCount(0);
  await narrow();
  if(process.env.OB_CASE_SHOTS)await card.screenshot({path:`${process.env.OB_CASE_SHOTS}/320.png`,animations:"disabled"});
  await card.getByLabel("Результат проверки").fill("Дата запуска подтверждена");
  await card.getByRole("button",{name:"Отметить решённым"}).click();
  await expect(card.locator(".case-log").first()).toContainText("Дата запуска подтверждена");
  await expect(card.getByRole("status")).toContainText("Решён");
  await card.getByText("Все инциденты").click();
  await card.getByLabel("Показать инциденты").selectOption("resolved");
  await expect(card.locator(".case-row")).toContainText("Проверить запуск мастерской");
  await card.getByText("Время реакции").click();
  await expect(card).toContainText("В срок: 100%");
  await narrow();
  await page.setViewportSize({width:1440,height:940});
  await page.getByLabel("Сменить тему").click();
  await page.emulateMedia({reducedMotion:"reduce"});
  await card.getByText("Автоматическая эскалация").click();
  await card.getByLabel("Рост доли негатива").check();
  await card.getByText("Проверить на сборах").click();
  await expect(card).toContainText("Карточки не создавались");
  await card.getByText("Сохранить правило").click();
  await expect(card).toContainText("Правило сохранено · включено");
  for(const width of [1440,375]){
    await page.setViewportSize({width,height:940});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if(process.env.OB_CASE_SHOTS)await card.screenshot({path:`${process.env.OB_CASE_SHOTS}/${width}.png`,animations:"disabled"});
  }
  await page.setViewportSize(desktop);
  await page.getByLabel("Сменить тему").click();
  await page.emulateMedia({reducedMotion:"no-preference"});
  await click("Упоминания");
  await page.setViewportSize(desktop);
  await click("События и инциденты");
  await expect(page.locator(".event-labels")).toContainText("Событие: запуск");
  await click("Автоматизация");
  await expect(page.locator(".run-history li").first()).toContainText("Сбор · v1");
  await expect(page.locator(".run-history li").last()).toContainText("Проба · v1");
  await click("Отчёты");
  await expect(page.locator(".insight-desk .ob-stats a").first()).toContainText("1");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByText(/Скачать отчёт/).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/v1.json$/);
  for(const fmt of ["pdf","xlsx","docx"]){
    const [document]=await Promise.all([
      page.waitForEvent("download",{timeout:10000}),
      page.locator(`.report-shelf a[href$="/report/${fmt}"]`).click(),
    ]);
    expect(document.suggestedFilename().endsWith(`-v1-all.${fmt}`)).toBe(true);
    expect(await document.failure()).toBeNull();
  }
  await click("AI-аналитик");
  const briefing=page.locator(".briefing");
  await expect(briefing).toContainText("нет плановых сборов");
  const sample={fingerprint:"a".repeat(64),link:"javascript:void(0)",excerpt:"Задержка доставки на два часа"};
  await page.route("**/briefing?days=7",route=>route.fulfill({json:{
    version:1,start:"2026-03-01T00:00:00Z",end:"2026-03-08T00:00:00Z",
    current:{total:12,negative:5,coverage:"complete"},change:{total:4,negative:3},
    issues:[{label:"доставка",current:{negative:5},examples:[sample]}],
    stories:[{terms:["доставка","задержка"],mentions:5,hosts:2,novelty:"new_in_window",examples:[sample]}],
    story_status:"evaluated",screening:{created:"2026-03-08T03:00:00Z",assessment:{status:"evaluated",
      items:[{level:"escalate",previous:{negative:1},recent:{negative:5},actions:["Проверьте даты"],examples:[sample]}]}}
  }}),{times:1});
  await briefing.getByRole("button",{name:"7 дней"}).press("Enter");
  await expect(briefing).toContainText("Передать на проверку");
  await briefing.locator(".brief-topics summary").first().press("Enter");
  await expect(briefing.locator(".brief-topics details").first().getByText(sample.excerpt)).toBeVisible();
  await expect(briefing.locator("a")).toHaveCount(0);
  await trigger.click();
  await quick.getByRole("menuitemradio",{name:"Как в системе"}).click();
  for(const [width,colorScheme,reducedMotion] of [[320,"dark","reduce"],[375,"light","no-preference"],[1440,"dark","no-preference"]]){
    await page.emulateMedia({colorScheme,reducedMotion});
    await page.setViewportSize({width,height:800});
    await expect(page.locator("html")).toHaveAttribute("data-theme",colorScheme);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if(process.env.OB_BRIEF_SHOTS)await briefing.screenshot({animations:"disabled",path:`${process.env.OB_BRIEF_SHOTS}/${width}.png`});
  }
  await page.setViewportSize(desktop);
  await page.getByLabel("Сменить тему").click();
  await click("Получить сводку");
  await expect(page.locator(".analyst-desk [role=status]")).toContainText("Импорт — 1");
  await page.locator(".analyst-desk summary").press("Enter");
  await expect(page.locator(".analyst-desk blockquote")).toContainText("Тестовая мастерская запуск");
  await click("Конкуренты");
  const voice=page.locator(".voice-desk");
  await expect(voice).toContainText("В выборке нет подходящих сравнений");
  await page.route("**/api/v1/openbrand/projects/*/discoveries?days=30",route=>route.fulfill({json:{
    version:1,status:"partial",stories:[],radar:{themes:[],organizations:[]},candidates:[{name:"Маяк",hosts:2,mentions:2,novelty:"unknown",
      examples:[{host:"news.example",link:"javascript:void(0)",excerpt:"Тестовая мастерская или Маяк"}]}]
  }}),{times:1});
  await voice.getByRole("button",{name:"30 дн."}).press("Enter");
  await voice.locator("summary").filter({hasText:"Маяк"}).press("Enter");
  await expect(voice).toContainText("Тестовая мастерская или Маяк");
  await expect(voice.locator("a")).toHaveCount(0);
  await expect(voice.getByRole("button",{name:"Добавить в черновик"})).toBeEnabled();
  await click("Аналитика");
  await expect(page.locator(".daily-bars a")).toHaveCount(1);
  const risks=page.locator(".risk-desk");
  await expect(risks).toContainText("Мониторинг на паузе");
  await page.route("**/api/v1/openbrand/projects/*/risks",route=>route.fulfill({json:{
    version:1,status:"partial",priority:"watch",reasons:["negative_shift"],actions:[],
    timeline:[{id:21,created:"2026-03-01T10:00:00Z",total:8,negative:2,status:"warming_up"},
      {id:22,created:"2026-03-02T10:00:00Z",total:10,negative:7,status:"evaluated"}],
    signal_examples:[{fingerprint:"a",excerpt:"Жалобы на задержку",link:"javascript:void(0)"}]
  }}),{times:1});
  await risks.getByRole("button",{name:"Обновить оценку"}).press("Enter");
  await expect(risks).toContainText("Негативных: 7 из 10");
  await risks.locator(".risk-runs button").first().press("Enter");
  await expect(risks).toContainText("Негативных: 2 из 8");
  await risks.locator("summary").press("Enter");
  await expect(risks.getByText("Жалобы на задержку")).toBeVisible();
  await expect(risks.locator("blockquote a")).toHaveCount(0);
  await page.locator(".daily-bars a").first().press("Enter");
  await expect(page.locator(".feed-panel .ob-item")).toHaveCount(1);
  await expect(page).toHaveURL(/[?&]day=\d{4}-\d\d-\d\d/);
  await click("Аналитика");
  await page.locator(".insight-desk .ob-stats a").first().press("Enter");
  await expect(page.locator(".feed-panel .ob-item")).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Обзор");
  await expect(page.getByRole("heading", { name: "Обзор" })).toBeVisible();
  await expect(page.locator(".overview .hero-value")).toContainText("1");
  await page.locator(".project-profile summary").click();
  await expect(page.locator(".project-profile")).toContainText("Тестовая мастерская");
  await expect(page.locator(".profile-grid").first()).toBeVisible();
  const profile=page.locator(".project-profile");
  await expect(profile.getByText("Сверка названия")).toBeVisible();
  await profile.getByRole("button",{name:"Связи"}).press("Enter");
  await profile.getByLabel("Период связей").selectOption("30");
  await expect(profile).toContainText("За 30 дн.");
  await expect(profile).toContainText("не доказывают деловых связей");
  await page.route("**/api/v1/openbrand/projects/*/connections?days=1",route=>route.fulfill({
    status:503,json:{detail:"Тест: связи недоступны"},
  }),{times:1});
  await profile.getByLabel("Период связей").selectOption("1");
  await expect(profile.getByRole("alert")).toContainText("Тест: связи недоступны");
  await expect(profile.locator(".evidence-list")).toHaveCount(0);
  await expect(page.locator(".overview .hero-value")).toContainText("1");
  await profile.getByRole("button",{name:"Повторить"}).click();
  await expect(profile).toContainText("За 1 дн.");
  await profile.getByRole("button",{name:"Хронология"}).click();
  await expect(profile).toContainText("Вне сюжетов: 1");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await expect(page.locator(".trend-tile canvas")).toBeAttached();
  // A separate request writes a new alert without triggering a React refresh.
  const me=await (await page.request.get(`${url}/api/v1/auth/me`)).json();
  const external=await page.request.post(imported.url(),{
    headers:{"X-CSRF-Token":me.csrf},
    data:{action:"import",version:1,data:JSON.stringify([{body:"Тестовая мастерская открытие"}])},
  });
  expect(external.ok()).toBe(true);
  await expect(page.locator(".ob-toast")).toContainText("Тестовая мастерская открытие",{timeout:16000});
  await expect(page.locator(".ob-toast")).toBeInViewport({ratio:.99});
  await page.getByLabel("Закрыть уведомление").click();
  await expect(page.locator(".ob-toast")).toHaveCount(0);
  // Follow the same imported records through the actual aggregate and feed APIs.
  const projectPath=new URL(imported.url()).pathname;
  const totals=await (await page.request.get(`${url}${projectPath}/overview`)).json();
  const day=totals.points[0].label;
  const sentiment=totals.facets.sentiments[0].label.toLowerCase();
  const dashboard=`${url}/dashboard?day=${day}&sentiment=${sentiment}`;
  await page.goto(dashboard);
  const metric=page.locator(".overview .hero-value");
  await expect(metric).toContainText("2");
  await metric.press("Enter");
  await expect(page.locator(".feed-panel .ob-item")).toHaveCount(2);
  await expect(page.locator(".feed-panel")).toContainText("Тестовая мастерская запуск");
  const selected=new URL(page.url()).searchParams;
  expect(selected.get("day")).toBe(day);
  expect(selected.get("sentiment")?.toLowerCase()).toBe(sentiment);
  await click("Обновить");
  await expect(page.locator(".overview-back")).toHaveAttribute("href",/day=/);
  await page.locator(".overview-back").click();
  await expect(metric).toContainText("2");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  const unavailable=`**${projectPath}/overview?*`;
  await page.route(unavailable,route=>route.fulfill({
    status:503,json:{detail:"Тест: сводка недоступна"},
  }));
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Тест: сводка недоступна",{timeout:10000});
  await expect(metric).toHaveCount(0);
  await page.unroute(unavailable);
  await page.getByRole("button",{name:/Повторить/}).click();
  await expect(metric).toContainText("2");
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  await page.route(unavailable,async route=>{
    await gate;
    await route.fulfill({json:{...totals,mentions:777}});
  },{times:1});
  const pending=page.waitForRequest(unavailable);
  await page.locator(".overview-filters select").last().selectOption("");
  const request=await pending;
  await page.getByRole("button",{name:"Сбросить все"}).click();
  release();
  await (await request.response()).finished();
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await expect(metric).toContainText("2");
  await expect(page.getByText(/Публикаций в выборке:/)).toHaveCount(0);
  const story=await page.request.post(imported.url(),{
    headers:{"X-CSRF-Token":me.csrf},
    data:{action:"import",version:1,data:JSON.stringify([
      {body:"Тестовая мастерская ремонт водопровода центрального парка начался"},
      {body:"Тестовая мастерская ремонт водопровода центрального парка завершён"},
    ])},
  });
  expect(story.ok()).toBe(true);
  await profile.locator("summary").first().click();
  await profile.getByRole("button",{name:"Хронология"}).click();
  await profile.getByRole("button",{name:"Показать упоминания"}).click();
  await expect(profile.locator(".evidence-item p time")).toHaveCount(2);
  await expect(profile).toContainText("парка завершён");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await profile.getByRole("button",{name:/Все сюжеты/}).click();
  await expect(profile.getByRole("button",{name:"Показать упоминания"})).toBeVisible();
  await page.route("**/api/v1/openbrand/projects/*/stories?anchor=*",async route=>{
    const response=await route.fetch();
    const json=await response.json();
    const item=json.items[0];
    const fingerprints=item.mentions.map(m=>m.fingerprint);
    const created="2026-03-03T10:00:00Z",published="2026-03-01T10:00:00Z";
    item.mentions.forEach((m,i)=>{m.link=`https://story${i}.example/news`});
    item.propagation={observed:[{time:created,fingerprints}],published:[{time:published,fingerprints}],
      copies:{items:[{created,published:"2026-02-28T10:00:00Z",fingerprint:fingerprints[0],
        link:"https://early.example/news",source:"https://early.example/rss"}],truncated:false}};
    await route.fulfill({json});
  },{times:1});
  await profile.getByRole("button",{name:"Показать упоминания"}).press("Enter");
  await profile.getByRole("button",{name:"Обновить раздел"}).click();
  const spread=profile.locator(".spread-map");
  await expect(spread.locator("li")).toHaveCount(2);
  await expect(spread.locator("li").first()).toContainText("early.example");
  await expect(spread.locator("li").last().locator("details")).toHaveCount(2);
  await spread.getByRole("button",{name:"По сбору"}).press("Enter");
  await expect(spread.locator("li")).toHaveCount(1);
  await spread.locator("summary").first().press("Enter");
  await expect(spread.getByText("Открыть публикацию").first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await profile.getByRole("button",{name:"Связи",exact:true}).click();
  await expect(profile).toContainText("недостаточно данных");
  await expect(profile.locator(".connection-tree")).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await page.setViewportSize({ width: 1280, height: 840 });
  await click("Проекты");
  await click("Новый проект");
  await page.getByLabel("Компания или тема").fill("Второй проект");
  await click("Сформировать стратегию");
  await click("Добавить источник");
  await page.getByLabel("Подключение").selectOption("api");
  await page
    .getByLabel("URL", { exact: true })
    .fill("https://synthetic.example/feed");
  await page.getByRole("checkbox").check();
  await click("Создать проект");
  await expect(page.getByText("Запустить мониторинг")).toHaveCount(0);
  await click("Тестовый сбор");
  await expect(page.getByText(/Второй проект запуск/)).toBeVisible();
  await click("Запустить мониторинг");
  await expect(page.getByText(/Мониторинг включён/)).toBeVisible();
  await click("Приостановить");
  await expect(page.getByText(/На паузе/)).toBeVisible();
  await click("Проекты");
  await center.getByRole("button",{name:"Центр мониторинга"}).press("Enter");
  await expect(center.locator(".center-row")).toHaveCount(2);
  for(const width of [1440,375,320]){
    await page.emulateMedia({colorScheme:width===320?"dark":"light",reducedMotion:width===320?"reduce":"no-preference"});
    if(await page.locator("html").getAttribute("data-theme")!==(width===320?"dark":"light"))await page.getByLabel("Сменить тему").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme",width===320?"dark":"light");
    await page.setViewportSize({width,height:900});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if(process.env.OB_CENTER_SHOTS)await center.screenshot({path:`${process.env.OB_CENTER_SHOTS}/${width}.png`,animations:"disabled"});
  }
  await center.getByRole("button",{name:"Общая очередь"}).press("Enter");
  await expect(center).toContainText("По этому фильтру ничего нет");
  await center.getByRole("button",{name:"Приоритеты проектов"}).press("Enter");
  await center.locator(".center-row").filter({hasText:"Тестовая мастерская"}).press("Enter");
  await expect(page.locator(".project-profile")).toContainText("Тестовая мастерская");
  const project=process.argv[4];
  if(project){
    const review=await browser.newPage({viewport:{width:1440,height:940}});
    // Keep unrelated fixture projects' notifications out of the review scenario.
    await review.route("**/api/v1/openbrand/notifications",route=>route.fulfill({json:[]}));
    await review.context().addCookies([{name:process.argv[3],value:"test1",url}]);
    await review.goto(`${url}/reports?project=${process.argv[5]}`);
    const calendar=review.locator(".calendar-reports");
    await expect(calendar).toContainText("упоминания +10");
    await calendar.locator("summary").press("Enter");
    await calendar.getByLabel("Каждый день, время UTC").fill("07:15");
    await calendar.getByLabel("По понедельникам",{exact:true}).uncheck();
    await calendar.getByText("Сохранить расписание").click();
    await expect(calendar).toContainText("Расписание сохранено");
    await review.reload();
    await calendar.locator("summary").press("Enter");
    await expect(calendar.getByLabel("Каждый день, время UTC")).toHaveValue("07:15");
    await expect(calendar.getByLabel("По понедельникам",{exact:true})).not.toBeChecked();
    for(const width of [1440,375,320]){
      await review.emulateMedia({colorScheme:width===320?"dark":"light",reducedMotion:width===320?"reduce":"no-preference"});
      await review.setViewportSize({width,height:900});
      await expect.poll(()=>review.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      if(process.env.OB_REPORT_SHOTS)await calendar.screenshot({path:`${process.env.OB_REPORT_SHOTS}/${width}.png`,animations:"disabled"});
    }
    await calendar.getByLabel("Период отчёта").selectOption("week");
    await expect(calendar.locator("a").first()).toHaveAttribute("href",/period=week&version=1&period_end=/);
    const saved=review.waitForEvent("download");
    await calendar.getByText("Скачать PDF").press("Enter");
    expect((await saved).suggestedFilename()).toMatch(/-week-\d{4}-\d\d-\d\d.pdf$/);
    await review.goto(`${url}/dashboard?project=${project}`);
    const audit=review.locator(".project-audit");
    await audit.locator("summary").press("Enter");
    await expect(audit).toContainText("Проверьте доступность источников: 1");
    await audit.getByLabel("Период аудита").selectOption("1");
    await expect(audit).toContainText("За период (1 дн.)");
    const auditFile=review.waitForEvent("download");
    await audit.getByRole("link",{name:"Скачать аудит в TXT"}).click();
    const auditCopy=await readFile(await (await auditFile).path(),"utf8");
    expect(auditCopy).toContain("Листва");
    expect(auditCopy).toContain("Сборов: 2");
    expect(auditCopy).not.toContain("кинотеатр афиша");
    for(const width of [1440,375,320]){
      await review.emulateMedia({colorScheme:width===320?"dark":"light",reducedMotion:width===320?"reduce":"no-preference"});
      await review.setViewportSize({width,height:900});
      // The overview charts resize on the next ResizeObserver notification.
      await expect.poll(()=>review.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      if(process.env.OB_AUDIT_SHOTS)await audit.screenshot({path:`${process.env.OB_AUDIT_SHOTS}/${width}.png`,animations:"disabled"});
    }
    await audit.getByRole("link",{name:/Проверьте доступность источников/}).press("Enter");
    const health=review.locator(".source-health");
    await expect(health).toContainText("Перерывов: 1");
    await expect(health.getByLabel("Период диагностики")).toHaveValue("1");
    await expect(health.locator("details[open]")).toContainText("Полных ответов: 1 из 2");
    await expect(health.getByText(/Доступ ограничен/)).toBeVisible();
    await expect(health).toContainText("Без оценки: 4");
    await health.getByText("Когда были перерывы").press("Enter");
    await expect(health.getByText(/Между сборами/)).toBeVisible();
    const draftAddress=review.getByLabel("URL",{exact:true});
    await draftAddress.fill("https://synthetic.example/draft?q={q}");
    await health.getByRole("button",{name:"Обновить диагностику"}).press("Enter");
    await expect(health.getByRole("button")).toBeEnabled();
    await expect(draftAddress).toHaveValue("https://synthetic.example/draft?q={q}");
    for(const width of [1440,375,320]){
      await review.emulateMedia({colorScheme:width===320?"dark":"light",reducedMotion:width===320?"reduce":"no-preference"});
      await review.setViewportSize({width,height:900});
      expect(await review.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      if(process.env.OB_HEALTH_SHOTS)await health.screenshot({path:`${process.env.OB_HEALTH_SHOTS}/${width}.png`,animations:"disabled"});
    }
    await health.locator("blockquote").filter({hasText:"кинотеатр афиша"}).getByRole("link").press("Enter");
    await expect(review.locator(".feed-panel .ob-item")).toHaveCount(1);
    await expect(review.locator(".feed-panel")).toContainText("кинотеатр афиша");
    await review.getByRole("link",{name:"К диагностике источников"}).click();
    await expect(health.getByLabel("Период диагностики")).toHaveValue("1");
    await expect(draftAddress).toHaveValue("https://synthetic.example/draft?q={q}");
    await review.setViewportSize({width:1440,height:940});
    await review.goto(`${url}/mentions?project=${project}`);
    const posts=review.locator(".feed-panel .ob-item");
    await expect(posts).toHaveCount(5);
    async function rate(text,label,pressed=true){
      const button=posts.filter({hasText:text}).getByRole("button",{name:label,exact:true});
      await button.press("Enter");
      await expect(button).toHaveAttribute("aria-pressed",String(pressed));
    }
    await rate("открытие питомника","По теме");
    await rate("посадка деревьев","По теме");
    await rate("кинотеатр сеанс","Не по теме");
    await rate("кинотеатр билеты","Не по теме");
    await rate("кинотеатр афиша","По теме");
    await rate("кинотеатр афиша","По теме",false);
    await review.getByLabel("Оценка публикаций").selectOption("unreviewed");
    await expect(posts).toHaveCount(1);
    await expect(posts).toContainText("кинотеатр афиша");
    if(process.env.OB_QUALITY_SHOTS)await review.locator(".feed-panel").screenshot({path:`${process.env.OB_QUALITY_SHOTS}/feed.png`,animations:"disabled"});
    await review.getByRole("link",{name:"Качество мониторинга"}).click();
    const quality=review.locator(".quality-desk:not(.strategy-plan)");
    await quality.locator("summary").filter({hasText:"кинотеатр"}).press("Enter");
    await expect(quality).toContainText("кинотеатр афиша");
    await quality.locator("summary").filter({hasText:"Листва"}).press("Enter");
    await expect(quality).toContainText("Принято: 5");
    await expect(quality).toContainText("По теме: 2 из 4");
    const exclusions=review.getByRole("textbox",{name:"Исключения",exact:true});
    await exclusions.fill("старая фраза");
    await quality.getByRole("button",{name:/в черновик/}).click();
    await expect(exclusions).toHaveValue("старая фраза\nкинотеатр");
    await expect(quality.getByRole("button",{name:"В исключениях"})).toBeDisabled();
    const stored=await (await review.request.get(`${url}/api/v1/openbrand/projects/${project}`)).json();
    expect(stored.version).toBe(1);
    expect(stored.config.exclude).toEqual([]);
    for(const [width,colorScheme,reducedMotion] of [[1440,"light","no-preference"],[375,"light","reduce"],[320,"dark","reduce"]]){
      await review.emulateMedia({colorScheme,reducedMotion});
      await review.setViewportSize({width,height:900});
      await expect(review.locator("html")).toHaveAttribute("data-theme",colorScheme);
      expect(await review.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      if(process.env.OB_QUALITY_SHOTS)await quality.screenshot({path:`${process.env.OB_QUALITY_SHOTS}/${width}.png`,animations:"disabled"});
    }
    await quality.getByRole("link",{name:/за всю версию/}).click();
    await expect(posts).toHaveCount(1);
    await expect(posts).toContainText("кинотеатр афиша");
    await review.goBack();
    await expect(exclusions).toHaveValue("старая фраза\nкинотеатр");
    await review.locator(".rule-preview summary").press("Enter");
    await review.getByLabel("Текст публикации").fill("Листва кинотеатр расписание");
    await review.getByRole("button",{name:"Проверить текст"}).click();
    await expect(review.locator(".rule-result")).toContainText("Сработало исключение");
    const plan=review.locator(".strategy-plan");
    const calculate=plan.getByRole("button",{name:"Рассчитать план"});
    await calculate.press("Enter");
    await expect(plan).toContainText("затронет полезные или неоценённые");
    await quality.getByRole("link",{name:"Открыть публикации без оценки"}).click();
    await expect(posts).toHaveCount(1);
    await posts.getByRole("button",{name:"Не по теме",exact:true}).click();
    await expect(posts).toHaveCount(0);
    await review.goBack();
    await plan.getByLabel("Состав плана").selectOption("exclusions");
    await calculate.press("Enter");
    await expect(plan).toContainText("Отсеялось бы: 3");
    const apply=plan.getByRole("button",{name:/Применить план/});
    await expect(apply).toBeDisabled();
    await exclusions.fill("");
    await expect(apply).toBeEnabled();
    for(const width of [320,375,1440]){
      await review.emulateMedia({colorScheme:width===320?"dark":"light",reducedMotion:width===320?"reduce":"no-preference"});
      await review.setViewportSize({width,height:900});
      expect(await review.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      if(process.env.OB_PLAN_SHOTS)await plan.screenshot({path:`${process.env.OB_PLAN_SHOTS}/${width}.png`,animations:"disabled"});
    }
    review.once("dialog",d=>d.accept());
    await apply.press("Enter");
    await expect(review.locator(".monitor-status")).toContainText("Версия 2");
    await expect(exclusions).toHaveValue("кинотеатр");
    await expect(plan).toContainText("Версия на паузе");
    review.once("dialog",d=>d.accept());
    await plan.getByRole("button",{name:"Вернуть настройки версии 1"}).click();
    await expect(review.locator(".monitor-status")).toContainText("Версия 3");
    await expect(exclusions).toHaveValue("");
    await review.goto(`${url}/mentions?project=${project}`);
    await expect(posts).toHaveCount(5);
    await expect(review.locator(".rating")).toHaveCount(0);
    await review.goto(`${url}/projects`);
    await review.locator(".project-cover").filter({hasText:"Север"}).click();
    await expect(review.locator(".project-profile")).toContainText("Север");
    await review.getByRole("navigation").getByRole("link",{name:"Конкуренты",exact:true}).click();
    const desk=review.locator(".voice-desk");
    await desk.getByRole("button",{name:"1 дн."}).press("Enter");
    await desk.getByRole("button",{name:/Контур · №/}).press("Enter");
    const brief=desk.locator(".voice-brief");
    await expect(brief).toContainText("Индекс: -10");
    await brief.locator("summary").filter({hasText:"Общих текстов: 1"}).press("Enter");
    await expect(brief.getByText(/Север ремонт моста/)).toBeVisible();
    await expect(brief).toContainText("Общих лент: 1");
    await expect(desk).toContainText("Впервые за два периода");
    const fileReady=review.waitForEvent("download");
    await brief.getByText("Скачать TXT").click();
    const copy=await readFile(await (await fileReady).path(),"utf8");
    expect(copy).toContain("Индекс: -10");
    expect(copy).toContain("Проверить сюжет:");
    expect(copy).not.toContain("Листва");
    for(const width of [1440,375,320]){
      await review.emulateMedia({colorScheme:width===320?"dark":"light",reducedMotion:width===320?"reduce":"no-preference"});
      await review.setViewportSize({width,height:900});
      expect(await review.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      if(process.env.OB_VOICE_SHOTS)await brief.screenshot({path:`${process.env.OB_VOICE_SHOTS}/${width}.png`,animations:"disabled"});
    }
    await desk.getByRole("button",{name:"7 дн."}).press("Enter");
    await expect(brief).toContainText("неполный период");
    await expect(brief).not.toContainText("Индекс: -10");
    await review.close();
  }
} finally {
  await browser.close();
}
