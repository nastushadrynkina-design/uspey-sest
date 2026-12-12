# Обязательный Playwright smoke: реализация и передача

Статус на 12 декабря 2026. Корень проекта — текущая папка «Успей съесть ИДЗ».
Запрос пользователя: реализовать гостевой smoke, сначала локально по опубликованному
HTTPS, затем подключить после deploy; не менять облачные А/Б, не отправлять письма,
не сохранять секреты/сеансы. При подготовке коммит/push были запрещены; новым запросом
пользователь разрешил коммит «Добавить Playwright smoke после публикации», push
origin/main без force, ожидание полного run, исправления сбоев без ослабления проверок
и фиксацию результатов. Полный аудит — следующий этап.

## Опорный выпуск и порядок работы

- [Сайт](https://nastushadrynkina-design.github.io/uspey-sest/).
- [Репозиторий](https://github.com/nastushadrynkina-design/uspey-sest), main.
- Первый выпуск Pages: `941c4e21011b59afdf8f0779cd82f4ed41f162da`.
- Выпуск smoke: [7de14bc](https://github.com/nastushadrynkina-design/uspey-sest/commit/7de14bce7f0b99c2942c0851d9c93a85da9bcc48).
- [Полный успешный run №2](https://github.com/nastushadrynkina-design/uspey-sest/actions/runs/49023100091):
  checks → deploy → smoke 3/3 (4,6 с), без повторов и исправлений.
- Проверенный SHA журнала smoke и публичного release.json:
  `7de14bce7f0b99c2942c0851d9c93a85da9bcc48`.
- Локально после deploy строгий HTTPS smoke без legacy-флага: 3/3 (12,4 с).
- [Исторический успешный run №1](https://github.com/nastushadrynkina-design/uspey-sest/actions/runs/48959448426)
  относится только к checks/deploy первого выпуска, без smoke.
- Прочитаны AGENTS/PRD/ARCHITECTURE/README/PAGES-DEPLOYMENT, UI и существующий workflow.
  Повторно сверены учебные ИДЗ2.docx и Памятка к занятию 5.docx из Downloads.
- Сначала получен локальный зелёный HTTPS smoke (3/3), затем изменён workflow.
  Функции, UI, формат хранения, Supabase/RLS/SMTP и облачные списки не менялись.

## Что реализовано

- `@playwright/test` 1.66.0 закреплён в devDependencies/lockfile; Chromium 160.
- `npm run smoke`, `playwright.config.js`, `tests/smoke/guest.spec.js` — 3 теста,
  последовательный запуск, без retries, каждый в новом непостоянном контексте гостя.
- Рецепт → сыр в покупки → куплено → перенос → доступный омлет → reload. Проверяются
  quantities/steps/photo, отсутствие повторного добавления, сохранность today яиц,
  хлеба, непренесённых помидоров и избранного. Куплено само не означает наличие.
- Порядок тост/омлет при равенстве и today; 12 блюд без фильтра, точные 8 при ≤15,
  включая ровно 15 минут; выключение возвращает 12.
- Пустые состояния, заблокированные блюда без запаса; избранное при пустом запасе,
  несколько недостающих ингредиентов, сохранение после reload, снятие today при удалении.
- Все шаги имеют русские названия и явные утверждения видимого результата.
  Также проверяются отсутствие alert/pageerror и попыток внешних запросов.
- Любой запрос браузера вне origin сайта блокируется и проваливает тест. Нет входа,
  писем, persistent profile, сохранения storageState, traces/screenshots/video.
  Личный браузер и его localStorage не используются.

## Идентичность и готовность выпуска

`npm run build` после Vite создаёт `dist/release.json` через
`scripts/release-manifest.mjs`: полный SHA (`GITHUB_SHA` в CI, git HEAD локально)
и SHA-256 всех 15 публичных файлов (HTML/JS/CSS/12 WebP), без переменных/секретов.
`tests/smoke/release-setup.js` ждёт до 120 с, запросы ограничены 10 с; последний запрос
может закончиться позже дедлайна. `release.js` проверяет ожидаемый SHA и все байты,
используя cache-busting, no-store и отказ от redirect. После тестов повторяет проверку.
Несовпадение или недоступность делает smoke красным; старый сайт не считается успехом.

Исторический первый выпуск 941c4e2 был без маркера; новый выпуск smoke уже с release.json.
Для первого локального прогона использован явный
`SMOKE_LEGACY_RELEASE=1`: все 15 файлов совпали со сборкой до/после; это подтверждает
байты исходного выпуска, но не чтение удалённого SHA-маркера. Такой режим в CI запрещён.
Исходники приложения и его прежние зависимости не менялись; JS/CSS имена совпали
с первым выпуском. Маркер — идентификатор сборки, не защита от подмены сервера.

## Workflow

`.github/workflows/pages.yml`: checks → deploy → HTTPS Playwright smoke.
checks экспортирует манифест из того же dist, который загружается в Pages;
deploy экспортирует фактический page_url. smoke needs: [checks, deploy], только main,
не PR, без always/continue-on-error. По умолчанию GitHub требует успеха зависимостей.
Ожидаемый манифест передаётся через job output; повторной сборки в smoke нет.
Node 24, npm ci, `npx playwright install --with-deps chromium`, `npm run smoke`.
Права smoke — contents: read, без environment/Secrets/Pages/OIDC write.
Пустой page_url в CI — ошибка. Тестовые пароли и Secrets не требуются.
Падение сценария/готовности/финальной проверки делает общий run неуспешным.
Уже опубликованный сайт при этом не откатывается.

В журнале Actions видны именованные шаги и упавший expect. Локально создаётся
`playwright-report/index.html`, просмотр — `npx playwright show-report`.
CI не загружает отчёт и сетевые архивы. Игнорирование playwright-report/test-results
уже было настроено и сохранено. Исходные аккаунты/guest/demo/mock/backup не тронуты.

## Фактические проверки

- Первый локальный HTTPS-прогон: **3/3 PASS, 12,1 с**; все 15 файлов совпали до/после.
- `npm test`: **34/34 PASS** (прежние 33 + проверка отказов release gate).
- `npm run build`: успешно, манифест 15 файлов, прежние предупреждения use client
  и JS-чанка 553,38 kB / gzip 164,69 kB остаются.
- Контролируемый запуск с неверным SMOKE_EXPECTED_SHA: **exit 1 до браузера**.
- Отказы gate на чужом SHA, старом HTML, HTTP-ошибке и redirect проверены локально
  без реальной сети; это тест механизма CI, не новая проверка RLS.
- Workflow разбирается локальным YAML-парсером; граф jobs/outputs/права проверены.
- Установка Playwright: npm сообщил 0 vulnerabilities; это не полный аудит.

Итог после подключения workflow и контрольного `npm ci`: **smoke 3/3 PASS за 10,0 с**,
`npm test` **34/34 PASS**, сборка успешна; 15 файлов совпали до/после.
Запрет legacy-режима и отсутствие page_url в CI проверены отдельными CLI-запусками:
оба завершились **exit 1**. YAML и связи jobs/outputs/права проверены Ruby YAML
и локальными утверждениями (не actionlint и не запуском GitHub runner).
`git diff --check` чистый, staged diff пуст; src/public/index.html/vite.config.js
совпадают с HEAD. node_modules/dist/.env.local/playwright-report/test-results игнорируются.
Новые файлы/изменения просмотрены; полный поиск по истории на секреты оставлен аудиту.
После нового разрешения выполнены обычные commit/push в origin/main.
Реальный полный run №2 **успешен**, включая Ubuntu 26.04, установку Chromium,
чтение ожидаемого манифеста из checks, HTTPS-smoke и финальную проверку выпуска.
В журнале: SMOKE_EXPECTED_SHA=7de14bce7f0b99c2942c0851d9c93a85da9bcc48,
HTTPS release ready с тем же SHA, 3 passed (4.6s), HTTPS release unchanged after smoke.
Исправления не потребовались, проверки не отключались и не ослаблялись.
Полная клавиатура/адаптивность, другие движки, Auth/RLS,
сеть/конфликты Supabase, письма и истечение ссылки не входят в этот гостевой smoke.
Исторические реальные результаты Auth/API — PAGES-DEPLOYMENT.md и supabase/*VERIFICATION.md.

## Следующий шаг

Команды обычного запуска и первого legacy-прогона — README.md.
Разрешённый выпуск выполнен и принят по run №2. Результаты фиксируются отдельным
коммитом документов; он также проходит неизменённую цепочку checks/deploy/smoke.
Актуальный последний run для main — на вкладке Actions; SHA публичного выпуска —
в `/uspey-sest/release.json`. При каждом новом выпуске заново сверять SHA/run/маркер,
не переносить результат №2 на иной коммит без проверки.

Для отдельного аудита читать **PLAN-IDZ2-security-audit.md**. Полный аудит здесь не начат.
Не запускать verify-supabase-access.mjs на существующих А/Б: он требует пустых аккаунтов.
Не очищать облачные/локальные списки и не запрашивать пароли/токены в чате.

## Рабочая папка

В начале уже были изменены AGENTS/ARCHITECTURE/PAGES-DEPLOYMENT/PLAN-IDZ2-pages-actions/
PRD/README/supabase/BROWSER-VERIFICATION и не отслеживались этот план и
PLAN-IDZ2-supabase-handoff.md. Прежние изменения сохранены, чужой handoff и прежний
журнал Supabase на подготовке smoke не редактировались. В разрешённый коммит включены
18 проверенных файлов, включая прежнюю документальную фиксацию публичной приёмки.
PLAN-IDZ2-supabase-handoff.md оставлен вне коммита. Секреты, .env.local, личные сеансы,
node_modules/dist/локальные отчёты не добавлены. Перед коммитом npm test 34/34 и build
успешны; просмотрены staged diff и состав, выполнена целевая проверка секретов/путей.
Полный аудит истории не проводился. После фиксации результатов меняются только документы.

## Официальные источники, сверенные перед реализацией

- [Playwright: CI](https://playwright.dev/docs/ci-intro) — установка Chromium с OS-зависимостями.
- [Playwright: configuration](https://playwright.dev/docs/test-configuration) — таймауты,
  workers, forbidOnly и разделение smoke от локальных tests.
- [GitHub: deployments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments)
  — граф задач, окружения и concurrency; настройки первого выпуска сохранены.
