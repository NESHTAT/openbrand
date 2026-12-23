# Сторонние компоненты

Внутренняя библиотека `sgk` содержит используемые OpenBrand модули сбора, поиска и хранения, адаптированные из SGK-Insight. Для запуска не требуются другие репозитории.

Версии серверных зависимостей зафиксированы в `uv.lock`, клиентских — в `frontend/package-lock.json`. Сборка включает Python (PSF), PostgreSQL через pgserver, библиотеки Python и интерфейс на React с Apache ECharts. Тексты лицензий поставляются с соответствующими пакетами и в `THIRD-PARTY-NOTICES.txt`. В Windows используется NSIS, в Linux — AppImage type 2.

Уведомления для Geist, Geist Mono и Inter находятся в `frontend/public/fonts`, для DejaVu Sans — в `assets/fonts/LICENSE`. Знаки GitHub принадлежат их правообладателю.

Опциональный парсер `rust/collector` использует roxmltree и serde_json (MIT или Apache-2.0), scraper и ego-tree (ISC). Версии зависимостей зафиксированы в `rust/collector/Cargo.lock`.

PostgreSQL License

Copyright (c) 1996-2026, PostgreSQL Global Development Group
Copyright (c) 1994, The Regents of the University of California

Permission to use, copy, modify, and distribute this software and its
documentation for any purpose, without fee, and without a written agreement
is hereby granted, provided that the above copyright notice and this
paragraph and the following two paragraphs appear in all copies.

IN NO EVENT SHALL THE UNIVERSITY OF CALIFORNIA BE LIABLE TO ANY PARTY FOR
DIRECT, INDIRECT, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, INCLUDING
LOST PROFITS, ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS
DOCUMENTATION, EVEN IF THE UNIVERSITY OF CALIFORNIA HAS BEEN ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.

THE UNIVERSITY OF CALIFORNIA SPECIFICALLY DISCLAIMS ANY WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS FOR A PARTICULAR PURPOSE. THE SOFTWARE PROVIDED HEREUNDER IS
ON AN "AS IS" BASIS, AND THE UNIVERSITY OF CALIFORNIA HAS NO OBLIGATIONS
TO PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.
