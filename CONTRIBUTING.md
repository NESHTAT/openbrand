# Участие в проекте

Опишите задачу в Issue без пользовательских данных. Для изменений создайте отдельную ветку и PR с описанием сценария, проверок и ограничений. Используйте вымышленные примеры.

После [сборки из исходников](docs/guide.ru.md#запуск-из-исходников) выполните из корня:

```sh
uv run --locked python -m unittest tests.check_openbrand
python3 scripts/check_secrets.py
```

Для браузерных проверок установите Chromium через Playwright в `frontend` и задайте `OB_BROWSER=1`. Для сканирования файлов и истории нужен Gitleaks 8.30.1.

Сайт собирается командой `python3 scripts/pages.py` в `dist/pages`. Для проверки запустите `python3 -m http.server 18741 --bind 127.0.0.1 --directory dist/pages` и в другом терминале `node frontend/pages-e2e.mjs`.

При закрытии спринта обновите версии, README и CHANGELOG, проверьте приложения из одного коммита и опубликуйте проверенные файлы с `SHA256SUMS`. После проверки скачивания обновите `#published-release`, пересоберите сайт и выполните `python3 scripts/check_site_release.py`. Перед выкладкой Pages эта проверка сверяет платформы и ссылки с публичным выпуском GitHub без авторизации.

Сборка с управляемым uv Python 3.12.16: на macOS arm64 с Command Line Tools — `uv run --locked python apps/macos/build.py`, на Linux с NSIS и squashfs-tools — `uv run --locked python apps/desktop/build.py`. Автоматические проверки кандидата описаны в `.github/workflows/desktop.yml`.
