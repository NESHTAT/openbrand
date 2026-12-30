# OpenBrand · User guide

[Home](../README.md) · [Русский](guide.ru.md) · **English** · [Your first project](first-project.en.md)

**OpenBrand is an independent platform for media monitoring and reputation analysis.** Track mentions of companies, products, and topics in public sources, compare brands, and investigate spikes in negative coverage. Follow a signal back to the original posts to check the evidence before sharing a report.

[Installation](#quick-start) · [Run from source](#run-from-source) · [Competitors](#compare-brands) · [Signals](#investigate-a-signal) · [Sources](#compare-sources)

## How OpenBrand works

1. **Define your subject.** Enter a name, alternative spellings, competitors, and exclusions.
2. **Check your sources.** Review sample results and repeated texts. Only connect sources you have permission to monitor.
3. **Schedule collection.** Track changes in sentiment and inspect the posts behind a spike.
4. **Share the findings.** Prepare a summary, assign a follow-up, or export a PDF, Excel, or Word report.

The [browser demo](https://openbrand.neshtat.ru/en/?section=reports) uses fictional data and runs without an account, API, or database. Choose a company and a period, then open a post. The desktop app uses Russian labels. This guide includes those labels alongside their translations.

## Quick start

Download the package for your system from [GitHub Releases](https://github.com/NESHTAT/openbrand/releases). Check the release notes for supported platforms, installation limits, and SHA-256 checksums. The desktop packages include Python, PostgreSQL, and the web interface.

| Platform | Installation |
|---|---|
| macOS, Apple Silicon | Open the `.dmg`, drag OpenBrand into Applications, and launch it from there. |
| Windows x64 | Run the `.exe`, then open OpenBrand from the Start menu. |
| Linux x64 | Mark the `.AppImage` as executable and open it in an X11 or XWayland desktop session. |

OpenBrand opens in your browser. Select **Данные первого входа** (First sign-in details) in the app window or the OpenBrand menu on macOS. Sign in, change your password in your profile, save your recovery code, and delete the first sign-in file.

Closing the browser tab leaves collection running. Select **Завершить OpenBrand** (Quit OpenBrand) to stop the server and database.

## Where your data lives

The desktop app stores PostgreSQL data, settings, and backups in your user profile:

- macOS: `~/Library/OpenBrand`
- Windows: `%LOCALAPPDATA%\OpenBrand`
- Linux: `$XDG_DATA_HOME/openbrand` (defaults to `~/.local/share/openbrand`)

Before upgrading, quit OpenBrand and make a secure copy of the entire profile folder. Do not upload it to GitHub.

The server listens only on `127.0.0.1:18740`. Collection contacts your selected sources. Local sentiment rules run on your device. The optional enterprise AI integration sends text to an external service for processing.

## Run from source

Install [uv](https://docs.astral.sh/uv/), Node.js 22.12 or later, and npm. From the repository root, run:

```sh
npm --prefix frontend ci
npm --prefix frontend run build
uv run --locked --managed-python --python 3.12.16 native.py
```

Open the [local app](http://127.0.0.1:18740/projects). Source installations use a separate `.local/` directory. First sign-in details are in `.local/Вход.txt`. Press `Ctrl+C` to stop the app.

## Compare brands

Open **Конкуренты** (Competitors) and select up to four other projects. Use a separate project for each brand. The comparison includes online posts collected under the current strategy versions over 1, 7, or 30 full UTC days. It excludes imports and the current day.

- **По упоминаниям (By mention).** Suppose two texts appear only in the first project and a third appears in both. The projects have three and one mentions respectively, giving them 75% and 25% of the total.
- **По текстам (By text).** Each project receives half the weight of the shared text. The shares become 83.3% and 16.7%. Only exact matches count. Post counts and sentiment still describe each project separately.
- **Динамика (Daily activity).** A dash means no data. Shares require scheduled runs in every project and at least one online mention overall. Use comparable sources and intervals. Share of voice measures your sample, not audience reach or market share.
- **Возможные конкуренты (Potential competitors).** Expand a name to check direct comparisons on at least two sites. The owner can add a name to the draft list. Saving creates a new strategy version and pauses monitoring.

## What changed this week

Open **AI-аналитик → Что изменилось** (AI analyst → What changed). Choose **Вчера** (yesterday) or **7 дней** (seven days). The briefing compares online mentions collected during complete UTC days under the current project version. Gaps disable comparisons. Select **Обновить сводку** to refresh.

Expand a complaint topic or story to check excerpts and follow available links. “New in this period” means no similar text was found in the previous comparable period. Topic analysis requires at least eight posts, including three negative ones.

The latest risk check compares two pairs of collections within 24 hours independently of the selected period. Verify signals, especially when posts repeat each other.

**Получить сводку** (Get summary) for sentiment covers the entire current version, including imports. In corporate mode the configured provider receives the question and aggregate counts. Its answer references statistics rows. OpenBrand selects matching examples locally; the model does not read them.

## Investigate a signal

[![Mentions and source links in the fictional Vector 42 project](../frontend/public/site/mentions-1440-dark.png)](../frontend/public/site/mentions-1440-dark.png)

1. Open **Аналитика → Репутационные риски** (Analytics → Reputation risks). Select a run to see the number of negative posts and the sample size. Gaps, query changes, or small samples can limit the assessment. Examples and recommendations refer to the latest assessment.
2. In **Обзор** (Overview), expand the project profile, select **Хронология** (Timeline), and click **Показать упоминания** (Show mentions). Stories group similar texts. Expand a site on the map to open the article.
3. Compare **По публикации** (Publication time) with **По сбору** (Collection time). The map includes online posts and exact copies. Publication dates must include a time zone and cannot be later than collection. Times are shown in UTC. The earliest timestamp in your sample does not establish authorship.

Local rules v2 distinguish Russian phrases such as «из-за сбоев» (due to outages) and «без сбоев» (without outages). Check the context of dictionary-based labels. Existing assessments are not recalculated.

## Executive brief

1. In **Конкуренты** (Competitors), select one to four additional projects and 1, 7 or 30 complete UTC days. Choose **Скачать TXT** (Download TXT) for selected project metrics, caveats and overlaps without full post texts.
2. The index ranges from −100 to +100: 100 × (positive − negative) / (positive + negative + neutral). It requires full coverage and at least ten such posts. A change in points requires both periods to qualify. This is a review signal, not proof of a crisis.
3. Expand a pair under **Пересечения повестки** (Shared coverage). Exact texts count separately. Similar stories use up to 250 recent posts per project, excluding exact matches. Up to five stories appear per pair. Among those shown, the brief highlights the story with the most negative posts, if any. Check examples and compare negative shares on identical fixed feeds.
4. **Повестка текущего проекта** (Current project coverage) shows recurring stories, topics and organizations. Novelty requires two complete, untruncated periods of up to 500 posts each. Mentions do not confirm partnerships or competition.

## Optimize a strategy

1. As owner, open **Поисковые запросы → Оптимизация стратегии** (Search queries → Strategy optimization). Choose queries, exclusions or both and select **Рассчитать план** (Calculate plan). The check covers all online posts in the current version. Above 500 posts, planning stops. Query removal uses 30 days of search results.
2. Review the examples. Changes affecting relevant or unreviewed posts are skipped. Archive results cannot predict future retrieval. Finish any draft or pending file import. Confirm **Применить план и приостановить** (Apply plan and pause) to create a version. Recalculate if the data changed.
3. Run a trial and start monitoring. Compare 1, 7 or 30 days before the change with the same duration from first start. Both periods need full coverage and at least five ratings each covering at least half the posts. The range reflects all possible ratings of remaining posts. Differences do not establish cause.
4. **Вернуть настройки версии** (Restore version settings) creates another paused version, preserving the archive. Other versions are in strategy history.

## Reduce noise

1. In Mentions, filter by **Без оценки** (Unreviewed). Project owners can mark posts **По теме** (Relevant) or **Не по теме** (Irrelevant). Select the same rating again to clear it. Ratings do not change sentiment or remove posts. Suggestions require at least two of each rating on online posts from the current version. Imports are excluded.
2. Open **Поисковые запросы → Качество мониторинга** (Search queries → Monitoring quality). Expand a suggested word and check examples, especially unreviewed posts. For a nursery that shares its name with a cinema, for example, review the term “cinema”.
3. Add a term to the draft and check **Исключения** (Exclusions). Use **Проверить правила на тексте** (Test rules on text) on a relevant and an irrelevant example. Saving creates a version and pauses monitoring without rewriting the archive. Run a trial before resuming.

Suggestions are local. They stop above 500 reviewed posts and check up to 500 recent unreviewed posts. The relevant share uses only reviewed posts. Credit goes to the query that first retrieved a post; matching words alone do not count as retrieval. Query results cover up to 120 collections in the selected period. Recommendations use up to 20 recent online collections.

## Review an incident

1. In Mentions, select **Создать инцидент** (Create incident) under a post from the current strategy version. Describe what to check, set the first response deadline and reminder in minutes. Owners can assign an eligible project operator. Operators can assign themselves. Readers have view-only access.
2. Open **События и инциденты** (Events and incidents). Filter by your active or overdue cases. Check the original post and choose **Взять в работу** (Start work). Reassignment does not reset the clock.
3. Record the outcome and select **Отметить решённым** (Resolve). If the signal was unfounded, explain why and select **Отклонить инцидент** (Dismiss). Decisions appear in the history. Marking a notification as read does not close the case.

**Автоматическая эскалация** (Automatic escalation). Owners can select triggers for the current strategy version. Use **Проверить на сборах** to preview matches on up to 20 past collections without creating cases. Save to apply to future scheduled collections. Clear all triggers and save to disable. Set a reminder or grouping interval to zero to disable it. Overdue cases also notify the owner in the app.

**Время реакции** (Response time). The period is based on creation time. Starting work or dismissing a case counts as the first response. The on-time share includes unanswered overdue cases in its denominator. The median covers actual responses only.

## Scheduled reports

1. Open **Отчёты → Расписание · UTC** (Reports → Schedule). Owners set separate times for yesterday’s report and Monday’s report covering the previous week. Both default to 00:00 UTC. Uncheck either to disable it. Save the schedule to apply it across strategy versions.
2. Keep the application running and collection active. The scheduler processes the latest closed period after the specified time. It does not backfill a series of missed periods or regenerate saved reports.
3. Select **Обновить архив** (Refresh archive), report type and date. The archive lists up to 30 reports of each type for the current version within retention. Comparing online mentions and negative posts requires two consecutive complete periods. **Скачать PDF** and **Скачать Excel** download the selected report.

## Monitoring center

1. Open **Проекты → Центр мониторинга** (Projects → Monitoring center). **Приоритеты проектов** (Project priorities) lists projects with overdue responses first, then urgent signals. Select a row to follow the recommended action. Signals reflect the latest scheduled collection for the current version. Projects with insufficient data count toward incomplete assessments.
2. **Общая очередь** (Shared queue) includes active incidents across all versions of accessible projects, including paused ones. Filter by **Мои инциденты** (Mine), **Просроченные** (Overdue), **Нужен ответственный** (Needs assignment) or **В работе** (In progress). Overdue means a first response is still missing after the deadline. Project roles govern changes.
3. **Обновить сводку** (Refresh summary) checks data and access again. Filters and pagination affect only the list. **Скачать итоги в TXT** (Download totals) saves the timestamp and aggregate counts across all accessible projects without case titles or post texts.

## Project audit

Expand **Аудит проекта** (Project audit) in Overview. Select 1, 7 or 30 days for collection history, posts and search queries. Risk status and the incident queue reflect the time of the check.

1. Start with **Срочно** (Urgent). Open overdue cases or the incident linked to a signal. **Нужен ответственный** (Needs assignment) includes active cases whose assignee has lost access.
2. Follow a source recommendation. Diagnostics keeps the period and opens the first identified connection. Check the error before changing settings. Your project role determines which actions are available.
3. Select **Повторить аудит** (Run again) after making changes. **Скачать аудит в TXT** (Download audit as TXT) saves metrics, recommendations and limitations without post texts. The audit covers up to 50 collections, 500 online posts and 120 collections for query analysis. No recommendations does not guarantee complete monitoring.

## Source diagnostics

1. In **Источники** (Sources), select 1, 7 or 30 days. **Обновить диагностику** (Refresh diagnostics) reads up to 50 recent scheduled collections for the current version without contacting websites. Trials, imports and draft edits are excluded.
2. Expand **Когда были перерывы** (Collection gaps). Check gaps longer than 1.5 scheduled intervals against planned pauses. Missing collections do not imply zero mentions.
3. Expand a source. Permission, a received response and complete processing are separate indicators. Check the error reason, retry time and filtering reasons. For search feeds, review queries without a complete response.
4. If context is configured, **Совпадения без контекста** (Matches without context) lists up to ten unreviewed examples from the latest 500 online posts in the period. Select **Проверить публикацию** (Review post). The owner can rate it. **К диагностике источников** (Back to diagnostics) restores the selected period.

## Compare sources

[![Source checks in a demo project](../frontend/public/site/sources-1440-light.png)](../frontend/public/site/sources-1440-light.png)

On approved pages, OpenBrand looks for news sections, blogs, WordPress feeds, and XML links marked RSS or Atom. Each discovered address needs separate approval. Checks and collection can read up to four different hosts in parallel.

Select **Проверить источники** (Check sources). The source with the most groups of relevant posts comes first. Subsequent sources are ranked by the groups they add. If five new groups come from 20 texts checked, the new content rate is 25%. It depends on the sample and comparison order, not the publisher’s reputation.

For texts of 20–512 words, OpenBrand compares four-word sequences. Grouping requires at least 80% overlap in both directions, matching numeric terms, and matching negations checked by the rules. Similarity does not prove copying. Groups are rebuilt for each check or scheduled run. Volume alerts require a spike in both posts and groups. Negative share is assessed separately.

## Collect pages without RSS

For approved HTML sources, OpenBrand checks `robots.txt` and extracts each visible `article` separately, falling back to the first `main`. It skips menus, forms, nested articles, and blocks marked `hidden` or `aria-hidden="true"`. A heading or `rel="bookmark"` link is kept only if it points to the same HTTPS site without query parameters. Otherwise the source URL is used.

OpenBrand reads the returned HTML. It does not run JavaScript, evaluate CSS, or follow links to fetch full articles. A page of previews yields previews.

## Optional Rust parser

Source installations can use an experimental parser for HTML, RSS 2.0, RSS search, Atom 1.0, and JSON Feed 1/1.1. After building the interface, run these commands from the repository root on macOS or Linux with Rust 1.88 or later:

```sh
cargo build --locked --release --manifest-path rust/collector/Cargo.toml
export OB_FEED_PARSER="$PWD/rust/collector/target/release/openbrand-feed"
uv run --locked python native.py
```

On Windows, set `OB_FEED_PARSER` to the full path to `openbrand-feed.exe`. Unset it and restart to restore the default parser used by the desktop packages.

OpenBrand checks permissions and fetches the document. The parser reads it from stdin, writes JSON to stdout, and does not follow links. Limits: UTF-8, 500,000 bytes, the first 500 entries, and five seconds. Parse errors do not trigger another request. Use the default parser for RSS 1.0, other encodings, or unsupported extensions. Rebuild the parser after updating the source.

[Development and testing](../CONTRIBUTING.md) · [Report a vulnerability](../SECURITY.md) · [Third-party components](../THIRD_PARTY.md)
