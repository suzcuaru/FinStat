# FinFlow в Kubernetes

Один файл с манифестами: `finflow.yaml`. Полное описание — `docs/11-deploy.md`.

## Перед применением

1. Собрать образ и заменить в `finflow.yaml` `image` на свой адрес:
   `docker build -f deploy/Dockerfile -t <реестр>/finflow-server:<версия> .`
2. Задать ключ шифрования секретов в Secret (`FINFLOW_SECRET`, 32 случайных байта):
   `head -c 32 /dev/urandom | base64`
3. Указать свой домен в Ingress и класс контроллера (`ingressClassName`); при другом контроллере —
   заменить аннотации.
4. При необходимости изменить размер тома в PersistentVolumeClaim (по умолчанию 1 ГиБ).

## Применение и проверка

```sh
kubectl apply -f deploy/kubernetes/
kubectl -n finflow rollout status deploy/finflow
kubectl -n finflow port-forward svc/finflow 8080:80
curl http://127.0.0.1:8080/api/health
```

## Ограничения

- Ровно одна копия сервера: база SQLite лежит в томе `ReadWriteOnce`. Не увеличивайте `replicas`.
- Обновление — с короткой паузой (стратегия `Recreate`): новая копия стартует после остановки старой.
- Данные переживают перезапуск пода и обновление образа, пока том не удалён.
- Копии приложения лежат в том же томе, `/data/backups/app`; чтобы пережить отказ тома,
  настройте отправку копий на FTP (`docs/10-backups.md`).

## Команды в контейнере

```sh
kubectl -n finflow exec deploy/finflow -- finflow-server check
kubectl -n finflow exec deploy/finflow -- finflow-server migrate
kubectl -n finflow exec deploy/finflow -- finflow-server backup create
```

Пароль администратора сбрасывается так (не попадает в историю команд):

```sh
kubectl -n finflow exec deploy/finflow -- env FINFLOW_NEW_PASSWORD='<новый пароль>' finflow-server admin set-password <имя>
```
