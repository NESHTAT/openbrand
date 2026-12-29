# Your first OpenBrand project

[README](../README.md) · [Русский](first-project.ru.md) · **English**

OpenBrand collects mentions from approved public sources and helps you investigate changes in sentiment. In this example, we’ll look into a rise in delivery complaints about a fictional company, Вектор 42 (Vector 42).

## 1. Define the question

After [installation and sign-in](guide.en.md#quick-start), select **Новый проект** (New project). Follow the three steps:

1. **Объект (Subject).** Enter the company name and alternative spellings found in published posts.
2. **Стратегия (Strategy).** For this example, use the query `Вектор 42 доставка` (Vector 42 delivery). Connect a news feed you have permission to monitor. To measure overall sentiment, avoid requiring the word «жалоба» (complaint). That would exclude many neutral and positive posts.
3. **Проверка и запуск (Check and launch).** Check the sources, run a trial, and read a few results. If you see another company with the same name, refine the region or exclusions. Set the interval and select **Запустить мониторинг** (Start monitoring).

Replace the fictional name with your own subject when you create a real project. To explore the interface without connecting sources, open the [demo report](https://openbrand.neshtat.ru/en/?section=reports) with fictional data.

To try a local file instead of an online source, choose `file` and select a JSON file such as `[{"body":"Вектор 42 доставка без задержек"}]`. Select **Тестовый сбор** (Run trial), review the result, then select **Импортировать** (Import). A trial alone adds nothing to the feed. The file stays selected after the trial in the same project version.

## 2. Check what changed

Open **Аналитика → Репутационные риски** (Analytics → Reputation risks). Select two runs in turn and check the number of negative posts against the total. For example, 5 out of 20 and 10 out of 40 both equal 25%. The complaint count doubled, but its share stayed the same.

Read the negative mentions in context. In **Обзор** (Overview), open **Хронология** (Timeline), expand a story, and compare publication and collection dates. You may find that several sites republished an older story on the same day. The earliest date in the sample does not establish authorship.

## 3. Prepare the report

In **Отчёты** (Reports), choose PDF, Excel, or Word. Include the period, sample size, and links to examples. Mention any gaps in source availability when presenting your findings. To compare another brand, [set up a separate project](guide.en.md#compare-brands).

Local sentiment rules run on your device. If you connect enterprise AI, text is sent to an external service for processing. See [data storage and backups](guide.en.md#where-your-data-lives).
