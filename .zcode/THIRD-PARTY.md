# Происхождение скиллов и агентов проекта

Проектные скиллы и агенты написаны для FinStat. Два скилла адаптированы из открытых репозиториев;
остальные отобранные материалы оценены, но не устанавливались.

| Что в проекте | Откуда | Лицензия | Как использовано |
|---|---|---|---|
| `.zcode/skills/k8s-manifest-generator` | [wshobson/agents](https://github.com/wshobson/agents), `plugins/kubernetes-operations/skills/k8s-manifest-generator` | MIT | Переписан под проект: одна реплика, `Recreate`, том `ReadWriteOnce`, пользователь 10001 |
| `.zcode/skills/finflow-planning` | [obra/superpowers](https://github.com/obra/superpowers), `skills/writing-plans` | MIT | Структура планирования перенесена в систему контрактов проекта |
| `.zcode/skills/finflow-ui-conventions` | Прежний проект FinFlow | — | Перенесён с пометкой о путях |

## Оценено, но не установлено

| Материал | Причина |
|---|---|
| `anthropics/skills` `doc-coauthoring` | В репозитории нет файла лицензии |
| `uswuth/rustoria` `rust-axum`, `rust-code-audit` | Репозиторий без истории и звёзд; содержание проверять по docs.rs |
| `wshobson/agents` `github-actions-templates` | Без задач для Rust и Tauri; воркфлоу проекта написан отдельно |
| `obra/superpowers` `subagent-driven-development` | Перекрывается `finflow-contracts`; двухступенчатая проверка учтена |
| Роли `rust-engineer`, `react-specialist` (VoltAgent) | Перекрываются `finflow-rust` и `finflow-web` |
| `docker-expert`, `kubernetes-specialist` (VoltAgent, MIT) | Их содержание учтено в агенте `finflow-devops` |
| `security-auditor` (VoltAgent, MIT) | Его содержание учтено в агенте `finflow-security` |
| Готовые скиллы и агенты по Tauri 2, ONNX Runtime, llama.cpp | Не найдены ни в одной коллекции — знания держим в проекте |

## MCP-серверы

| Сервер | Откуда | Лицензия | Назначение |
|---|---|---|---|
| `context7` | [upstash/context7](https://github.com/upstash/context7) | MIT | Актуальная документация библиотек |
| `playwright` | [microsoft/playwright-mcp](https://github.com/microsoft/playwright-mcp) | Apache-2.0 | Проверка интерфейса в браузере |
| `rust-analyzer-mcp` | [zeenix/rust-analyzer-mcp](https://github.com/zeenix/rust-analyzer-mcp) | MIT | Навигация по коду Rust для агентов |

Отклонены: Serena (перекрывается rust-analyzer), Sequential Thinking (в хосте есть встроенные рассуждения), rust-docs-mcp (требует фиксированный nightly).

Скачанные исходники лежат вне репозитория, во временном каталоге, и в проект не попадают.
Дата оценки: 01.12.2026.
