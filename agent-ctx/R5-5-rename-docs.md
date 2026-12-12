# R5-5 — отчёт: документация (переименование FinFlow → FinStat)

Дата: 12.12.2026 · Исполнитель: агент документации (остановился на лимите использования) + координатор (доделал) · Контракт: `agent-ctx/R5-DESKTOP-CONTRACT.md` (версия 8, раздел 3л)

## Summary

Документация и конфиг проекта переименованы в FinStat по таблице раздела 3л: имена команд и бинарников, переменные `FINSTAT_*`, каталоги данных, файл базы, журнал миграций, формат и имена копий, секрет, cookie, ключи хранилища и события, идентификатор Tauri, образ и ресурсы контейнеров, префиксы временных каталогов. Правила переноса старых данных описаны там, где им место (архитектура, модель данных, API, безопасность, копии, развёртывание, проверка, выпуск). Прежние записи в `docs/TASKS.md` и `docs/PROGRESS.md` не переписаны — в оба файла добавлена заметка о прежнем имени. Агент остановился на лимите использования, оставшуюся часть (переход развёртывания, идентификатор установщика, подраздел тестов переноса, заметки, отчёт) сделал координатор.

## Files Modified

- `docs/00-overview.md`, `docs/01-architecture.md`, `docs/02-data-model.md`, `docs/04-api-contract.md`, `docs/06-security.md`, `docs/07-ui-spec.md`, `docs/08-receipts-qr-ocr.md`, `docs/10-backups.md`, `docs/11-deploy.md`, `docs/12-testing.md`, `docs/13-build.md`, `docs/14-release.md`, `docs/CONTRACTS.md`, `docs/INDEX.md`, `docs/THIRD-PARTY.md`
- `docs/TASKS.md`, `docs/PROGRESS.md` — заметка о прежнем имени (прежние записи не тронуты)
- `AGENTS.md`
- `.zcode/skills/*` и `.zcode/agents/*` — каталоги и файлы переименованы в `finstat-*` (через `git mv`), `name` в frontmatter совпадает с новым именем каталога; `.zcode/THIRD-PARTY.md`, `.zcode/skills/k8s-manifest-generator/SKILL.md`
- `agent-ctx/R5-5-rename-docs.md` — этот отчёт

`README.md`, `templates/CONTRACT.md`, `templates/REPORT.md` — старого имени не содержали, правок не потребовалось. `.zcode/plans/`, `legacy/`, `agent-ctx/` (кроме отчёта) не тронуты.

## Key Changes

1. Имена в тексте документов: `finstat-server`, `finstat-desktop`, крейты `finstat-{core,app,ai,server}`, образ `finstat-server`, сервис и ресурсы `finstat`, манифест `deploy/kubernetes/finstat.yaml`, префиксы временных каталогов.
2. Переменные: `FINSTAT_DB_PATH`, `FINSTAT_SECRET`, `FINSTAT_JOBS`, `FINSTAT_WEB_DIR`, `FINSTAT_BIND`, `FINSTAT_PORT`, `FINSTAT_DOMAIN`, `FINSTAT_DESKTOP_DATA_DIR`, `FINSTAT_NEW_PASSWORD` — с запасным чтением `FINFLOW_*` и одной строкой журнала об устаревшем имени.
3. Каталог данных: `%APPDATA%\FinStat`, `~/.local/share/finstat`; перенос старого каталога при первом запуске (переименование, при неудаче — копирование с проверкой).
4. База: `finstat.db`; перенос файла с `-wal` и `-shm` до открытия; журнал `_finstat_migrations` с переименованием старой таблицы.
5. Копии: формат `finstat-backup`, файлы `finstat-<время>.json`; принимаются и старые `finflow-backup` / `finflow-<время>.json`; список, расписание, FTP и очистка работают с обоими; `.finflow-secret` переименовывается в `.finstat-secret`.
6. Интерфейс: cookie `finstat_session`, ключи и события `finstat-*`, CSS-переменная `--finstat-titlebar-h`, идентификатор `app.finstat.desktop`, productName `FinStat`.
7. Развёртывание: переход существующего развёртывания — путь каталога в compose не меняется, том переживает переименование; если том был с другим именем — сначала перенести данные.
8. Выпуск: идентификатор пакета `app.finstat.desktop`; установщик FinStat не заменяет установленную FinFlow — сначала запустить FinStat, затем удалить старую; значок описан как собранный (R5-4), а не временный.
9. Проверка: подраздел 1.12 «Тесты переноса с прежнего имени (R5-5)» — что именно проверяется на временных каталогах.
10. Скиллы и агенты: каталоги `.zcode/skills/finstat-*`, файлы `.zcode/agents/finstat-*.md`; ссылка в `finstat-ui-conventions` на скилл исправлена на путь `legacy/agent-setup/skills/finflow-feature-dev/SKILL.md` (такого скилла в `.zcode` нет).

## Verification

- `git grep -il finflow -- docs AGENTS.md README.md templates .zcode ':!.zcode/plans'` — 160 строк со старым именем, все из допустимых категорий: история в `docs/PROGRESS.md` (63) и `docs/TASKS.md` (16); пути к старому репозиторию и его worktree (`AGENTS.md`, скилл `finstat-backup-safety`); ссылки на `legacy/agent-setup/skills/*`; описания переноса старых данных (переменные `FINFLOW_*`, каталоги `%APPDATA%\FinFlow`, `finflow.db`, `_finflow_migrations`, `finflow-backup`, `.finflow-secret`, cookie `finflow_session`, ключи `finflow-*`, событие `finflow-custom-icons-changed` — существует только в legacy).
- Проверка кириллицы и структуры — кодом (Python, UTF-8): заголовки в изменённых файлах сохранены (сверено по числу), таблицы не разъехались.
- Сборки и тесты не запускались: задача только документационная, код переименовывается отдельно.

## Deviations from contract

- Агент остановился на лимите использования (сообщение «Usage limit reached for 5 hour»); часть разделов (11, 12, 14, заметки в живых документах, отчёт) доделал координатор.
- Числа тестов и версии документов после переименования кода не обновлены — они меняются вместе с кодом.

## Open questions

- После переименования кода сверить документацию с фактическими именами (числа тестов, версии, имена команд) — это отдельная задача документации.
- Значения в `deploy/kubernetes/README.md` о переходе не описаны: манифесты к кластеру ни разу не применялись, перехода данных нет — если владелец когда-нибудь применит старые манифесты с прежними именами, переход описывать не нужно.

## Status

на проверке — документация описывает целевое состояние по контракту; код переименован не полностью, сверка после него.
