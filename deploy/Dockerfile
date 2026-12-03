# syntax=docker/dockerfile:1
# Образ сервера FinFlow: интерфейс (Bun) и сервер (Rust), затем маленький runtime.
# В образе нет базы, копий, секретов и моделей — они живут в томе /data.
ARG RUST_IMAGE=rust:1-slim-bookworm
ARG BUN_IMAGE=oven/bun:1

# ─── Интерфейс ───────────────────────────────────────────────────────────────
FROM ${BUN_IMAGE} AS web
WORKDIR /web
COPY web/package.json web/bun.lock ./
RUN bun install --frozen-lockfile
COPY web/ ./
RUN bun run build

# ─── Сервер ──────────────────────────────────────────────────────────────────
FROM ${RUST_IMAGE} AS build
WORKDIR /app
# Манифесты копируются первыми, но отдельного слоя зависимостей нет:
# следом сразу копируются крейты и миграции (они вшиты в бинарник).
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY migrations ./migrations
# `src-tauri` — член workspace: cargo разбирает его манифест (и требует исходник
# библиотеки) даже при сборке только сервера.
COPY src-tauri/Cargo.toml ./src-tauri/Cargo.toml
COPY src-tauri/src ./src-tauri/src
ARG PROFILE=release
RUN cargo build --${PROFILE} -p finflow-server

# ─── Runtime ─────────────────────────────────────────────────────────────────
FROM debian:bookworm-slim AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home-dir /data --shell /usr/sbin/nologin finflow \
 && mkdir -p /data /srv/web && chown -R finflow:finflow /data /srv/web
COPY --from=build /app/target/release/finflow-server /usr/local/bin/finflow-server
COPY --from=web /web/dist /srv/web

ENV DATA_DIR=/data \
    FINFLOW_WEB_DIR=/srv/web \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    TZ=Europe/Moscow
VOLUME ["/data"]
USER finflow
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD ["finflow-server", "healthcheck"]
ENTRYPOINT ["finflow-server"]
CMD ["serve"]
