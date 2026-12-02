//! Расписание плановых копий и выбор устаревших копий — чистые функции без базы и сети.
//! Перенос `legacy/.../schedule.ts` и `cleanup.ts`: расписание — ежедневно в `HH:mm` в поясе IANA;
//! планировщик проверяет время раз в минуту и срабатывает не более одного раза на дату и время.

use chrono::{TimeZone as _, Timelike as _};
use chrono_tz::Tz;

use super::{BackupSettings, FtpState, FtpStatus, ManifestEntry};

/// Минимальная пауза между повторными попытками отправки, мс.
pub const FTP_RETRY_PAUSE_MS: i64 = 10 * 60 * 1000;

/// Решение по плановой копии на текущий такт.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScheduleDecision {
    /// Создать копию сейчас.
    pub fire: bool,
    /// Ключ прогона, который надо записать в manifest независимо от срабатывания.
    pub run_key: String,
}

/// Корректное имя часового пояса IANA.
pub fn valid_time_zone(zone: &str) -> Option<Tz> {
    zone.parse().ok()
}

/// Пояс расписания; неверное имя — Москва (в базу такое имя не попадает: оно проверяется при сохранении).
pub fn time_zone(settings: &BackupSettings) -> Tz {
    valid_time_zone(&settings.time_zone).unwrap_or(chrono_tz::Europe::Moscow)
}

/// «ЧЧ:мм», проверенные и приведённые к числам; `None` для некорректной строки.
pub fn parse_schedule_time(value: &str) -> Option<(u32, u32)> {
    let bytes = value.as_bytes();
    if bytes.len() != 5 || bytes[2] != b':' {
        return None;
    }
    let two_digits = |from: usize| {
        (bytes[from].is_ascii_digit() && bytes[from + 1].is_ascii_digit())
            .then(|| u32::from(bytes[from] - b'0') * 10 + u32::from(bytes[from + 1] - b'0'))
    };
    let (hour, minute) = (two_digits(0)?, two_digits(3)?);
    (hour <= 23 && minute <= 59).then_some((hour, minute))
}

/// Мгновение по стеночным часам пояса; `None` для времени вне диапазона.
fn zoned(zone: &Tz, now_ms: i64) -> Option<chrono::DateTime<Tz>> {
    zone.timestamp_millis_opt(now_ms).single()
}

fn hhmm(hour: u32, minute: u32) -> String {
    format!("{hour:02}:{minute:02}")
}

/// «HH:mm» по стеночным часам пояса.
pub fn local_time(zone: &Tz, now_ms: i64) -> Option<String> {
    zoned(zone, now_ms).map(|at| hhmm(at.hour(), at.minute()))
}

/// Ключ прогона: «YYYY-MM-DD HH:mm» по стеночным часам пояса.
pub fn run_key(zone: &Tz, now_ms: i64) -> String {
    zoned(zone, now_ms)
        .map(|at| at.format("%Y-%m-%d %H:%M").to_string())
        .unwrap_or_default()
}

fn parse_run_key(key: &str) -> Option<(&str, &str)> {
    let bytes = key.as_bytes();
    if bytes.len() != 16
        || (bytes[4], bytes[7], bytes[10], bytes[13]) != (b'-', b'-', b' ', b':')
        || !bytes
            .iter()
            .all(|b| b.is_ascii_digit() || matches!(b, b'-' | b' ' | b':'))
    {
        return None;
    }
    Some((&key[..10], &key[11..]))
}

/// Пора ли запускать плановую копию сейчас.
///
/// Правила:
/// - расписание включено и текущее стеночное время пояса достигло времени расписания;
/// - этот момент (дата и время) ещё не отрабатывал: не более одного раза на дату и время;
/// - самый первый запуск сервера (manifest пуст) плановую копию «задним числом» не создаёт —
///   только запоминает момент, чтобы на следующий день сработать как обычно.
pub fn schedule_decision(
    now_ms: i64,
    settings: &BackupSettings,
    last_run_key: Option<&str>,
) -> ScheduleDecision {
    let zone = time_zone(settings);
    let mut decision = ScheduleDecision {
        fire: false,
        run_key: run_key(&zone, now_ms),
    };
    if parse_schedule_time(&settings.schedule_time).is_none() || !settings.schedule_enabled {
        return decision;
    }
    let Some(now) = zoned(&zone, now_ms) else {
        return decision;
    };
    if hhmm(now.hour(), now.minute()) < settings.schedule_time {
        return decision;
    }
    // Первый запуск: не догоняем прошлые дни, только фиксируем текущий момент
    let Some(last) = last_run_key.and_then(parse_run_key) else {
        return decision;
    };
    let today = now.format("%Y-%m-%d").to_string();
    let (last_date, last_time) = last;
    if last_date == today && last_time >= settings.schedule_time.as_str() {
        return decision;
    }
    decision.fire = last_date < today.as_str()
        || (last_date == today.as_str() && last_time < settings.schedule_time.as_str());
    decision
}

/// Мгновение (UTC, мс) для стеночного времени «HH:mm» в поясе; на границе перевода часов
/// смещение уточняется вторым проходом (как `wallTimeToInstant` прежней реализации).
fn wall_time_to_instant_ms(zone: &Tz, date: chrono::NaiveDate, hour: u32, minute: u32) -> i64 {
    let Some(wall) = date.and_hms_opt(hour, minute, 0) else {
        return 0;
    };
    let guess = chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(wall, chrono::Utc)
        .timestamp_millis();
    // Смещение пояса в миллисекундах для стеночного времени
    let offset = |utc_guess: i64| -> i64 {
        let Some(as_utc) = zoned(zone, utc_guess) else {
            return 0;
        };
        let same_wall = as_utc
            .date_naive()
            .and_hms_opt(as_utc.hour(), as_utc.minute(), 0)
            .map(|naive| {
                chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(naive, chrono::Utc)
                    .timestamp_millis()
            })
            .unwrap_or(utc_guess);
        same_wall - utc_guess
    };
    let instant = guess - offset(guess);
    guess - offset(instant)
}

fn instant_to_iso(ms: i64) -> String {
    chrono::DateTime::from_timestamp_millis(ms)
        .map(|at| at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
        .unwrap_or_default()
}

/// Следующее плановое время как ISO-строка; `None`, когда расписание выключено или сломано.
pub fn next_run_at(now_ms: i64, settings: &BackupSettings) -> Option<String> {
    let (hour, minute) = parse_schedule_time(&settings.schedule_time)?;
    if !settings.schedule_enabled {
        return None;
    }
    let zone = time_zone(settings);
    let now = zoned(&zone, now_ms)?;
    let today = now.date_naive();
    let date = match hhmm(now.hour(), now.minute()) < settings.schedule_time {
        true => today,
        false => today.succ_opt()?,
    };
    Some(instant_to_iso(wall_time_to_instant_ms(
        &zone, date, hour, minute,
    )))
}

/// Имя файла копии по моменту создания: `finflow-<ГГГГММДД-ЧЧММСС>.json` (время UTC).
pub fn backup_file_name(at: &chrono::DateTime<chrono::Utc>) -> String {
    format!("finflow-{}.json", at.format("%Y%m%d-%H%M%S"))
}

fn parse_iso_ms(text: &str) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(text)
        .ok()
        .map(|at| at.timestamp_millis())
}

/// Выбрать копии старше `keep_days` дней; при `keep_days = 0` ничего не выбирается.
/// Дата создания берётся из manifest (дата, записанная при создании, а не время изменения файла).
pub fn select_expired(entries: &[ManifestEntry], now_ms: i64, keep_days: i64) -> Vec<String> {
    if keep_days <= 0 {
        return Vec::new();
    }
    let cutoff = now_ms - keep_days * 86_400_000;
    entries
        .iter()
        .filter(|entry| {
            ManifestEntry::matches_file(&entry.file_name)
                && parse_iso_ms(&entry.created_at).is_some_and(|created| created < cutoff)
        })
        .map(|entry| entry.id.clone())
        .collect()
}

/// Пора ли повторять отправку: статус `pending`/`failed` и пауза после прошлой попытки вышла.
pub fn should_retry_upload(ftp: &FtpState, now_ms: i64) -> bool {
    if !matches!(ftp.status, FtpStatus::Pending | FtpStatus::Failed) {
        return false;
    }
    match ftp.last_attempt_at.as_deref().and_then(parse_iso_ms) {
        Some(last) => now_ms - last >= FTP_RETRY_PAUSE_MS,
        None => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scheduled(zone: &str, time: &str, enabled: bool) -> BackupSettings {
        BackupSettings {
            schedule_enabled: enabled,
            schedule_time: time.into(),
            time_zone: zone.into(),
            ..BackupSettings::default()
        }
    }

    fn ms(text: &str) -> i64 {
        chrono::DateTime::parse_from_rfc3339(text)
            .unwrap()
            .timestamp_millis()
    }

    #[test]
    fn schedule_time_is_two_digit_hours_and_minutes() {
        assert_eq!(parse_schedule_time("09:30"), Some((9, 30)));
        assert_eq!(parse_schedule_time("00:00"), Some((0, 0)));
        assert_eq!(parse_schedule_time("23:59"), Some((23, 59)));
        for wrong in [
            "9:30", "09:3", "24:00", "09:60", "+1:00", "09-30", " 9:30", "09:30 ",
        ] {
            assert_eq!(parse_schedule_time(wrong), None, "{wrong}");
        }
    }

    #[test]
    fn decision_fires_once_per_date_and_time() {
        let settings = scheduled("UTC", "09:30", true);
        let at = |text: &str| schedule_decision(ms(text), &settings, None).run_key;
        assert_eq!(at("2026-11-06T09:30:00Z"), "2026-11-06 09:30");
        assert_eq!(at("2026-11-06T09:00:05Z"), "2026-11-06 09:00");

        // Первый запуск сервера: момент фиксируется, копия «задним числом» не создаётся
        assert!(!schedule_decision(ms("2026-11-06T09:30:00Z"), &settings, None).fire);
        // Вчера был прогон, сегодня время пришло — срабатывает (в том числе с опозданием)
        assert!(
            schedule_decision(
                ms("2026-11-06T09:30:00Z"),
                &settings,
                Some("2026-11-05 09:30")
            )
            .fire
        );
        assert!(
            schedule_decision(
                ms("2026-11-06T18:00:00Z"),
                &settings,
                Some("2026-11-05 23:50")
            )
            .fire
        );
        // Ещё не время
        assert!(
            !schedule_decision(
                ms("2026-11-06T09:29:59Z"),
                &settings,
                Some("2026-11-05 09:30")
            )
            .fire
        );
        // Сегодня уже было
        assert!(
            !schedule_decision(
                ms("2026-11-06T10:00:00Z"),
                &settings,
                Some("2026-11-06 09:30")
            )
            .fire
        );
        assert!(
            !schedule_decision(
                ms("2026-11-06T10:00:00Z"),
                &settings,
                Some("2026-11-06 09:35")
            )
            .fire
        );
        // Сегодня после времени расписания отмечен прогон, сделанный раньше — срабатывает
        assert!(
            schedule_decision(
                ms("2026-11-06T09:31:00Z"),
                &settings,
                Some("2026-11-06 09:00")
            )
            .fire
        );
        // Испорченный ключ не мешает: считается, что сегодня ещё не было
        assert!(!schedule_decision(ms("2026-11-06T09:30:00Z"), &settings, Some("garbage")).fire);
        // Расписание выключено или время сломано
        assert!(
            !schedule_decision(
                ms("2026-11-06T09:30:00Z"),
                &scheduled("UTC", "09:30", false),
                Some("x")
            )
            .fire
        );
        assert!(
            !schedule_decision(
                ms("2026-11-06T09:30:00Z"),
                &scheduled("UTC", "9:30", true),
                Some("x")
            )
            .fire
        );
    }

    #[test]
    fn schedule_uses_the_configured_time_zone() {
        // 09:30 по Токио — это 06:30 по Москве в тот же день
        let tokyo = scheduled("Asia/Tokyo", "09:30", true);
        let now = ms("2026-11-06T00:30:00Z");
        assert_eq!(run_key(&time_zone(&tokyo), now), "2026-11-06 09:30");
        assert_eq!(
            local_time(&chrono_tz::Europe::Moscow, now).as_deref(),
            Some("03:30")
        );
        assert!(schedule_decision(now, &tokyo, Some("2026-11-05 09:30")).fire);
        let moscow = scheduled("Europe/Moscow", "09:30", true);
        assert!(!schedule_decision(now, &moscow, Some("2026-11-05 09:30")).fire);
        assert!(
            !schedule_decision(
                ms("2026-11-06T06:29:59Z"),
                &moscow,
                Some("2026-11-05 09:30")
            )
            .fire
        );
        // Ровно в 09:30 по Москве — уже пора
        assert!(
            schedule_decision(
                ms("2026-11-06T06:30:00Z"),
                &moscow,
                Some("2026-11-05 09:30")
            )
            .fire
        );
    }

    #[test]
    fn next_run_is_today_or_tomorrow_in_the_zone() {
        let settings = scheduled("UTC", "09:30", true);
        assert_eq!(
            next_run_at(ms("2026-11-06T09:00:00Z"), &settings).as_deref(),
            Some("2026-11-06T09:30:00.000Z")
        );
        assert_eq!(
            next_run_at(ms("2026-11-06T09:30:00Z"), &settings).as_deref(),
            Some("2026-11-07T09:30:00.000Z")
        );
        // Полночь по Москве: 21:00 UTC накануне
        let moscow = scheduled("Europe/Moscow", "00:00", true);
        assert_eq!(
            next_run_at(ms("2026-12-01T10:00:00Z"), &moscow).as_deref(),
            Some("2026-12-01T21:00:00.000Z")
        );
        assert_eq!(
            next_run_at(
                ms("2026-11-06T09:00:00Z"),
                &scheduled("UTC", "09:30", false)
            ),
            None
        );
        assert_eq!(
            next_run_at(
                ms("2026-11-06T09:00:00Z"),
                &scheduled("UTC", "broken", true)
            ),
            None
        );
        // На границе перевода часов время остаётся корректной датой в поясе
        let berlin = scheduled("Europe/Berlin", "02:30", true);
        let next = next_run_at(ms("2026-03-28T12:00:00Z"), &berlin).unwrap();
        let at = chrono::DateTime::parse_from_rfc3339(&next).unwrap();
        assert_eq!(
            at.with_timezone(&chrono_tz::Europe::Berlin)
                .date_naive()
                .to_string(),
            "2026-03-29"
        );
    }

    #[test]
    fn file_name_uses_utc() {
        let at = chrono::DateTime::parse_from_rfc3339("2026-12-01T23:59:59.999Z")
            .unwrap()
            .with_timezone(&chrono::Utc);
        assert_eq!(backup_file_name(&at), "finflow-20261201-235959.json");
    }

    fn entry(id: &str, created: &str) -> ManifestEntry {
        ManifestEntry {
            id: id.into(),
            file_name: format!("finflow-{id}.json"),
            created_at: created.into(),
            size_bytes: 0,
            kind: super::super::BackupKind::Manual,
            ftp: FtpState::default(),
        }
    }

    #[test]
    fn expired_copies_are_selected_by_manifest_date() {
        let now = ms("2026-12-08T12:00:00Z");
        let entries = vec![
            entry("20261201-000000", "2026-12-01T00:00:00.000Z"),
            entry("20261201-115959", "2026-12-01T11:59:59.999Z"),
            entry("20261201-120000", "2026-12-01T12:00:00.000Z"),
            entry("20261201-120001", "2026-12-01T12:00:00.001Z"),
            entry("20261207-235959", "2026-12-07T23:59:59.000Z"),
            entry("broken-date", "not a date"),
        ];
        assert_eq!(
            select_expired(&entries, now, 7),
            vec!["20261201-000000".to_owned(), "20261201-115959".to_owned()]
        );
        assert!(select_expired(&entries, now, 0).is_empty());
        assert!(select_expired(&entries, now, 30).is_empty());
        // Файлы с другим именем очистка не трогает
        let mut other = entry("old", "2020-01-01T00:00:00.000Z");
        other.file_name = "custom-2020.json".into();
        assert!(select_expired(&[other], now, 1).is_empty());
    }

    #[test]
    fn uploads_are_retried_after_a_pause() {
        let now = ms("2026-12-08T12:00:00Z");
        let mut ftp = FtpState {
            status: FtpStatus::Failed,
            last_attempt_at: Some("2026-12-08T11:55:00.000Z".into()),
            ..FtpState::default()
        };
        assert!(!should_retry_upload(&ftp, now));
        ftp.last_attempt_at = Some("2026-12-08T11:49:59.999Z".into());
        assert!(should_retry_upload(&ftp, now));
        // Попытки ещё не было — повторять сразу; неверная дата считается отсутствующей
        ftp.last_attempt_at = None;
        assert!(should_retry_upload(&ftp, now));
        ftp.last_attempt_at = Some("garbage".into());
        assert!(should_retry_upload(&ftp, now));
        // Успешные и выключенные повторно не отправляются
        ftp.status = FtpStatus::Uploaded;
        assert!(!should_retry_upload(&ftp, now));
        ftp.status = FtpStatus::Pending;
        assert!(should_retry_upload(&ftp, now));
    }
}
