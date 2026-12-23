const plurals = new Intl.PluralRules("ru");
export function mentionsWord(n: number) {
  switch (plurals.select(n)) {
    case "one": return "упоминание";
    case "few": return "упоминания";
    default: return "упоминаний";
  }
}

const terms: Record<string, string> = {
  official:"Официальное сообщение",
  super: "Суперадминистратор", admin: "Администратор", analyst: "Аналитик",
  manager: "Региональный руководитель", operator: "Оператор", viewer: "Наблюдатель",
  ACTIVE: "Работает", PAUSED: "Сбор приостановлен", NOT_CONFIGURED: "Не настроен",
  NOT_NEEDED:"Не требуется", CHECK_REQUIRED:"Нужна проверка сотрудника",
  app_review:"Отзыв о приложении",branch_review:"Отзыв о филиале",comment:"Комментарий",post:"Публикация канала",news:"СМИ / публикация",reference:"Справочная запись",unverified:"Неподтверждённый тип",
  review:"Нужна проверка",rules:"Определено по правилам",model:"Определено ИИ",context:"Информационный фон",manual:"Проверено сотрудником",
  DEGRADED: "Есть сбои", ERROR: "Ошибка сбора", RATE_LIMITED: "Достигнут лимит запросов",
  AUTH_REQUIRED: "Нужна авторизация", POLICY_BLOCKED: "Обработка запрещена",
  PENDING: "В очереди", DONE: "Завершена",
  queued: "В очереди", done: "Завершён", failed: "Ошибка",
  csv: "CSV", xlsx: "Excel (XLSX)", rss: "RSS / Atom", json: "JSON",
  http: "Страница сайта", vk: "ВКонтакте", webhook: "Webhook",
  wikipedia: "Википедия · справочные упоминания", gdelt: "GDELT · индекс новостей", crossref:"Crossref · научные публикации", rustore:"RuStore · отзывы о приложении",
  amic:"amic.ru · СМИ",newslab:"Newslab · СМИ",ngs:"НГС · СМИ",ngs24:"NGS24 · СМИ",ngs42:"NGS42 · СМИ",
  NEGATIVE: "Негативная", NEUTRAL: "Нейтральная", POSITIVE: "Положительная",
  MIXED: "Смешанная", UNKNOWN: "Не определена",
};
export const term = (value: string) => Object.hasOwn(terms, value) ? terms[value] : value;
