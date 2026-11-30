# FinFlow — серверный образ (Next.js standalone + миграции Prisma при старте).
# Сборка: docker build -t finflow:local .
# Запуск: docker compose up -d (см. docs/DEPLOY.md).

# ─── 1. Зависимости ──────────────────────────────────────────────────
# Bun для установки пакетов поверх node (нужен для Prisma CLI и сборки Next).
FROM node:22-bookworm-slim AS deps
COPY --from=oven/bun:1.3 /usr/local/bin/bun /usr/local/bin/bun
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json bun.lock ./
COPY prisma/schema.prisma prisma/
# --frozen-lockfile: версии строго из bun.lock
RUN bun install --frozen-lockfile
# openssl нужен ДО generate: без него Prisma не определяет OpenSSL 3 и
# скачивает движки debian-openssl-1.1.x, которые не работают на bookworm.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
# Генерация клиента Prisma под linux (glibc, openssl 3) — платформа образа.
RUN node node_modules/prisma/build/index.js generate

# ─── 2. Сборка Next.js ───────────────────────────────────────────────
FROM node:22-bookworm-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN node node_modules/next/dist/bin/next build && node scripts/postbuild.mjs
# standalone-вывод может не включить движок Prisma-клиента — добавляем явно.
# Заодно убираем лишние варианты движков, оставшийся от postinstall без openssl.
RUN mkdir -p .next/standalone/node_modules/.prisma .next/standalone/node_modules/@prisma \
    && cp -rL node_modules/.prisma/client .next/standalone/node_modules/.prisma/ \
    && cp -rL node_modules/@prisma/client .next/standalone/node_modules/@prisma/ \
    && find .next/standalone/node_modules/.prisma -name '*openssl-1.1.x*' -delete

# ─── 3. Prisma CLI для миграций ─────────────────────────────────────
# Отдельный минимальный комплект: только CLI с движками под linux.
# Версия совпадает с той, что разрешена в bun.lock.
FROM node:22-bookworm-slim AS migrator
# openssl до npm install: от него зависит, какие движки скачает Prisma (3.0.x).
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /migrator
RUN npm install --omit=dev prisma@6.19.2

# ─── 4. Итоговый образ ──────────────────────────────────────────────
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ=Europe/Moscow \
    DATA_DIR=/data \
    DATABASE_URL=file:/data/db/custom.db \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    FINFLOW_JOBS=1
# sqlite3 — определение старой базы в entrypoint; openssl (libssl3) —
# нужен исполняемым движкам Prisma (в slim-образе его нет).
RUN apt-get update \
    && apt-get install -y --no-install-recommends sqlite3 openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/.next/standalone ./server
COPY --from=build /app/prisma ./prisma
# CLI миграций принадлежит пользователю контейнера: Prisma при запуске
# проверяет и chmod-ит свои движки, иначе «Can't write to .../@prisma/engines».
COPY --from=migrator --chown=node:node /migrator/node_modules ./migrator/node_modules
COPY deploy/entrypoint.sh /app/deploy/entrypoint.sh
# Каталог данных по умолчанию; в compose сюда монтируется том.
RUN mkdir -p /data/db /data/backups/app && chown -R node:node /data
USER node
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=10s --start-period=45s --retries=5 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/app/deploy/entrypoint.sh"]
