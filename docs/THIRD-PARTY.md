# Сторонние компоненты и лицензии

Назначение: что из чужого кода попадает в сборки FinFlow и на каких условиях. Версия 1 · 2026-12-02 · статус: черновик.
Файл создаётся сценарием `scripts/third-party.ts` по фактическим зависимостям; правки вносят в сценарий,
а не сюда. Проверка перед выпуском: `bun scripts/third-party.ts --check`.

## 1. Итог

| Набор | Компонентов | Прямых зависимостей | Классы |
|---|---|---|---|
| Rust — все пакеты `Cargo.lock`, включая зависимости тестов и сборки | 257 | 24 | разрешающая — 256, разрешающая, нужно указать лицензию — 1, слабое копилево — 0, копилево — 0, проверить вручную — 0 |
| Интерфейс — всё дерево `bun.lock`; в дереве сборки 125 | 392 | 45 | разрешающая — 379, разрешающая, нужно указать лицензию — 1, слабое копилево — 12, копилево — 0, проверить вручную — 0 |
| Сторонние файлы в репозитории | 1 | 1 | разрешающая — 0, разрешающая, нужно указать лицензию — 1, слабое копилево — 0, копилево — 0, проверить вручную — 0 |

Классы:

- *разрешающая* — MIT, Apache-2.0, BSD, ISC, Zlib, BlueOak и подобные: достаточно не убирать уведомления об авторстве;
- *разрешающая, нужно указать лицензию* — OFL (шрифты), CC-BY (данные), CDLA-Permissive: при распространении нужно передать текст лицензии или указать источник;
- *слабое копилево* — MPL, EPL, CDDL, LGPL: обязательства касаются изменений самого компонента; исходники компонентов FinFlow не меняет;
- *копилево* — GPL, AGPL: распространять вместе с несвободным кодом нельзя;
- *проверить вручную* — выражение не разобрано или поле лицензии пустое.

## 2. Rust: пакеты из `Cargo.lock`

«Прямая» — зависимость одного из пакетов workspace (`finflow-core`, `finflow-app`, `finflow-ai`, `finflow-server`),
«транзитивная» — зависимость зависимости. Все пакеты — из crates.io. Лицензии — из полей `license` манифестов.

| Компонент | Версия | Лицензия | Откуда | Класс |
|---|---|---|---|---|
| adler2 | 2.0.1 | 0BSD OR MIT OR Apache-2.0 | транзитивная | разрешающая |
| aead | 0.5.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| aes | 0.8.4 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| aes-gcm | 0.10.3 | Apache-2.0 OR MIT | прямая | разрешающая |
| aho-corasick | 1.1.5 | Unlicense OR MIT | транзитивная | разрешающая |
| allocator-api2 | 0.2.22 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| android_system_properties | 0.1.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| async-compression | 0.4.54 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| async-trait | 0.1.92 | MIT OR Apache-2.0 | прямая | разрешающая |
| atoi | 2.0.0 | MIT | транзитивная | разрешающая |
| atomic-waker | 1.1.2 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| autocfg | 1.5.1 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| axum | 0.8.9 | MIT | прямая | разрешающая |
| axum-core | 0.5.6 | MIT | транзитивная | разрешающая |
| base64 | 0.22.1 | MIT OR Apache-2.0 | прямая | разрешающая |
| base64 | 0.23.1 | MIT OR Apache-2.0 | прямая | разрешающая |
| bitflags | 2.13.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| block-buffer | 0.10.4 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| bumpalo | 3.20.4 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| bytes | 1.12.2 | MIT | транзитивная | разрешающая |
| cc | 1.12.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| cfg_aliases | 0.2.2 | MIT | транзитивная | разрешающая |
| cfg-if | 1.0.5 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| chacha20 | 0.10.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| chrono | 0.4.45 | MIT OR Apache-2.0 | прямая | разрешающая |
| chrono-tz | 0.10.4 | MIT OR Apache-2.0 | прямая | разрешающая |
| cipher | 0.4.4 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| compression-codecs | 0.4.49 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| compression-core | 0.4.34 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| core-foundation-sys | 0.8.7 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| cpufeatures | 0.2.17 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| cpufeatures | 0.3.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| crc | 3.4.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| crc-catalog | 2.5.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| crc32fast | 1.5.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| crossbeam-queue | 0.3.14 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| crossbeam-utils | 0.8.23 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| crypto-common | 0.1.7 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| ctr | 0.9.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| digest | 0.10.7 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| displaydoc | 0.2.7 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| dotenvy | 0.15.7 | MIT | транзитивная | разрешающая |
| either | 1.19.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| equivalent | 1.0.3 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| errno | 0.3.15 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| event-listener | 5.4.2 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| find-msvc-tools | 0.1.16 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| flate2 | 1.1.11 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| flume | 0.11.1 | Apache-2.0/MIT | транзитивная | разрешающая |
| foldhash | 0.1.5 | Zlib | транзитивная | разрешающая |
| form_urlencoded | 1.2.3 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| futures-channel | 0.3.34 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| futures-core | 0.3.34 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| futures-executor | 0.3.34 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| futures-intrusive | 0.5.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| futures-io | 0.3.34 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| futures-sink | 0.3.34 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| futures-task | 0.3.34 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| futures-util | 0.3.34 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| generic-array | 0.14.7 | MIT | транзитивная | разрешающая |
| getrandom | 0.2.17 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| getrandom | 0.3.4 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| getrandom | 0.4.3 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| ghash | 0.5.1 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| hashbrown | 0.15.5 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| hashbrown | 0.17.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| hashlink | 0.10.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| heck | 0.5.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| hex | 0.4.3 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| hmac | 0.12.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| http | 1.5.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| http-body | 1.1.0 | MIT | транзитивная | разрешающая |
| http-body-util | 0.1.5 | MIT | транзитивная | разрешающая |
| http-range-header | 0.4.2 | MIT | транзитивная | разрешающая |
| httparse | 1.10.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| httpdate | 1.0.3 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| hyper | 1.13.0 | MIT | транзитивная | разрешающая |
| hyper-rustls | 0.27.10 | Apache-2.0 OR ISC OR MIT | транзитивная | разрешающая |
| hyper-util | 0.1.21 | MIT | транзитивная | разрешающая |
| iana-time-zone | 0.1.65 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| iana-time-zone-haiku | 0.1.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| icu_collections | 2.4.0 | Unicode-3.0 | транзитивная | разрешающая |
| icu_locale_core | 2.4.0 | Unicode-3.0 | транзитивная | разрешающая |
| icu_normalizer | 2.4.0 | Unicode-3.0 | транзитивная | разрешающая |
| icu_normalizer_data | 2.4.0 | Unicode-3.0 | транзитивная | разрешающая |
| icu_properties | 2.4.0 | Unicode-3.0 | транзитивная | разрешающая |
| icu_properties_data | 2.4.0 | Unicode-3.0 | транзитивная | разрешающая |
| icu_provider | 2.4.0 | Unicode-3.0 | транзитивная | разрешающая |
| idna | 1.1.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| idna_adapter | 1.2.2 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| indexmap | 2.14.2 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| inout | 0.1.4 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| ipnet | 2.12.3 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| itoa | 1.0.19 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| jiff | 1.1.0 | Unlicense OR MIT | транзитивная | разрешающая |
| jiff-core | 1.1.0 | Unlicense OR MIT | транзитивная | разрешающая |
| jiff-static | 1.1.0 | Unlicense OR MIT | транзитивная | разрешающая |
| js-sys | 0.3.107 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| lazy-regex | 3.6.2 | MIT | транзитивная | разрешающая |
| lazy-regex-proc_macros | 3.6.2 | MIT | транзитивная | разрешающая |
| libc | 0.2.191 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| libsqlite3-sys | 0.30.1 | MIT | транзитивная | разрешающая |
| litemap | 0.8.3 | Unicode-3.0 | транзитивная | разрешающая |
| lock_api | 0.4.14 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| log | 0.4.35 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| lru-slab | 0.1.3 | MIT OR Apache-2.0 OR Zlib | транзитивная | разрешающая |
| matchit | 0.8.4 | MIT AND BSD-3-Clause | транзитивная | разрешающая |
| memchr | 2.8.3 | Unlicense OR MIT | транзитивная | разрешающая |
| mime | 0.3.18 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| mime_guess | 2.0.5 | MIT | транзитивная | разрешающая |
| miniz_oxide | 0.9.1 | MIT OR Zlib OR Apache-2.0 | транзитивная | разрешающая |
| mio | 1.2.5 | MIT | транзитивная | разрешающая |
| num-traits | 0.2.19 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| once_cell | 1.21.4 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| opaque-debug | 0.3.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| parking | 2.2.1 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| parking_lot | 0.12.5 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| parking_lot_core | 0.9.12 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| pbkdf2 | 0.12.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| percent-encoding | 2.3.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| phf | 0.12.1 | MIT | транзитивная | разрешающая |
| phf_shared | 0.12.1 | MIT | транзитивная | разрешающая |
| pin-project | 1.2.0 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| pin-project-internal | 1.2.0 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| pin-project-lite | 0.2.18 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| pkg-config | 0.3.34 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| polyval | 0.6.2 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| portable-atomic | 1.15.0 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| portable-atomic-util | 0.2.8 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| potential_utf | 0.1.6 | Unicode-3.0 | транзитивная | разрешающая |
| ppv-lite86 | 0.2.21 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| proc-macro2 | 1.0.107 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| quinn | 0.11.12 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| quinn-proto | 0.11.19 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| quinn-udp | 0.5.16 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| quote | 1.0.47 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| r-efi | 5.3.0 | MIT OR Apache-2.0 OR LGPL-2.1-or-later | транзитивная | разрешающая |
| r-efi | 6.0.0 | MIT OR Apache-2.0 OR LGPL-2.1-or-later | транзитивная | разрешающая |
| rand | 0.10.4 | MIT OR Apache-2.0 | прямая | разрешающая |
| rand | 0.9.5 | MIT OR Apache-2.0 | прямая | разрешающая |
| rand_chacha | 0.9.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| rand_core | 0.10.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| rand_core | 0.6.4 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| rand_core | 0.9.5 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| rand_pcg | 0.10.3 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| redox_syscall | 0.5.18 | MIT | транзитивная | разрешающая |
| regex | 1.13.2 | MIT OR Apache-2.0 | прямая | разрешающая |
| regex-automata | 0.4.19 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| regex-syntax | 0.8.12 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| reqwest | 0.12.28 | MIT OR Apache-2.0 | прямая | разрешающая |
| ring | 0.17.14 | Apache-2.0 AND ISC | транзитивная | разрешающая |
| rustc-hash | 2.1.3 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| rustls | 0.23.47 | Apache-2.0 OR ISC OR MIT | прямая | разрешающая |
| rustls-pki-types | 1.16.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| rustls-webpki | 0.103.17 | ISC | транзитивная | разрешающая |
| rustversion | 1.0.23 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| ryu | 1.0.23 | Apache-2.0 OR BSL-1.0 | транзитивная | разрешающая |
| salsa20 | 0.10.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| scopeguard | 1.2.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| scrypt | 0.11.0 | MIT OR Apache-2.0 | прямая | разрешающая |
| serde | 1.0.229 | MIT OR Apache-2.0 | прямая | разрешающая |
| serde_core | 1.0.229 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| serde_derive | 1.0.229 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| serde_json | 1.0.154 | MIT OR Apache-2.0 | прямая | разрешающая |
| serde_path_to_error | 0.1.20 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| serde_urlencoded | 0.7.1 | MIT/Apache-2.0 | транзитивная | разрешающая |
| sha2 | 0.10.9 | MIT OR Apache-2.0 | прямая | разрешающая |
| shlex | 2.0.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| signal-hook-registry | 1.4.8 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| simd-adler32 | 0.3.10 | MIT | транзитивная | разрешающая |
| siphasher | 1.0.4 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| slab | 0.4.12 | MIT | транзитивная | разрешающая |
| smallvec | 1.16.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| socket2 | 0.6.5 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| spin | 0.9.9 | MIT | транзитивная | разрешающая |
| sqlx | 0.8.6 | MIT OR Apache-2.0 | прямая | разрешающая |
| sqlx-core | 0.8.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| sqlx-macros | 0.8.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| sqlx-macros-core | 0.8.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| sqlx-sqlite | 0.8.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| stable_deref_trait | 1.2.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| subtle | 2.6.1 | BSD-3-Clause | транзитивная | разрешающая |
| suppaftp | 13.1.0 | MIT OR Apache-2.0 | прямая | разрешающая |
| syn | 2.0.119 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| syn | 3.0.10 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| sync_wrapper | 1.0.2 | Apache-2.0 | транзитивная | разрешающая |
| synstructure | 0.14.0 | MIT | транзитивная | разрешающая |
| thiserror | 2.0.21 | MIT OR Apache-2.0 | прямая | разрешающая |
| thiserror-impl | 2.0.21 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| tinystr | 0.8.5 | Unicode-3.0 | транзитивная | разрешающая |
| tinyvec | 1.13.3 | Zlib OR Apache-2.0 OR MIT | транзитивная | разрешающая |
| tokio | 1.54.1 | MIT | прямая | разрешающая |
| tokio-macros | 2.7.2 | MIT | транзитивная | разрешающая |
| tokio-rustls | 0.26.6 | MIT OR Apache-2.0 | прямая | разрешающая |
| tokio-stream | 0.1.19 | MIT | транзитивная | разрешающая |
| tokio-util | 0.7.20 | MIT | транзитивная | разрешающая |
| tower | 0.5.3 | MIT | прямая | разрешающая |
| tower-http | 0.6.11 | MIT | прямая | разрешающая |
| tower-layer | 0.3.3 | MIT | транзитивная | разрешающая |
| tower-service | 0.3.3 | MIT | транзитивная | разрешающая |
| tracing | 0.1.44 | MIT | транзитивная | разрешающая |
| tracing-attributes | 0.1.31 | MIT | транзитивная | разрешающая |
| tracing-core | 0.1.36 | MIT | транзитивная | разрешающая |
| try-lock | 0.2.5 | MIT | транзитивная | разрешающая |
| typenum | 1.20.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| unicase | 2.10.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| unicode-ident | 1.0.27 | (MIT OR Apache-2.0) AND Unicode-3.0 | транзитивная | разрешающая |
| universal-hash | 0.5.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| untrusted | 0.9.0 | ISC | транзитивная | разрешающая |
| url | 2.5.9 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| utf_types | 1.0.0 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| utf8_iter | 1.1.0 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| uuid | 1.29.3 | Apache-2.0 OR MIT | прямая | разрешающая |
| vcpkg | 0.2.15 | MIT/Apache-2.0 | транзитивная | разрешающая |
| version_check | 0.9.5 | MIT/Apache-2.0 | транзитивная | разрешающая |
| want | 0.3.2 | MIT | транзитивная | разрешающая |
| wasi | 0.11.1+wasi-snapshot-preview1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | транзитивная | разрешающая |
| wasip2 | 1.0.4+wasi-0.2.12 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | транзитивная | разрешающая |
| wasm-bindgen | 0.2.130 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| wasm-bindgen-futures | 0.4.80 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| wasm-bindgen-macro | 0.2.130 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| wasm-bindgen-macro-support | 0.2.130 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| wasm-bindgen-shared | 0.2.130 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| web-sys | 0.3.107 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| web-time | 1.1.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| webpki-roots | 1.0.12 | CDLA-Permissive-2.0 | транзитивная | разрешающая, нужно указать лицензию |
| windows_aarch64_gnullvm | 0.52.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows_aarch64_msvc | 0.52.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows_i686_gnu | 0.52.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows_i686_gnullvm | 0.52.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows_i686_msvc | 0.52.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows_x86_64_gnu | 0.52.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows_x86_64_gnullvm | 0.52.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows_x86_64_msvc | 0.52.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows-core | 0.62.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows-implement | 0.60.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows-interface | 0.59.3 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows-link | 0.2.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows-result | 0.4.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows-strings | 0.5.1 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows-sys | 0.52.0 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows-sys | 0.61.2 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| windows-targets | 0.52.6 | MIT OR Apache-2.0 | транзитивная | разрешающая |
| wit-bindgen | 0.57.1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | транзитивная | разрешающая |
| writeable | 0.6.4 | Unicode-3.0 | транзитивная | разрешающая |
| yoke | 0.8.4 | Unicode-3.0 | транзитивная | разрешающая |
| yoke-derive | 0.8.4 | Unicode-3.0 | транзитивная | разрешающая |
| zerocopy | 0.8.66 | BSD-2-Clause OR Apache-2.0 OR MIT | транзитивная | разрешающая |
| zerocopy-derive | 0.8.66 | BSD-2-Clause OR Apache-2.0 OR MIT | транзитивная | разрешающая |
| zerofrom | 0.1.8 | Unicode-3.0 | транзитивная | разрешающая |
| zerofrom-derive | 0.1.8 | Unicode-3.0 | транзитивная | разрешающая |
| zeroize | 1.9.2 | Apache-2.0 OR MIT | транзитивная | разрешающая |
| zerotrie | 0.2.5 | Unicode-3.0 | транзитивная | разрешающая |
| zerovec | 0.11.9 | Unicode-3.0 | транзитивная | разрешающая |
| zerovec-derive | 0.11.7 | Unicode-3.0 | транзитивная | разрешающая |
| zlib-rs | 0.6.9 | Zlib | транзитивная | разрешающая |
| zmij | 1.0.23 | MIT | транзитивная | разрешающая |

## 3. Интерфейс: пакеты из `web/bun.lock`

«В дереве сборки» — пакет достижим по `dependencies` и `peerDependencies` от `dependencies` корня; «инструментарий» —
нужен только для разработки (`devDependencies` и их деревья). Лицензии — из полей `license` манифестов установленных
пакетов; для необязательных бинарных пакетов под другие платформы (не установлены на этой машине) берётся
лицензия основного пакета — таблица `PLATFORM_LICENSE` в сценарии.

| Компонент | Версия | Лицензия | Откуда | Класс |
|---|---|---|---|---|
| @babel/code-frame | 7.29.7 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/compat-data | 7.29.7 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/core | 7.29.16 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/generator | 7.29.16 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/helper-compilation-targets | 7.29.13 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/helper-globals | 7.29.7 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/helper-module-imports | 7.29.7 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/helper-module-transforms | 7.29.16 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/helper-plugin-utils | 7.29.7 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/helper-string-parser | 7.29.15 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/helper-validator-identifier | 7.29.7 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/helper-validator-option | 7.29.7 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/helpers | 7.29.16 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/parser | 7.29.15 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/plugin-transform-react-jsx-self | 7.29.7 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/plugin-transform-react-jsx-source | 7.29.7 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/runtime | 7.29.16 | MIT | транзитивная, в дереве сборки | разрешающая |
| @babel/template | 7.29.7 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/traverse | 7.29.16 | MIT | транзитивная, инструментарий | разрешающая |
| @babel/types | 7.29.15 | MIT | транзитивная, инструментарий | разрешающая |
| @emnapi/core | 1.11.3 | MIT | транзитивная, инструментарий | разрешающая |
| @emnapi/runtime | 1.11.3 | MIT | транзитивная, инструментарий | разрешающая |
| @emnapi/wasi-threads | 1.2.3 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/aix-ppc64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/android-arm | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/android-arm64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/android-x64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/darwin-arm64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/darwin-x64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/freebsd-arm64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/freebsd-x64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/linux-arm | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/linux-arm64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/linux-ia32 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/linux-loong64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/linux-mips64el | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/linux-ppc64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/linux-riscv64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/linux-s390x | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/linux-x64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/netbsd-arm64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/netbsd-x64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/openbsd-arm64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/openbsd-x64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/openharmony-arm64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/sunos-x64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/win32-arm64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/win32-ia32 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @esbuild/win32-x64 | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| @eslint-community/eslint-utils | 4.10.1 | MIT | транзитивная, инструментарий | разрешающая |
| @eslint-community/regexpp | 4.12.4 | MIT | транзитивная, инструментарий | разрешающая |
| @eslint/config-array | 0.21.2 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| @eslint/config-helpers | 0.4.2 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| @eslint/core | 0.17.0 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| @eslint/eslintrc | 3.3.7 | MIT | транзитивная, инструментарий | разрешающая |
| @eslint/js | 9.39.5 | MIT | прямая (devDependencies), инструментарий | разрешающая |
| @eslint/object-schema | 2.1.7 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| @eslint/plugin-kit | 0.4.1 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| @floating-ui/core | 1.8.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @floating-ui/dom | 1.8.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @floating-ui/react-dom | 2.1.9 | MIT | транзитивная, в дереве сборки | разрешающая |
| @floating-ui/utils | 0.2.12 | MIT | транзитивная, в дереве сборки | разрешающая |
| @humanfs/core | 0.19.2 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| @humanfs/node | 0.16.8 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| @humanfs/types | 0.15.0 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| @humanwhocodes/module-importer | 1.0.1 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| @humanwhocodes/retry | 0.4.3 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| @isaacs/nonrecursive-glob-match | 1.1.0 | BlueOak-1.0.0 | транзитивная, инструментарий | разрешающая |
| @jridgewell/gen-mapping | 0.3.13 | MIT | транзитивная, инструментарий | разрешающая |
| @jridgewell/remapping | 2.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @jridgewell/resolve-uri | 3.1.3 | MIT | транзитивная, инструментарий | разрешающая |
| @jridgewell/sourcemap-codec | 1.6.0 | MIT | транзитивная, инструментарий | разрешающая |
| @jridgewell/trace-mapping | 0.3.31 | MIT | транзитивная, инструментарий | разрешающая |
| @napi-rs/wasm-runtime | 1.2.7 | MIT | транзитивная, инструментарий | разрешающая |
| @radix-ui/number | 1.1.3 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/primitive | 1.2.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-accordion | 1.3.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-alert-dialog | 1.2.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-arrow | 1.1.17 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-avatar | 1.3.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-checkbox | 1.4.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-collapsible | 1.2.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-collection | 1.2.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-compose-refs | 1.1.5 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-context | 1.3.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-dialog | 1.3.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-direction | 1.2.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-dismissable-layer | 1.2.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-dropdown-menu | 2.2.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-focus-guards | 1.2.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-focus-scope | 1.3.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-id | 1.1.4 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-label | 2.1.17 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-menu | 2.2.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-popover | 1.3.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-popper | 1.4.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-portal | 1.2.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-presence | 1.1.11 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-primitive | 2.2.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-progress | 1.2.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-roving-focus | 1.2.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-select | 2.4.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-separator | 1.2.0 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-slider | 1.6.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-slot | 1.5.0 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-switch | 1.4.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-tabs | 1.2.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-toast | 1.3.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-tooltip | 1.4.1 | MIT | прямая, в дереве сборки | разрешающая |
| @radix-ui/react-use-callback-ref | 1.1.5 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-use-controllable-state | 1.3.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-use-effect-event | 0.0.5 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-use-is-hydrated | 0.1.3 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-use-layout-effect | 1.1.4 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-use-rect | 1.1.4 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-use-size | 1.1.5 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/react-visually-hidden | 1.2.13 | MIT | транзитивная, в дереве сборки | разрешающая |
| @radix-ui/rect | 1.1.3 | MIT | транзитивная, в дереве сборки | разрешающая |
| @rolldown/pluginutils | 1.0.0-beta.27 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-android-arm-eabi | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-android-arm64 | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-android-x64 | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-darwin-arm64 | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-darwin-x64 | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-freebsd-arm64 | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-freebsd-x64 | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-arm-gnueabihf | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-arm-musleabihf | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-arm64-gnu | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-arm64-musl | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-loong64-gnu | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-loong64-musl | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-ppc64-gnu | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-ppc64-musl | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-riscv64-gnu | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-riscv64-musl | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-s390x-gnu | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-x64-gnu | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-linux-x64-musl | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-openbsd-x64 | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-openharmony-arm64 | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-win32-arm64-msvc | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-win32-ia32-msvc | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-win32-x64-gnu | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @rollup/rollup-win32-x64-msvc | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/node | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-android-arm64 | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-darwin-arm64 | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-darwin-x64 | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-freebsd-x64 | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-linux-arm-gnueabihf | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-linux-arm64-gnu | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-linux-arm64-musl | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-linux-x64-gnu | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-linux-x64-musl | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-wasm32-wasi | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-win32-arm64-msvc | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/oxide-win32-x64-msvc | 4.3.5 | MIT | транзитивная, инструментарий | разрешающая |
| @tailwindcss/vite | 4.3.5 | MIT | прямая (devDependencies), инструментарий | разрешающая |
| @tybys/wasm-util | 0.10.5 | MIT | транзитивная, инструментарий | разрешающая |
| @types/babel__core | 7.20.5 | MIT | транзитивная, инструментарий | разрешающая |
| @types/babel__generator | 7.27.0 | MIT | транзитивная, инструментарий | разрешающая |
| @types/babel__template | 7.4.4 | MIT | транзитивная, инструментарий | разрешающая |
| @types/babel__traverse | 7.28.0 | MIT | транзитивная, инструментарий | разрешающая |
| @types/d3-array | 3.2.2 | MIT | транзитивная, в дереве сборки | разрешающая |
| @types/d3-color | 3.1.3 | MIT | транзитивная, в дереве сборки | разрешающая |
| @types/d3-ease | 3.0.2 | MIT | транзитивная, в дереве сборки | разрешающая |
| @types/d3-interpolate | 3.0.4 | MIT | транзитивная, в дереве сборки | разрешающая |
| @types/d3-path | 3.1.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| @types/d3-scale | 4.0.9 | MIT | транзитивная, в дереве сборки | разрешающая |
| @types/d3-shape | 3.2.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| @types/d3-time | 3.0.4 | MIT | транзитивная, в дереве сборки | разрешающая |
| @types/d3-timer | 3.0.2 | MIT | транзитивная, в дереве сборки | разрешающая |
| @types/estree | 1.0.11 | MIT | транзитивная, инструментарий | разрешающая |
| @types/json-schema | 7.0.15 | MIT | транзитивная, инструментарий | разрешающая |
| @types/node | 22.20.7 | MIT | прямая (devDependencies), инструментарий | разрешающая |
| @types/node | 26.6.11 | MIT | прямая (devDependencies), инструментарий | разрешающая |
| @types/react | 19.3.3 | MIT | прямая (devDependencies), в дереве сборки | разрешающая |
| @types/react-dom | 19.3.0 | MIT | прямая (devDependencies), в дереве сборки | разрешающая |
| @typescript-eslint/eslint-plugin | 8.74.0 | MIT | транзитивная, инструментарий | разрешающая |
| @typescript-eslint/parser | 8.74.0 | MIT | транзитивная, инструментарий | разрешающая |
| @typescript-eslint/project-service | 8.74.0 | MIT | транзитивная, инструментарий | разрешающая |
| @typescript-eslint/scope-manager | 8.74.0 | MIT | транзитивная, инструментарий | разрешающая |
| @typescript-eslint/tsconfig-utils | 8.74.0 | MIT | транзитивная, инструментарий | разрешающая |
| @typescript-eslint/type-utils | 8.74.0 | MIT | транзитивная, инструментарий | разрешающая |
| @typescript-eslint/types | 8.74.0 | MIT | транзитивная, инструментарий | разрешающая |
| @typescript-eslint/typescript-estree | 8.74.0 | MIT | транзитивная, инструментарий | разрешающая |
| @typescript-eslint/utils | 8.74.0 | MIT | транзитивная, инструментарий | разрешающая |
| @typescript-eslint/visitor-keys | 8.74.0 | MIT | транзитивная, инструментарий | разрешающая |
| @vitejs/plugin-react | 4.7.0 | MIT | прямая (devDependencies), инструментарий | разрешающая |
| acorn | 8.19.0 | MIT | транзитивная, инструментарий | разрешающая |
| acorn-jsx | 5.3.2 | MIT | транзитивная, инструментарий | разрешающая |
| ajv | 6.15.0 | MIT | транзитивная, инструментарий | разрешающая |
| ansi-styles | 4.3.0 | MIT | транзитивная, инструментарий | разрешающая |
| argparse | 2.0.1 | Python-2.0 | транзитивная, инструментарий | разрешающая |
| aria-hidden | 1.2.6 | MIT | транзитивная, в дереве сборки | разрешающая |
| attr-accept | 2.2.5 | MIT | транзитивная, в дереве сборки | разрешающая |
| balanced-match | 1.0.2 | MIT | транзитивная, инструментарий | разрешающая |
| balanced-match | 4.0.4 | MIT | транзитивная, инструментарий | разрешающая |
| baseline-browser-mapping | 2.11.41 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| brace-expansion | 1.1.22 | MIT | транзитивная, инструментарий | разрешающая |
| brace-expansion | 5.1.2 | MIT | транзитивная, инструментарий | разрешающая |
| browserslist | 4.29.6 | MIT | транзитивная, инструментарий | разрешающая |
| bun-types | 1.4.5 | MIT | прямая (devDependencies), инструментарий | разрешающая |
| callsites | 3.1.0 | MIT | транзитивная, инструментарий | разрешающая |
| caniuse-lite | 1.0.30001829 | CC-BY-4.0 | транзитивная, инструментарий | разрешающая, нужно указать лицензию |
| chalk | 4.1.2 | MIT | транзитивная, инструментарий | разрешающая |
| class-variance-authority | 0.7.1 | Apache-2.0 | прямая, в дереве сборки | разрешающая |
| clsx | 2.1.1 | MIT | прямая, в дереве сборки | разрешающая |
| cmdk | 1.1.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| color-convert | 2.0.1 | MIT | транзитивная, инструментарий | разрешающая |
| color-name | 1.1.4 | MIT | транзитивная, инструментарий | разрешающая |
| concat-map | 0.0.1 | MIT | транзитивная, инструментарий | разрешающая |
| convert-source-map | 2.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| cross-spawn | 7.1.2 | MIT | транзитивная, инструментарий | разрешающая |
| csstype | 3.2.4 | MIT | транзитивная, в дереве сборки | разрешающая |
| d3-array | 3.2.5 | ISC | транзитивная, в дереве сборки | разрешающая |
| d3-color | 3.1.1 | ISC | транзитивная, в дереве сборки | разрешающая |
| d3-ease | 3.0.2 | BSD-3-Clause | транзитивная, в дереве сборки | разрешающая |
| d3-format | 3.1.3 | ISC | транзитивная, в дереве сборки | разрешающая |
| d3-interpolate | 3.0.2 | ISC | транзитивная, в дереве сборки | разрешающая |
| d3-path | 3.1.1 | ISC | транзитивная, в дереве сборки | разрешающая |
| d3-scale | 4.0.3 | ISC | транзитивная, в дереве сборки | разрешающая |
| d3-shape | 3.2.1 | ISC | транзитивная, в дереве сборки | разрешающая |
| d3-time | 3.1.1 | ISC | транзитивная, в дереве сборки | разрешающая |
| d3-time-format | 4.1.1 | ISC | транзитивная, в дереве сборки | разрешающая |
| d3-timer | 3.0.2 | ISC | транзитивная, в дереве сборки | разрешающая |
| date-fns | 3.6.0 | MIT | прямая, инструментарий | разрешающая |
| date-fns | 4.4.0 | MIT | прямая, в дереве сборки | разрешающая |
| debug | 4.4.3 | MIT | транзитивная, инструментарий | разрешающая |
| decimal.js-light | 2.5.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| deep-is | 0.1.4 | MIT | транзитивная, инструментарий | разрешающая |
| deepmerge | 4.3.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| detect-libc | 2.1.2 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| detect-node-es | 1.1.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| dom-helpers | 5.2.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| electron-to-chromium | 1.5.496 | ISC | транзитивная, инструментарий | разрешающая |
| embla-carousel | 8.6.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| embla-carousel-react | 8.6.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| embla-carousel-reactive-utils | 8.6.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| enhanced-resolve | 5.27.1 | MIT | транзитивная, инструментарий | разрешающая |
| esbuild | 0.28.2 | MIT | транзитивная, инструментарий | разрешающая |
| escalade | 3.2.0 | MIT | транзитивная, инструментарий | разрешающая |
| escape-string-regexp | 4.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| eslint | 9.39.5 | MIT | прямая (devDependencies), инструментарий | разрешающая |
| eslint-plugin-react-hooks | 5.2.0 | MIT | прямая (devDependencies), инструментарий | разрешающая |
| eslint-scope | 8.4.0 | BSD-2-Clause | транзитивная, инструментарий | разрешающая |
| eslint-visitor-keys | 3.4.3 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| eslint-visitor-keys | 4.2.1 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| eslint-visitor-keys | 5.0.1 | Apache-2.0 | транзитивная, инструментарий | разрешающая |
| espree | 10.4.0 | BSD-2-Clause | транзитивная, инструментарий | разрешающая |
| esquery | 1.7.0 | BSD-3-Clause | транзитивная, инструментарий | разрешающая |
| esrecurse | 4.3.0 | BSD-2-Clause | транзитивная, инструментарий | разрешающая |
| estraverse | 5.3.0 | BSD-2-Clause | транзитивная, инструментарий | разрешающая |
| esutils | 2.0.3 | BSD-2-Clause | транзитивная, инструментарий | разрешающая |
| eventemitter3 | 4.0.7 | MIT | транзитивная, в дереве сборки | разрешающая |
| fast-deep-equal | 3.1.3 | MIT | транзитивная, инструментарий | разрешающая |
| fast-equals | 5.4.6 | MIT | транзитивная, в дереве сборки | разрешающая |
| fast-json-stable-stringify | 2.1.0 | MIT | транзитивная, инструментарий | разрешающая |
| fast-levenshtein | 2.0.6 | MIT | транзитивная, инструментарий | разрешающая |
| fdir | 6.5.0 | MIT | транзитивная, инструментарий | разрешающая |
| file-entry-cache | 8.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| file-selector | 2.1.2 | MIT | транзитивная, в дереве сборки | разрешающая |
| find-up | 5.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| flat-cache | 4.0.1 | MIT | транзитивная, инструментарий | разрешающая |
| flatted | 3.5.0 | ISC | транзитивная, инструментарий | разрешающая |
| framer-motion | 12.43.0 | MIT | прямая, в дереве сборки | разрешающая |
| fsevents | 2.3.3 | MIT | транзитивная, инструментарий | разрешающая |
| gensync | 1.0.0-beta.2 | MIT | транзитивная, инструментарий | разрешающая |
| get-nonce | 1.0.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| glob-parent | 6.0.2 | ISC | транзитивная, инструментарий | разрешающая |
| globals | 14.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| graceful-fs | 4.2.12 | BlueOak-1.0.0 | транзитивная, инструментарий | разрешающая |
| has-flag | 4.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| ignore | 5.3.2 | MIT | транзитивная, инструментарий | разрешающая |
| ignore | 7.0.17 | MIT | транзитивная, инструментарий | разрешающая |
| import-fresh | 3.3.1 | MIT | транзитивная, инструментарий | разрешающая |
| imurmurhash | 0.1.4 | MIT | транзитивная, инструментарий | разрешающая |
| input-otp | 1.5.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| internmap | 2.0.3 | ISC | транзитивная, в дереве сборки | разрешающая |
| is-extglob | 2.1.1 | MIT | транзитивная, инструментарий | разрешающая |
| is-glob | 4.0.3 | MIT | транзитивная, инструментарий | разрешающая |
| isexe | 2.0.0 | ISC | транзитивная, инструментарий | разрешающая |
| jiti | 2.7.0 | MIT | транзитивная, инструментарий | разрешающая |
| js-tokens | 4.0.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| js-yaml | 4.3.2 | MIT | транзитивная, инструментарий | разрешающая |
| jsesc | 3.1.0 | MIT | транзитивная, инструментарий | разрешающая |
| json-buffer | 3.0.1 | MIT | транзитивная, инструментарий | разрешающая |
| json-schema-traverse | 0.4.1 | MIT | транзитивная, инструментарий | разрешающая |
| json-stable-stringify-without-jsonify | 1.0.1 | MIT | транзитивная, инструментарий | разрешающая |
| json5 | 2.2.3 | MIT | транзитивная, инструментарий | разрешающая |
| keep-react | 1.6.1 | MIT | прямая, в дереве сборки | разрешающая |
| keyv | 4.5.4 | MIT | транзитивная, инструментарий | разрешающая |
| levn | 0.4.1 | MIT | транзитивная, инструментарий | разрешающая |
| lightningcss | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-android-arm64 | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-darwin-arm64 | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-darwin-x64 | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-freebsd-x64 | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-linux-arm-gnueabihf | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-linux-arm64-gnu | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-linux-arm64-musl | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-linux-x64-gnu | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-linux-x64-musl | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-win32-arm64-msvc | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| lightningcss-win32-x64-msvc | 1.33.0 | MPL-2.0 | транзитивная, инструментарий | слабое копилево |
| locate-path | 6.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| lodash | 4.18.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| lodash.merge | 4.6.2 | MIT | транзитивная, инструментарий | разрешающая |
| loose-envify | 1.4.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| lru-cache | 5.1.1 | ISC | транзитивная, инструментарий | разрешающая |
| lucide-react | 0.525.0 | ISC | прямая, в дереве сборки | разрешающая |
| magic-string | 1.4.5 | MIT | транзитивная, инструментарий | разрешающая |
| minimatch | 11.0.10 | BlueOak-1.0.0 | транзитивная, инструментарий | разрешающая |
| minimatch | 3.1.5 | ISC | транзитивная, инструментарий | разрешающая |
| motion-dom | 12.43.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| motion-utils | 12.39.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| ms | 2.1.3 | MIT | транзитивная, инструментарий | разрешающая |
| nanoid | 3.3.20 | MIT | транзитивная, инструментарий | разрешающая |
| natural-compare | 1.4.0 | MIT | транзитивная, инструментарий | разрешающая |
| next-themes | 0.4.6 | MIT | прямая, в дереве сборки | разрешающая |
| node-releases | 2.0.66 | MIT | транзитивная, инструментарий | разрешающая |
| object-assign | 4.1.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| optionator | 0.9.4 | MIT | транзитивная, инструментарий | разрешающая |
| p-limit | 3.1.0 | MIT | транзитивная, инструментарий | разрешающая |
| p-locate | 5.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| parent-module | 1.0.1 | MIT | транзитивная, инструментарий | разрешающая |
| path-exists | 4.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| path-key | 3.1.1 | MIT | транзитивная, инструментарий | разрешающая |
| picocolors | 1.1.1 | ISC | транзитивная, инструментарий | разрешающая |
| picomatch | 4.0.7 | MIT | транзитивная, инструментарий | разрешающая |
| postcss | 8.5.34 | MIT | транзитивная, инструментарий | разрешающая |
| prelude-ls | 1.2.1 | MIT | транзитивная, инструментарий | разрешающая |
| prop-types | 15.8.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| punycode | 2.3.1 | MIT | транзитивная, инструментарий | разрешающая |
| react | 18.3.1 | MIT | прямая, инструментарий | разрешающая |
| react | 19.3.1 | MIT | прямая, в дереве сборки | разрешающая |
| react-day-picker | 8.10.2 | MIT | транзитивная, в дереве сборки | разрешающая |
| react-dom | 18.3.1 | MIT | прямая, инструментарий | разрешающая |
| react-dom | 19.3.1 | MIT | прямая, в дереве сборки | разрешающая |
| react-dropzone | 14.4.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| react-is | 16.13.1 | MIT | транзитивная, инструментарий | разрешающая |
| react-is | 18.3.1 | MIT | транзитивная, в дереве сборки | разрешающая |
| react-refresh | 0.17.0 | MIT | транзитивная, инструментарий | разрешающая |
| react-remove-scroll | 2.7.2 | MIT | транзитивная, в дереве сборки | разрешающая |
| react-remove-scroll-bar | 2.3.8 | MIT | транзитивная, в дереве сборки | разрешающая |
| react-smooth | 4.0.4 | MIT | транзитивная, в дереве сборки | разрешающая |
| react-style-singleton | 2.2.3 | MIT | транзитивная, в дереве сборки | разрешающая |
| react-transition-group | 4.4.5 | BSD-3-Clause | транзитивная, в дереве сборки | разрешающая |
| recharts | 2.15.4 | MIT | прямая, в дереве сборки | разрешающая |
| recharts-scale | 0.4.5 | MIT | транзитивная, в дереве сборки | разрешающая |
| resolve-from | 4.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| rollup | 4.69.1 | MIT | транзитивная, инструментарий | разрешающая |
| scheduler | 0.23.2 | MIT | транзитивная, инструментарий | разрешающая |
| scheduler | 0.28.0 | MIT | транзитивная, в дереве сборки | разрешающая |
| semver | 6.3.2 | ISC | транзитивная, инструментарий | разрешающая |
| semver | 7.8.6 | ISC | транзитивная, инструментарий | разрешающая |
| shebang-command | 2.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| shebang-regex | 3.0.0 | MIT | транзитивная, инструментарий | разрешающая |
| sonner | 1.7.4 | MIT | транзитивная, в дереве сборки | разрешающая |
| source-map-js | 1.3.0 | BSD-3-Clause | транзитивная, инструментарий | разрешающая |
| strip-json-comments | 3.1.1 | MIT | транзитивная, инструментарий | разрешающая |
| supports-color | 7.2.0 | MIT | транзитивная, инструментарий | разрешающая |
| tailwind-merge | 2.6.2 | MIT | прямая, инструментарий | разрешающая |
| tailwind-merge | 3.7.2 | MIT | прямая, в дереве сборки | разрешающая |
| tailwindcss | 4.3.5 | MIT | прямая (devDependencies), в дереве сборки | разрешающая |
| tailwindcss-animate | 1.0.7 | MIT | транзитивная, в дереве сборки | разрешающая |
| tapable | 2.3.4 | MIT | транзитивная, инструментарий | разрешающая |
| tiny-invariant | 1.3.3 | MIT | транзитивная, в дереве сборки | разрешающая |
| tinyglobby | 0.2.17 | MIT | транзитивная, инструментарий | разрешающая |
| ts-api-utils | 2.5.0 | MIT | транзитивная, инструментарий | разрешающая |
| tslib | 2.9.1 | 0BSD | транзитивная, инструментарий | разрешающая |
| tslib | 2.9.1 | 0BSD | транзитивная, в дереве сборки | разрешающая |
| tw-animate-css | 1.4.0 | MIT | прямая (devDependencies), инструментарий | разрешающая |
| type-check | 0.4.0 | MIT | транзитивная, инструментарий | разрешающая |
| typescript | 5.9.3 | Apache-2.0 | прямая (devDependencies), инструментарий | разрешающая |
| typescript-eslint | 8.74.0 | MIT | прямая (devDependencies), инструментарий | разрешающая |
| undici-types | 6.21.0 | MIT | транзитивная, инструментарий | разрешающая |
| undici-types | 8.14.0 | MIT | транзитивная, инструментарий | разрешающая |
| undici-types | 8.9.0 | MIT | транзитивная, инструментарий | разрешающая |
| update-browserslist-db | 1.4.0 | MIT | транзитивная, инструментарий | разрешающая |
| uri-js | 4.4.1 | BSD-2-Clause | транзитивная, инструментарий | разрешающая |
| use-callback-ref | 1.3.3 | MIT | транзитивная, в дереве сборки | разрешающая |
| use-sidecar | 1.1.3 | MIT | транзитивная, в дереве сборки | разрешающая |
| victory-vendor | 36.9.2 | MIT AND ISC | транзитивная, в дереве сборки | разрешающая |
| vite | 7.3.8 | MIT | транзитивная, инструментарий | разрешающая |
| which | 2.0.2 | ISC | транзитивная, инструментарий | разрешающая |
| word-wrap | 1.2.5 | MIT | транзитивная, инструментарий | разрешающая |
| yallist | 3.1.1 | ISC | транзитивная, инструментарий | разрешающая |
| yocto-queue | 0.1.0 | MIT | транзитивная, инструментарий | разрешающая |
| zustand | 5.1.0 | MIT | прямая, в дереве сборки | разрешающая |

## 4. Сторонние файлы в репозитории

| Файлы | Происхождение | Лицензия | Уведомление |
|---|---|---|---|
| `web/src/fonts/geist-latin-wght-normal.woff2`, `web/src/fonts/geist-mono-latin-wght-normal.woff2` | Geist и Geist Mono (Vercel), взяты из пакетов `@fontsource-variable/geist` и `@fontsource-variable/geist-mono` | OFL-1.1 | тексты — `web/src/fonts/LICENSE-Geist.txt`, `web/src/fonts/LICENSE-Geist-Mono.txt` |

Шрифты Geist и Geist Mono входят в собранный интерфейс. OFL требует передавать текст лицензии вместе с файлами
шрифтов; тексты лежат рядом с файлами, а в выпуски должны попасть экраном «О программе» или файлом уведомлений
(задача R10, `docs/14-release.md`).

## 5. Образы и инструменты сборки

| Компонент | Где используется | Лицензия |
|---|---|---|
| Rust (toolchain; `rust:1-slim-bookworm` в `deploy/Dockerfile`) | сборка сервера | MIT, Apache-2.0 |
| Bun (`oven/bun:1`; на машине разработчика) | сборка интерфейса, сценарии | MIT |
| Debian bookworm (`debian:bookworm-slim`, основа runtime-образа) | runtime-образ | пакеты Debian: преимущественно разрешающие, отдельные — слабое копилево |
| Caddy (`caddy:2`, профиль `https`) | обратный прокси | Apache-2.0 |
| Node.js, WebView2, Android SDK/NDK | инструменты и платформы запуска | свои лицензии; в сборки не включаются |

## 6. Скиллы, агенты и MCP проекта

Происхождение и лицензии — `.zcode/THIRD-PARTY.md`. В сборки не попадают.

## 7. Что появится на следующих этапах

- Локальный OCR и LLM (R7, R8): библиотеки и **веса моделей** с отдельными лицензиями. У весов OCRia-nano-1 лицензия
  ограничивает использование в конкурирующих продуктах парсинга документов (`docs/09-local-ai.md`); для FinFlow это
  не препятствие, но лицензия попадает сюда при выборе движка (R0-4, R0-5).
- Android (R9): библиотеки Android и плагины Tauri.

## 8. Требует внимания

### Разрешающие лицензии, по которым нужно передать текст лицензии или указать источник

- `web/src/fonts/geist-latin-wght-normal.woff2`, `web/src/fonts/geist-mono-latin-wght-normal.woff2`: разрешающая, нужно указать лицензию (OFL-1.1)
- caniuse-lite 1.0.30001829: разрешающая, нужно указать лицензию (CC-BY-4.0)
- webpki-roots 1.0.12: разрешающая, нужно указать лицензию (CDLA-Permissive-2.0)

### Слабое копилево

- lightningcss 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-android-arm64 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-darwin-arm64 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-darwin-x64 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-freebsd-x64 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-linux-arm-gnueabihf 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-linux-arm64-gnu 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-linux-arm64-musl 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-linux-x64-gnu 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-linux-x64-musl 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-win32-arm64-msvc 1.33.0: слабое копилево (MPL-2.0)
- lightningcss-win32-x64-msvc 1.33.0: слабое копилево (MPL-2.0)

Колонка «Откуда» в разделах 2 и 3 показывает, что входит в сборки, а что только в инструментарий: на
инструментарий сборки обязательства перед пользователями не распространяются.

### Копилево

- нет

### Проверить вручную

- нет

## 9. Открытые вопросы

- Лицензия самого FinFlow не выбрана: файла `LICENSE` в репозитории нет. До решения владельца код нельзя считать
  доступным для распространения под какой-либо лицензией.
- Уведомление о сторонних компонентах в выпусках (тексты лицензий шрифтов) — включить в чек-лист R10.
