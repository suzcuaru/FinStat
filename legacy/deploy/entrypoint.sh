#!/bin/sh
# FinFlow — запуск контейнера: каталоги данных, секрет, миграции, сервер.
# Ошибка миграций или недоступного каталога данных — понятное сообщение и выход
# с кодом 1, чтобы контейнер не стартовал с пустой или неперенесённой базой.
set -u

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DATA_DIR="${DATA_DIR:-/data}"
export DATABASE_URL="${DATABASE_URL:-file:/data/db/custom.db}"
export PORT="${PORT:-3000}"
export HOSTNAME="${HOSTNAME:-0.0.0.0}"

log() { echo "[finflow] $*"; }
die() { echo "[finflow] ОШИБКА: $*" >&2; exit 1; }

PRISMA_CLI="$APP_DIR/migrator/node_modules/prisma/build/index.js"
SCHEMA="$APP_DIR/prisma/schema.prisma"
[ -f "$PRISMA_CLI" ] || die "Prisma CLI не найден в образе ($PRISMA_CLI)."
[ -f "$SCHEMA" ] || die "Схема Prisma не найдена в образе ($SCHEMA)."

# ─── 1. Каталоги данных ──────────────────────────────────────────────
for d in "$DATA_DIR" "$DATA_DIR/db" "$DATA_DIR/backups/app"; do
    if [ -e "$d" ] && [ ! -d "$d" ]; then
        die "$d существует, но не является каталогом. Проверьте монтирование тома."
    fi
    if [ ! -d "$d" ]; then
        mkdir -p "$d" 2>/dev/null \
            || die "Не удалось создать каталог $d. Том не смонтирован или не принадлежит пользователю контейнера (uid $(id -u)). На Linux: chown -R 1000:1000 <каталог данных>."
    fi
done
[ -w "$DATA_DIR" ] \
    || die "Каталог $DATA_DIR недоступен для записи для uid $(id -u). На Linux: chown -R 1000:1000 $DATA_DIR."
log "Каталог данных: $DATA_DIR"

# ─── 2. Секрет шифрования ───────────────────────────────────────────
# Ключ AES-256-GCM для пароля FTP в базе. Хранится в томе, чтобы переживал
# пересоздание контейнера. При утере секрета сохранённый пароль FTP
# расшифровать нельзя — его придётся ввести заново.
SECRET_FILE="$DATA_DIR/.finflow-secret"
if [ -n "${FINFLOW_SECRET:-}" ]; then
    log "Секрет шифрования взят из переменной окружения FINFLOW_SECRET."
elif [ -f "$SECRET_FILE" ]; then
    FINFLOW_SECRET="$(cat "$SECRET_FILE")"
    [ -n "$FINFLOW_SECRET" ] || die "Файл $SECRET_FILE пуст. Удалите его, чтобы секрет создался заново (пароль FTP потребуется ввести повторно)."
    export FINFLOW_SECRET
    log "Секрет шифрования прочитан из $SECRET_FILE."
else
    FINFLOW_SECRET="$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")" \
        || die "Не удалось сгенерировать секрет шифрования."
    (umask 077 && printf '%s\n' "$FINFLOW_SECRET" > "$SECRET_FILE") \
        || die "Не удалось записать секрет в $SECRET_FILE."
    export FINFLOW_SECRET
    log "Создан новый секрет шифрования: $SECRET_FILE."
    log "Важно: не теряйте этот файл — без него пароль FTP придётся ввести заново."
fi

# ─── 3. Миграции ────────────────────────────────────────────────────
# Файл базы из DATABASE_URL (формат file:<путь>).
DB_FILE=""
case "$DATABASE_URL" in
    file:*)
        DB_FILE="${DATABASE_URL#file:}"
        DB_FILE="${DB_FILE%%\?*}"
        ;;
esac

if [ -n "$DB_FILE" ] && [ -f "$DB_FILE" ] && [ -s "$DB_FILE" ]; then
    HAS_MIG="$(sqlite3 "$DB_FILE" "select count(*) from sqlite_master where type='table' and name='_prisma_migrations';")" \
        || die "Файл базы $DB_FILE повреждён или не читается. Восстановите базу из копии и запустите контейнер снова."
    HAS_AUTH="$(sqlite3 "$DB_FILE" "select count(*) from sqlite_master where type='table' and name='Auth';")" \
        || die "Файл базы $DB_FILE повреждён или не читается. Восстановите базу из копии и запустите контейнер снова."
    if [ "$HAS_MIG" = "0" ] && [ "$HAS_AUTH" != "0" ]; then
        # База старого формата (до журнала проводок и пользователей): схема
        # совпадает с базовой миграцией, но таблицы миграций нет. Помечаем
        # базовую миграцию применённой, остальные накатятся при deploy.
        log "Обнаружена база старого формата — базирование и миграции..."
        node "$PRISMA_CLI" migrate resolve --applied 20261124000000_baseline --schema "$SCHEMA" \
            || die "Не удалось базировать старую базу. Контейнер остановлен."
    fi
fi

log "Применение миграций..."
node "$PRISMA_CLI" migrate deploy --schema "$SCHEMA" \
    || die "Миграции не применились. Если базу переносили вручную — проверьте, что файл лежит в $DATA_DIR/db/custom.db и не повреждён. Контейнер остановлен, чтобы не работать с пустой или неперенесённой базой."
log "Миграции применены."

# ─── 4. Сервер ──────────────────────────────────────────────────────
log "Запуск сервера на порту $PORT..."
exec node "$APP_DIR/server/server.js"
