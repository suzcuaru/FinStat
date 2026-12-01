---
name: k8s-manifest-generator
description: "Манифесты Kubernetes для FinStat: Deployment, Service, ConfigMap, Secret, PVC, Ingress по правилам проекта (одна реплика, стратегия Recreate, том ReadWriteOnce для SQLite, запуск не от root). Использовать при правке deploy/kubernetes/ или создании новых ресурсов."
when_to_use: "Любые манифесты Kubernetes: новые ресурсы, изменение Deployment, Ingress, томов, проверка перед применением."
---

# Манифесты Kubernetes

Адаптировано для FinStat из скилла `k8s-manifest-generator` (wshobson/agents, MIT). Файлы проекта: `deploy/kubernetes/finflow.yaml`, описание — `docs/11-deploy.md`.

## Особенности проекта

- База SQLite лежит в томе `ReadWriteOnce`: ровно **одна реплика**, стратегия **`Recreate`**. Вторая копия испортит базу.
- Контейнер работает не от root (`runAsUser`/`runAsGroup`/`fsGroup` 10001) — как пользователь в образе.
- Данные, копии и секреты — только в томе `/data`. В образе и манифестах их быть не должно; ключ — в Secret.
- Состояние: `GET /api/health` (пробы HTTP) и команда `finflow-server healthcheck` (startup).
- За Ingress серверу нужен `TRUST_PROXY=1`, иначе все клиенты делят один лимит входа.

## Порядок работы

1. Решить, какие ресурсы нужны: Namespace, ConfigMap, Secret, PVC, Deployment, Service, Ingress.
2. Писать в один файл `deploy/kubernetes/finflow.yaml` через `---`, либо добавлять новый файл рядом.
3. Проверить перед применением: `kubectl apply --dry-run=client -f deploy/kubernetes/` (схема), при наличии кластера — `--dry-run=server`.
4. Применять только с разрешения владельца и перечислив, что изменится.

## Обязательные поля Deployment

- `replicas: 1`, `strategy.type: Recreate`.
- Образ с конкретным тегом, не `latest`.
- `resources.requests` и `resources.limits`.
- Пробы: `readinessProbe`, `livenessProbe`, `startupProbe`.
- `securityContext`: `runAsNonRoot: true`.
- Метки `app: finflow` в шаблоне пода и селекторе — они должны совпадать.
- `terminationGracePeriodSeconds` достаточно для завершения записи в базу (30 секунд).

## Диагностика

| Симптом | Что смотреть |
|---|---|
| Под не стартует | `kubectl -n finflow describe pod <имя>`, `kubectl -n finflow get events --sort-by='.lastTimestamp'` |
| Не открывается | `kubectl -n finflow get endpoints finflow` — селекторы совпадают с метками пода |
| Настройки не подхватились | Имена ConfigMap и Secret в `envFrom` совпадают с существующими |
| Том не подключается | Другой под держит том: `Recreate` должен был остановить старую копию; проверить `kubectl get pvc` |

## Что не делать

- Не увеличивать `replicas` и не менять `Recreate` на `RollingUpdate`.
- Не класть пароли и ключи в ConfigMap или в репозиторий.
- Не удалять PVC ради «исправления» — там база пользователей.
