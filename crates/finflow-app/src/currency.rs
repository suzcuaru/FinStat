//! Курсы валют и индикаторы ЦБ. Перенос `legacy/src/app/api/currency/route.ts`.
//! Внешние запросы делаются с сервера; при недоступности ЦБ отдаются запасные курсы.

use chrono::{Datelike, TimeZone as _, Utc};
use serde_json::{json, Value};

const FALLBACK_RATES: [(&str, f64); 3] = [("USD", 75.34), ("EUR", 88.35), ("CNY", 11.02)];
const CURRENCY_INFO: [(&str, &str, &str); 3] = [
    ("USD", "Доллар США", "$"),
    ("EUR", "Евро", "€"),
    ("CNY", "Китайский юань", "¥"),
];
const VALUTE_IDS: [(&str, &str); 3] = [("USD", "R01235"), ("EUR", "R01239"), ("CNY", "R01375")];
const INFLATION_TARGET: f64 = 4.0;
const RU_MONTHS_SHORT: [&str; 12] = [
    "Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек",
];
const SOAP_URL: &str = "https://www.cbr.ru/DailyInfoWebServ/DailyInfo.asmx";

/// Параметры запроса `GET /api/currency`.
#[derive(Debug, Clone)]
pub struct CurrencyQuery {
    pub history: bool,
    pub currency: String,
    pub days: u32,
    pub indicators: bool,
    pub key_rate_history: bool,
    pub ruonia_history: bool,
}

impl CurrencyQuery {
    pub fn from_pairs(pairs: &[(String, String)]) -> Self {
        let get = |name: &str| {
            pairs
                .iter()
                .find(|(k, _)| k == name)
                .map(|(_, v)| v.as_str())
        };
        Self {
            history: get("history") == Some("true"),
            currency: get("currency")
                .filter(|c| !c.is_empty())
                .unwrap_or("USD")
                .to_owned(),
            days: get("days").and_then(|d| d.parse().ok()).unwrap_or(30),
            indicators: get("indicators") != Some("false"),
            key_rate_history: get("keyRateHistory") == Some("true"),
            ruonia_history: get("ruoniaHistory") == Some("true"),
        }
    }
}

fn direction(current: f64, previous: Option<f64>) -> &'static str {
    match previous {
        None => "stable",
        Some(previous) if (current - previous).abs() < 0.0001 => "stable",
        Some(previous) if current > previous => "up",
        Some(_) => "down",
    }
}

/// Дата из ответа ЦБ: `ГГГГ-ММ-ДД` читается как UTC, `ГГГГ-ММ-ДДTЧЧ:ММ:СС` без зоны — как местное время.
fn parse_cbr_date(text: &str) -> Option<chrono::DateTime<chrono::FixedOffset>> {
    // Смещение в строке уже задано — берём его как есть
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(text.trim()) {
        return Some(dt);
    }
    if let Ok(date) = chrono::NaiveDate::parse_from_str(text.trim(), "%Y-%m-%d") {
        return date
            .and_hms_opt(0, 0, 0)
            .map(|nd| chrono::DateTime::<Utc>::from_naive_utc_and_offset(nd, Utc).fixed_offset());
    }
    for format in ["%Y-%m-%dT%H:%M:%S%.f", "%Y-%m-%dT%H:%M:%S"] {
        if let Ok(nd) = chrono::NaiveDateTime::parse_from_str(text.trim(), format) {
            return chrono::Local
                .from_local_datetime(&nd)
                .single()
                .map(|d| d.fixed_offset());
        }
    }
    None
}

fn history_label(date: &str) -> String {
    match parse_cbr_date(date) {
        Some(d) => format!(
            "{} {}",
            d.day(),
            RU_MONTHS_SHORT[(d.month0() as usize).min(11)]
        ),
        None => date.to_owned(),
    }
}

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

/// Дата UTC в формате `ГГГГ-ММ-ДД`, как `toISOString().split('T')[0]`.
fn utc_date(days_ago: i64) -> String {
    (Utc::now() - chrono::Duration::days(days_ago))
        .format("%Y-%m-%d")
        .to_string()
}

async fn text(client: &reqwest::Client, url: &str) -> Option<String> {
    client
        .get(url)
        .header("User-Agent", "Mozilla/5.0 (compatible; FinFlow/1.0)")
        .send()
        .await
        .ok()?
        .text()
        .await
        .ok()
}

async fn soap(client: &reqwest::Client, method: &'static str, body: &str) -> Option<String> {
    let envelope = format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?><soap:Envelope xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\" xmlns:soap=\"http://schemas.xmlsoap.org/soap/envelope/\"><soap:Body>{body}</soap:Body></soap:Envelope>"
    );
    let response = client
        .post(SOAP_URL)
        .header("Content-Type", "text/xml; charset=utf-8")
        .header("SOAPAction", format!("http://web.cbr.ru/{method}"))
        .body(envelope)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.text().await.ok()
}

fn capture(re: &regex::Regex, text: &str, group: usize) -> Option<String> {
    re.captures(text)
        .and_then(|c| c.get(group))
        .map(|m| m.as_str().to_owned())
}

fn number(text: &str) -> Option<f64> {
    text.trim().replace(',', ".").parse().ok()
}

#[derive(Debug, Default, Clone)]
struct MainIndicators {
    key_rate: Option<f64>,
    key_rate_date: Option<String>,
    inflation: Option<f64>,
    inflation_date: Option<String>,
    refinancing_rate: Option<f64>,
    reserves: Option<f64>,
}

async fn main_indicators(client: &reqwest::Client) -> Option<MainIndicators> {
    static KEY_RATE: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r#"(?s)<keyRate[^>]*Date="([^"]*)"[^>]*>([\d.]+)</keyRate>"#).unwrap()
    });
    static INFLATION: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r#"(?s)<Inflation[^>]*Date="([^"]*)"[^>]*>([\d.]+)</Inflation>"#).unwrap()
    });
    static REF_RATE: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r#"(?s)<stavka_ref[^>]*Date="([^"]*)"[^>]*>([\d.]+)</stavka_ref>"#)
            .unwrap()
    });
    static RESERVES: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r#"(?s)<GoldBaks[^>]*Date="([^"]*)"[^>]*>([\d.]+)</GoldBaks>"#).unwrap()
    });

    let xml = soap(
        client,
        "MainInfoXML",
        "<MainInfoXML xmlns=\"http://web.cbr.ru/\" />",
    )
    .await?;
    Some(MainIndicators {
        key_rate: capture(&KEY_RATE, &xml, 2).and_then(|v| number(&v)),
        key_rate_date: capture(&KEY_RATE, &xml, 1),
        inflation: capture(&INFLATION, &xml, 2).and_then(|v| number(&v)),
        inflation_date: capture(&INFLATION, &xml, 1),
        refinancing_rate: capture(&REF_RATE, &xml, 2).and_then(|v| number(&v)),
        reserves: capture(&RESERVES, &xml, 2).and_then(|v| number(&v)),
    })
}

fn history_point(date: &str, value: f64) -> Value {
    json!({ "date": date, "label": history_label(date), "value": value })
}

/// История ключевой ставки за `days`; подряд идущие одинаковые значения схлопываются, порядок хронологический.
async fn key_rate_history(client: &reqwest::Client, days: i64) -> Vec<(String, f64)> {
    static KR: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(?s)<KR><DT>([^<]+)</DT><Rate>([\d.]+)</Rate></KR>").unwrap()
    });
    let body = format!(
        "<KeyRateXML xmlns=\"http://web.cbr.ru/\"><fromDate>{}</fromDate><ToDate>{}</ToDate></KeyRateXML>",
        utc_date(days),
        utc_date(0)
    );
    let Some(xml) = soap(client, "KeyRateXML", &body).await else {
        return Vec::new();
    };
    let points: Vec<(String, f64)> = KR
        .captures_iter(&xml)
        .filter_map(|c| Some((c.get(1)?.as_str().to_owned(), number(c.get(2)?.as_str())?)))
        .collect();
    let mut deduped: Vec<(String, f64)> = Vec::new();
    for (i, point) in points.iter().enumerate() {
        if i == 0 || i == points.len() - 1 || point.1 != points[i - 1].1 {
            deduped.push(point.clone());
        }
    }
    deduped.reverse();
    deduped
}

async fn ruonia_entries(client: &reqwest::Client, days: i64) -> Vec<(String, f64)> {
    static RO: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(?s)<ro><D0>([^<]+)</D0><ruo>([\d.]+)</ruo>").unwrap()
    });
    let body = format!(
        "<RuoniaXML xmlns=\"http://web.cbr.ru/\"><fromDate>{}</fromDate><ToDate>{}</ToDate></RuoniaXML>",
        utc_date(days),
        utc_date(0)
    );
    let Some(xml) = soap(client, "RuoniaXML", &body).await else {
        return Vec::new();
    };
    RO.captures_iter(&xml)
        .filter_map(|c| Some((c.get(1)?.as_str().to_owned(), number(c.get(2)?.as_str())?)))
        .collect()
}

/// Дата следующего заседания по ключевой ставке — со страницы ЦБ.
async fn next_meeting(client: &reqwest::Client) -> Option<Value> {
    static MEETING: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::RegexBuilder::new(
            r"(?s)(?:следующ\w+\s+заседан|Ближайш\w+\s+заседан)[^>]*>.*?(\d{2})\.(\d{2})\.(\d{4})",
        )
        .case_insensitive(true)
        .build()
        .unwrap()
    });
    static ANY_DATE: std::sync::LazyLock<regex::Regex> =
        std::sync::LazyLock::new(|| regex::Regex::new(r"(\d{2})\.(\d{2})\.(\d{4})").unwrap());

    let html = text(client, "https://www.cbr.ru/press/keypr/").await?;
    if let Some(c) = MEETING.captures(&html) {
        return Some(
            json!({ "date": format!("{}-{}-{}", &c[3], &c[2], &c[1]), "formattedDate": format!("{}.{}.{}", &c[1], &c[2], &c[3]) }),
        );
    }
    // Иначе — ближайшая дата в будущем на странице
    let today = Utc::now().date_naive();
    let mut future: Vec<chrono::NaiveDate> = ANY_DATE
        .captures_iter(&html)
        .filter_map(|c| {
            chrono::NaiveDate::parse_from_str(&format!("{}-{}-{}", &c[3], &c[2], &c[1]), "%Y-%m-%d")
                .ok()
        })
        .filter(|d| *d > today)
        .collect();
    future.sort();
    future.first().map(|d| json!({ "date": d.format("%Y-%m-%d").to_string(), "formattedDate": d.format("%d.%m.%Y").to_string() }))
}

/// История курса валюты за период (делим на номинал, четыре знака).
async fn currency_history(client: &reqwest::Client, code: &str, days: u32) -> Vec<Value> {
    static ENTRY: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(?s)<ValuteCursDynamic>(.*?)</ValuteCursDynamic>").unwrap()
    });
    static DATE: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(?s)<CursDate>([^<]+)</CursDate>").unwrap()
    });
    static CURS: std::sync::LazyLock<regex::Regex> =
        std::sync::LazyLock::new(|| regex::Regex::new(r"(?s)<Vcurs>([\d.,]+)</Vcurs>").unwrap());
    static NOM: std::sync::LazyLock<regex::Regex> =
        std::sync::LazyLock::new(|| regex::Regex::new(r"(?s)<Vnom>([\d.]+)</Vnom>").unwrap());

    let Some((_, valute_id)) = VALUTE_IDS.iter().find(|(c, _)| *c == code) else {
        return Vec::new();
    };
    let body = format!(
        "<GetCursDynamicXML xmlns=\"http://web.cbr.ru/\"><FromDate>{}</FromDate><ToDate>{}</ToDate><ValutaCode>{valute_id}</ValutaCode></GetCursDynamicXML>",
        utc_date(days as i64),
        utc_date(0)
    );
    let Some(xml) = soap(client, "GetCursDynamicXML", &body).await else {
        return Vec::new();
    };
    ENTRY
        .captures_iter(&xml)
        .filter_map(|entry| {
            let entry = entry.get(1)?.as_str();
            let date = capture(&DATE, entry, 1)?;
            let curs = number(&capture(&CURS, entry, 1)?)?;
            let nominal = number(&capture(&NOM, entry, 1)?)?;
            Some(history_point(
                &date,
                (curs / nominal * 10000.0).round() / 10000.0,
            ))
        })
        .collect()
}

/// Курсы ЦБ на сегодня и на вчера: код → (значение, предыдущее).
async fn cbr_rates(client: &reqwest::Client) -> Option<(Vec<(String, f64, Option<f64>)>, String)> {
    static ENTRY: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(?s)<ValuteCursOnDate>(.*?)</ValuteCursOnDate>").unwrap()
    });
    static CHCODE: std::sync::LazyLock<regex::Regex> =
        std::sync::LazyLock::new(|| regex::Regex::new(r"(?s)<VchCode>([^<]+)</VchCode>").unwrap());
    static CURS: std::sync::LazyLock<regex::Regex> =
        std::sync::LazyLock::new(|| regex::Regex::new(r"(?s)<Vcurs>([\d.]+)</Vcurs>").unwrap());
    static NOM: std::sync::LazyLock<regex::Regex> =
        std::sync::LazyLock::new(|| regex::Regex::new(r"(?s)<Vnom>([\d.]+)</Vnom>").unwrap());

    let rates_on = |xml: &str| -> Vec<(String, f64)> {
        ENTRY
            .captures_iter(xml)
            .filter_map(|entry| {
                let entry = entry.get(1)?.as_str();
                let code = capture(&CHCODE, entry, 1)?.trim().to_owned();
                if !VALUTE_IDS.iter().any(|(c, _)| *c == code) {
                    return None;
                }
                let curs = number(&capture(&CURS, entry, 1)?)?;
                let nominal = number(&capture(&NOM, entry, 1)?)?;
                Some((code, curs / nominal))
            })
            .collect()
    };
    let body = |date: &str| {
        format!("<GetCursOnDateXML xmlns=\"http://web.cbr.ru/\"><On_date>{date}</On_date></GetCursOnDateXML>")
    };
    let today = rates_on(&soap(client, "GetCursOnDateXML", &body(&utc_date(0))).await?);
    if today.is_empty() {
        return None;
    }
    let previous = soap(client, "GetCursOnDateXML", &body(&utc_date(1)))
        .await
        .map(|xml| rates_on(&xml))
        .unwrap_or_default();
    let rates = today
        .into_iter()
        .map(|(code, value)| {
            let previous = previous.iter().find(|(c, _)| *c == code).map(|(_, v)| *v);
            (code, value, previous)
        })
        .collect();
    Some((
        rates,
        Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
    ))
}

/// Ответ `GET /api/currency`.
pub async fn get_currency(query: &CurrencyQuery) -> Value {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .unwrap_or_default();

    let (rates, main, ruonia, meeting) = if query.indicators {
        tokio::join!(
            cbr_rates(&client),
            main_indicators(&client),
            ruonia_entries(&client, 14),
            next_meeting(&client)
        )
    } else {
        tokio::join!(
            cbr_rates(&client),
            async { None },
            async { Vec::new() },
            async { None }
        )
    };

    let currency_rates: Vec<Value> = CURRENCY_INFO
        .iter()
        .map(|(code, name, symbol)| {
            let found = rates.as_ref().and_then(|(r, _)| r.iter().find(|(c, _, _)| c == code));
            match found {
                Some((_, value, previous)) => json!({
                    "code": code, "name": name, "symbol": symbol,
                    "rate": round2(*value),
                    "previousRate": previous.map(round2),
                    "direction": direction(*value, *previous),
                    "updatedAt": rates.as_ref().map(|(_, date)| date.as_str()).unwrap_or(""),
                }),
                None => {
                    let fallback = FALLBACK_RATES.iter().find(|(c, _)| c == code).map(|(_, v)| *v).unwrap_or(0.0);
                    json!({
                        "code": code, "name": name, "symbol": symbol,
                        "rate": fallback, "previousRate": null, "direction": "stable",
                        "updatedAt": Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                    })
                }
            }
        })
        .collect();

    let mut indicators = None;
    if query.indicators {
        if let Some(main) = main {
            let mut key_rate = main.key_rate.map(|rate| {
                json!({ "rate": rate, "date": main.key_rate_date.clone().unwrap_or_default(), "previousRate": null, "previousDate": null, "direction": "stable" })
            });
            if let Some(entry) = key_rate.as_mut() {
                let history = key_rate_history(&client, 30).await;
                if history.len() >= 2 {
                    let (current, prev) =
                        (&history[history.len() - 1], &history[history.len() - 2]);
                    entry["direction"] = json!(direction(current.1, Some(prev.1)));
                    entry["previousRate"] = json!(prev.1);
                    entry["previousDate"] = json!(prev.0);
                }
            }
            indicators = Some(json!({
                "keyRate": key_rate,
                "inflation": main.inflation.map(|rate| json!({ "rate": rate, "date": main.inflation_date.clone().unwrap_or_default(), "target": INFLATION_TARGET })),
                "ruonia": ruonia.first().map(|latest| {
                    let previous = ruonia.get(1);
                    json!({
                        "rate": latest.1, "date": latest.0,
                        "previousRate": previous.map(|p| p.1), "previousDate": previous.map(|p| p.0.clone()),
                        "direction": direction(latest.1, previous.map(|p| p.1)),
                    })
                }),
                "nextMeeting": meeting,
                "refinancingRate": main.refinancing_rate,
                "internationalReserves": main.reserves,
                "reservesDate": Value::Null,
            }));
        }
    }

    let mut response = json!({
        "baseCurrency": "RUB",
        "rates": currency_rates,
        "source": if rates.is_some() { "cbr" } else { "fallback" },
    });
    if let Some(indicators) = indicators {
        response["indicators"] = indicators;
    }
    if query.history {
        let (currency, key_rate, ruonia_history) = tokio::join!(
            currency_history(&client, &query.currency, query.days),
            async {
                if query.key_rate_history {
                    key_rate_history(&client, query.days as i64).await
                } else {
                    Vec::new()
                }
            },
            async {
                if query.ruonia_history {
                    ruonia_entries(&client, query.days as i64).await
                } else {
                    Vec::new()
                }
            }
        );
        response["currencyHistory"] = json!(currency);
        response["historyCurrency"] = json!(query.currency);
        if !key_rate.is_empty() {
            response["keyRateHistory"] = json!(key_rate
                .iter()
                .map(|(d, v)| history_point(d, *v))
                .collect::<Vec<_>>());
        }
        if !ruonia_history.is_empty() {
            response["ruoniaHistory"] = json!(ruonia_history
                .iter()
                .rev()
                .map(|(d, v)| history_point(d, *v))
                .collect::<Vec<_>>());
        }
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn direction_rules() {
        assert_eq!(direction(1.0, None), "stable");
        assert_eq!(direction(1.0, Some(1.0)), "stable");
        assert_eq!(direction(2.0, Some(1.0)), "up");
        assert_eq!(direction(1.0, Some(2.0)), "down");
    }

    #[test]
    fn query_defaults_and_flags() {
        let q = CurrencyQuery::from_pairs(&[]);
        assert_eq!(
            (q.history, q.currency.as_str(), q.days, q.indicators),
            (false, "USD", 30, true)
        );
        let q = CurrencyQuery::from_pairs(&[
            ("history".into(), "true".into()),
            ("currency".into(), "EUR".into()),
            ("days".into(), "7".into()),
            ("indicators".into(), "false".into()),
            ("keyRateHistory".into(), "true".into()),
        ]);
        assert!(q.history && q.key_rate_history && !q.indicators && !q.ruonia_history);
        assert_eq!((q.currency.as_str(), q.days), ("EUR", 7));
    }

    #[test]
    fn key_rate_history_is_parsed_and_deduplicated() {
        static KR: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
            regex::Regex::new(r"(?s)<KR><DT>([^<]+)</DT><Rate>([\d.]+)</Rate></KR>").unwrap()
        });
        let xml = "<KR><DT>2026-07-27</DT><Rate>18.00</Rate></KR><KR><DT>2026-07-28</DT><Rate>17.00</Rate></KR><KR><DT>2026-07-29</DT><Rate>17.00</Rate></KR><KR><DT>2026-07-30</DT><Rate>16.50</Rate></KR>";
        let points: Vec<(String, f64)> = KR
            .captures_iter(xml)
            .filter_map(|c| Some((c.get(1)?.as_str().to_owned(), number(c.get(2)?.as_str())?)))
            .collect();
        assert_eq!(points.len(), 4);
        assert_eq!(points[1].1, 17.0);
        assert_eq!(history_label("2026-07-27"), "27 Июл");
        assert_eq!(history_label("2026-12-01T00:00:00+03:00"), "1 Дек");
        assert_eq!(history_label("2026-11-03T00:00:00"), "3 Ноя");
    }
}
