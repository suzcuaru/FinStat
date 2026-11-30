import { NextResponse } from 'next/server'
import { maintenanceGuard } from '@/lib/finance/backups/maintenance'

/* ------------------------------------------------------------------ */
/*  CBR Comprehensive Data API                                          */
/*  - Currency rates (cbr-xml-daily.ru JSON API)                        */
/*  - Key rate, Inflation, RUONIA (CBR SOAP WebService)                */
/*  - Historical data for charts                                        */
/* ------------------------------------------------------------------ */

/* ─── Types ─── */

interface CurrencyRate {
  code: string
  name: string
  symbol: string
  rate: number
  previousRate: number | null
  direction: 'up' | 'down' | 'stable'
  updatedAt: string
}

interface KeyRateInfo {
  rate: number
  date: string
  previousRate: number | null
  previousDate: string | null
  direction: 'up' | 'down' | 'stable'
}

interface InflationInfo {
  rate: number
  date: string
  target: number
}

interface RuoniaInfo {
  rate: number
  date: string
  previousRate: number | null
  previousDate: string | null
  direction: 'up' | 'down' | 'stable'
}

interface NextMeetingInfo {
  date: string
  formattedDate: string
}

interface CbrIndicators {
  keyRate: KeyRateInfo | null
  inflation: InflationInfo | null
  ruonia: RuoniaInfo | null
  nextMeeting: NextMeetingInfo | null
  refinancingRate: number | null
  internationalReserves: number | null
  reservesDate: string | null
}

interface HistoryPoint {
  date: string
  label: string
  value: number
}

/* ─── Constants ─── */

const FALLBACK_RATES: Record<string, number> = {
  USD: 75.34,
  EUR: 88.35,
  CNY: 11.02,
}

const CURRENCY_INFO: Record<string, { name: string; symbol: string }> = {
  USD: { name: 'Доллар США', symbol: '$' },
  EUR: { name: 'Евро', symbol: '€' },
  CNY: { name: 'Китайский юань', symbol: '¥' },
}

const TARGET_CODES = ['USD', 'EUR', 'CNY']

const INFLATION_TARGET = 4.0 // CBR's inflation target is constant at 4%

const RU_MONTHS_SHORT = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']

/* ─── Helpers ─── */

function getDirection(current: number, previous: number | null): 'up' | 'down' | 'stable' {
  if (previous === null) return 'stable'
  const diff = current - previous
  if (Math.abs(diff) < 0.0001) return 'stable'
  return diff > 0 ? 'up' : 'down'
}

function formatDateRu(dateStr: string): string {
  try {
    const d = new Date(dateStr)
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
  } catch {
    return dateStr
  }
}

function formatHistoryLabel(dateStr: string): string {
  try {
    const d = new Date(dateStr)
    return `${d.getDate()} ${RU_MONTHS_SHORT[d.getMonth()]}`
  } catch {
    return dateStr
  }
}

/* ─── CBR SOAP API Helpers ─── */

async function soapRequest(method: string, body: string, timeout = 15000): Promise<string | null> {
  try {
    const res = await fetch('https://www.cbr.ru/DailyInfoWebServ/DailyInfo.asmx', {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        'SOAPAction': `http://web.cbr.ru/${method}`,
      },
      body: `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${body}</soap:Body></soap:Envelope>`,
      signal: AbortSignal.timeout(timeout),
    })
    if (!res.ok) return null
    return await res.text()
  } catch {
    return null
  }
}

/* ─── Fetch CBR Main Indicators (Key Rate, Inflation, Reserves) ─── */

async function fetchMainIndicators(): Promise<{
  keyRate: number | null
  keyRateDate: string | null
  inflation: number | null
  inflationDate: string | null
  refinancingRate: number | null
  reserves: number | null
  reservesDate: string | null
} | null> {
  try {
    const xml = await soapRequest('MainInfoXML', '<MainInfoXML xmlns="http://web.cbr.ru/" />')
    if (!xml) return null

    // Parse the XML response
    const keyRateMatch = xml.match(/<keyRate[^>]*Date="([^"]*)"[^>]*>([\d.]+)<\/keyRate>/)
    const inflationMatch = xml.match(/<Inflation[^>]*Date="([^"]*)"[^>]*>([\d.]+)<\/Inflation>/)
    const refRateMatch = xml.match(/<stavka_ref[^>]*Date="([^"]*)"[^>]*>([\d.]+)<\/stavka_ref>/)
    const reservesMatch = xml.match(/<GoldBaks[^>]*Date="([^"]*)"[^>]*>([\d.]+)<\/GoldBaks>/)

    return {
      keyRate: keyRateMatch ? parseFloat(keyRateMatch[2]) : null,
      keyRateDate: keyRateMatch?.[1] || null,
      inflation: inflationMatch ? parseFloat(inflationMatch[2]) : null,
      inflationDate: inflationMatch?.[1] || null,
      refinancingRate: refRateMatch ? parseFloat(refRateMatch[2]) : null,
      reserves: reservesMatch ? parseFloat(reservesMatch[2]) : null,
      reservesDate: reservesMatch?.[1] || null,
    }
  } catch {
    return null
  }
}

/* ─── Fetch Key Rate History ─── */

async function fetchKeyRateHistory(days: number = 90): Promise<HistoryPoint[]> {
  try {
    const toDate = new Date()
    const fromDate = new Date()
    fromDate.setDate(fromDate.getDate() - days)

    const fromStr = fromDate.toISOString().split('T')[0]
    const toStr = toDate.toISOString().split('T')[0]

    const xml = await soapRequest(
      'KeyRateXML',
      `<KeyRateXML xmlns="http://web.cbr.ru/"><fromDate>${fromStr}</fromDate><ToDate>${toStr}</ToDate></KeyRateXML>`
    )
    if (!xml) return []

    // Parse KR elements
    const krRegex = /<KR><DT>([^<]+)<\/DT><Rate>([\d.]+)<\/Rate><\/KR>/g
    const points: HistoryPoint[] = []
    let match

    while ((match = krRegex.exec(xml)) !== null) {
      points.push({
        date: match[1],
        label: formatHistoryLabel(match[1]),
        value: parseFloat(match[2]),
      })
    }

    // Deduplicate consecutive same values (keep first and last of each run)
    // and limit to reasonable number of points for chart
    const deduped: HistoryPoint[] = []
    for (let i = 0; i < points.length; i++) {
      if (i === 0 || i === points.length - 1 || points[i].value !== points[i - 1].value) {
        deduped.push(points[i])
      }
    }

    return deduped.reverse() // Chronological order
  } catch {
    return []
  }
}

/* ─── Fetch RUONIA ─── */

async function fetchRuonia(): Promise<RuoniaInfo | null> {
  try {
    const toDate = new Date()
    const fromDate = new Date()
    fromDate.setDate(fromDate.getDate() - 14) // Last 14 days to get latest + previous

    const fromStr = fromDate.toISOString().split('T')[0]
    const toStr = toDate.toISOString().split('T')[0]

    const xml = await soapRequest(
      'RuoniaXML',
      `<RuoniaXML xmlns="http://web.cbr.ru/"><fromDate>${fromStr}</fromDate><ToDate>${toStr}</ToDate></RuoniaXML>`
    )
    if (!xml) return null

    // Parse ro elements
    const roRegex = /<ro><D0>([^<]+)<\/D0><ruo>([\d.]+)<\/ruo>/g
    const entries: { date: string; rate: number }[] = []
    let match

    while ((match = roRegex.exec(xml)) !== null) {
      entries.push({
        date: match[1],
        rate: parseFloat(match[2]),
      })
    }

    if (entries.length === 0) return null

    // Latest entry
    const latest = entries[0]
    const previous = entries.length > 1 ? entries[1] : null

    return {
      rate: latest.rate,
      date: latest.date,
      previousRate: previous?.rate ?? null,
      previousDate: previous?.date ?? null,
      direction: getDirection(latest.rate, previous?.rate ?? null),
    }
  } catch {
    return null
  }
}

/* ─── Fetch RUONIA History ─── */

async function fetchRuoniaHistory(days: number = 90): Promise<HistoryPoint[]> {
  try {
    const toDate = new Date()
    const fromDate = new Date()
    fromDate.setDate(fromDate.getDate() - days)

    const fromStr = fromDate.toISOString().split('T')[0]
    const toStr = toDate.toISOString().split('T')[0]

    const xml = await soapRequest(
      'RuoniaXML',
      `<RuoniaXML xmlns="http://web.cbr.ru/"><fromDate>${fromStr}</fromDate><ToDate>${toStr}</ToDate></RuoniaXML>`
    )
    if (!xml) return []

    const roRegex = /<ro><D0>([^<]+)<\/D0><ruo>([\d.]+)<\/ruo>/g
    const points: HistoryPoint[] = []
    let match

    while ((match = roRegex.exec(xml)) !== null) {
      points.push({
        date: match[1],
        label: formatHistoryLabel(match[1]),
        value: parseFloat(match[2]),
      })
    }

    return points.reverse() // Chronological order
  } catch {
    return []
  }
}

/* ─── Fetch Next Board Meeting Date ─── */

async function fetchNextMeetingDate(): Promise<NextMeetingInfo | null> {
  try {
    // The CBR publishes the schedule on their website
    // We'll try to get it from the press/keypr page
    const res = await fetch('https://www.cbr.ru/press/keypr/', {
      signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FinFlow/1.0)' },
    })
    if (!res.ok) return null

    const html = await res.text()

    // Try to find the next meeting date in the HTML
    // Pattern: "Следующее заседание" or dates like "19.06.2026"
    const meetingPattern = /(?:следующ\w+\s+заседан|Ближайш\w+\s+заседан)[^>]*>[\s\S]*?(\d{2})\.(\d{2})\.(\d{4})/i
    const match = html.match(meetingPattern)

    if (match) {
      const dateStr = `${match[3]}-${match[2]}-${match[1]}`
      return {
        date: dateStr,
        formattedDate: `${match[1]}.${match[2]}.${match[3]}`,
      }
    }

    // Alternative: just find upcoming dates after the current key rate date
    // Look for dates in format DD.MM.YYYY that are in the future
    const datePattern = /(\d{2})\.(\d{2})\.(\d{4})/g
    const now = new Date()
    let dateMatch: RegExpExecArray | null
    const futureDates: string[] = []

    while ((dateMatch = datePattern.exec(html)) !== null) {
      const dateStr = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`
      const d = new Date(dateStr)
      if (d > now) {
        futureDates.push(dateStr)
      }
    }

    if (futureDates.length > 0) {
      // Sort and take the nearest future date
      futureDates.sort()
      const nearest = futureDates[0]
      const d = new Date(nearest)
      return {
        date: nearest,
        formattedDate: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`,
      }
    }

    return null
  } catch {
    return null
  }
}

/* ─── Fetch Currency Rate History (via CBR SOAP GetCursDynamicXML) ─── */

async function fetchCurrencyHistory(code: string, days: number = 30): Promise<HistoryPoint[]> {
  try {
    const toDate = new Date()
    const fromDate = new Date()
    fromDate.setDate(fromDate.getDate() - days)

    const fromStr = fromDate.toISOString().split('T')[0]
    const toStr = toDate.toISOString().split('T')[0]

    // First, get the internal Valute ID for the currency code
    // We'll use GetCursDynamicXML which requires a date range and valute code
    // The internal codes for major currencies:
    const VALUTE_IDS: Record<string, string> = {
      USD: 'R01235',
      EUR: 'R01239',
      CNY: 'R01375',
    }

    const valuteId = VALUTE_IDS[code]
    if (!valuteId) return []

    const xml = await soapRequest(
      'GetCursDynamicXML',
      `<GetCursDynamicXML xmlns="http://web.cbr.ru/"><FromDate>${fromStr}</FromDate><ToDate>${toStr}</ToDate><ValutaCode>${valuteId}</ValutaCode></GetCursDynamicXML>`,
      30000 // 30s timeout for history requests
    )
    if (!xml) return []

    // Parse the response: <ValuteCursDynamic><CursDate>2026-04-07T00:00:00</CursDate><Vnom>1</Vnom><Vcurs>78.7277</Vcurs></ValuteCursDynamic>
    const entryRegex = /<ValuteCursDynamic>([\s\S]*?)<\/ValuteCursDynamic>/g
    const points: HistoryPoint[] = []
    let entryMatch: RegExpExecArray | null

    while ((entryMatch = entryRegex.exec(xml)) !== null) {
      const entry = entryMatch[1]
      const dateMatch = entry.match(/<CursDate>([^<]+)<\/CursDate>/)
      const cursMatch = entry.match(/<Vcurs>([\d.,]+)<\/Vcurs>/)
      const nomMatch = entry.match(/<Vnom>([\d.]+)<\/Vnom>/)

      if (dateMatch && cursMatch && nomMatch) {
        const date = dateMatch[1]
        const nominal = parseFloat(nomMatch[1])
        const valueStr = cursMatch[1].replace(',', '.')
        const value = parseFloat(valueStr) / nominal

        points.push({
          date,
          label: formatHistoryLabel(date),
          value: Math.round(value * 10000) / 10000,
        })
      }
    }

    return points
  } catch {
    return []
  }
}

/* ─── Fetch CBR Daily Currency Rates via SOAP API ─── */

async function fetchCBRRates(): Promise<{
  rates: Record<string, { value: number; previous: number | null }>
  date: string
} | null> {
  try {
    // Use CBR SOAP WebService (GetCursOnDateXML) for current rates
    const today = new Date().toISOString().split('T')[0]
    const xml = await soapRequest(
      'GetCursOnDateXML',
      `<GetCursOnDateXML xmlns="http://web.cbr.ru/"><On_date>${today}</On_date></GetCursOnDateXML>`
    )
    if (!xml) return null

    // Parse the XML response - extract ValuteCursOnDate elements
    // XML structure: <ValuteCursOnDate><Vname>...</Vname><Vnom>1</Vnom><Vcurs>75.3448</Vcurs><Vcode>840</Vcode><VchCode>USD</VchCode><VunitRate>75.3448</VunitRate></ValuteCursOnDate>
    const rates: Record<string, { value: number; previous: number | null }> = {}

    // Extract all ValuteCursOnDate entries
    const entryRegex = /<ValuteCursOnDate>([\s\S]*?)<\/ValuteCursOnDate>/g
    let entryMatch: RegExpExecArray | null

    while ((entryMatch = entryRegex.exec(xml)) !== null) {
      const entry = entryMatch[1]
      const chCodeMatch = entry.match(/<VchCode>([^<]+)<\/VchCode>/)
      const cursMatch = entry.match(/<Vcurs>([\d.]+)<\/Vcurs>/)
      const nomMatch = entry.match(/<Vnom>([\d.]+)<\/Vnom>/)

      if (chCodeMatch && cursMatch && nomMatch) {
        const code = chCodeMatch[1].trim()
        if (TARGET_CODES.includes(code)) {
          const value = parseFloat(cursMatch[1])
          const nominal = parseFloat(nomMatch[1])
          rates[code] = {
            value: value / nominal,
            previous: null,
          }
        }
      }
    }

    // If we got current rates, try to get yesterday's rates for comparison
    if (Object.keys(rates).length > 0) {
      const yesterday = new Date()
      yesterday.setDate(yesterday.getDate() - 1)
      const yesterdayStr = yesterday.toISOString().split('T')[0]

      const prevXml = await soapRequest(
        'GetCursOnDateXML',
        `<GetCursOnDateXML xmlns="http://web.cbr.ru/"><On_date>${yesterdayStr}</On_date></GetCursOnDateXML>`
      )

      if (prevXml) {
        const prevEntryRegex = /<ValuteCursOnDate>([\s\S]*?)<\/ValuteCursOnDate>/g
        let prevEntryMatch: RegExpExecArray | null

        while ((prevEntryMatch = prevEntryRegex.exec(prevXml)) !== null) {
          const entry = prevEntryMatch[1]
          const chCodeMatch = entry.match(/<VchCode>([^<]+)<\/VchCode>/)
          const cursMatch = entry.match(/<Vcurs>([\d.]+)<\/Vcurs>/)
          const nomMatch = entry.match(/<Vnom>([\d.]+)<\/Vnom>/)

          if (chCodeMatch && cursMatch && nomMatch) {
            const code = chCodeMatch[1].trim()
            if (rates[code]) {
              const value = parseFloat(cursMatch[1])
              const nominal = parseFloat(nomMatch[1])
              rates[code].previous = value / nominal
            }
          }
        }
      }
    }

    const date = new Date().toISOString()
    return { rates, date }
  } catch {
    return null
  }
}

/* ─── GET Handler ─── */

export async function GET(request: Request) {
  // Во время восстановления из копии маршрут отвечает 503
  const maintenance = maintenanceGuard()
  if (maintenance) {
    return maintenance
  }
  const url = new URL(request.url)
  const includeHistory = url.searchParams.get('history') === 'true'
  const historyCurrency = url.searchParams.get('currency') || 'USD'
  const historyDays = parseInt(url.searchParams.get('days') || '30', 10)
  const includeIndicators = url.searchParams.get('indicators') !== 'false'
  const includeKeyRateHistory = url.searchParams.get('keyRateHistory') === 'true'
  const includeRuoniaHistory = url.searchParams.get('ruoniaHistory') === 'true'

  // Fetch all data in parallel
  const [cbrRates, mainIndicators, ruoniaData, nextMeeting] = await Promise.all([
    fetchCBRRates(),
    includeIndicators ? fetchMainIndicators() : Promise.resolve(null),
    includeIndicators ? fetchRuonia() : Promise.resolve(null),
    includeIndicators ? fetchNextMeetingDate() : Promise.resolve(null),
  ])

  // Build currency rates response
  const currencyRates: CurrencyRate[] = TARGET_CODES.map((code) => {
    const info = CURRENCY_INFO[code]

    if (cbrRates?.rates[code]) {
      const { value, previous } = cbrRates.rates[code]
      return {
        code,
        name: info.name,
        symbol: info.symbol,
        rate: Math.round(value * 100) / 100,
        previousRate: previous != null ? Math.round(previous * 100) / 100 : null,
        direction: getDirection(value, previous),
        updatedAt: cbrRates.date,
      }
    }

    return {
      code,
      name: info.name,
      symbol: info.symbol,
      rate: FALLBACK_RATES[code],
      previousRate: null,
      direction: 'stable' as const,
      updatedAt: new Date().toISOString(),
    }
  })

  // Build CBR indicators response
  let indicators: CbrIndicators | null = null

  if (includeIndicators && mainIndicators) {
    indicators = {
      keyRate: mainIndicators.keyRate !== null
        ? {
            rate: mainIndicators.keyRate,
            date: mainIndicators.keyRateDate || '',
            previousRate: null,
            previousDate: null,
            direction: 'stable' as const,
          }
        : null,
      inflation: mainIndicators.inflation !== null
        ? {
            rate: mainIndicators.inflation,
            date: mainIndicators.inflationDate || '',
            target: INFLATION_TARGET,
          }
        : null,
      ruonia: ruoniaData,
      nextMeeting: nextMeeting,
      refinancingRate: mainIndicators.refinancingRate,
      internationalReserves: mainIndicators.reserves,
      reservesDate: mainIndicators.reservesDate,
    }

    // Try to get key rate direction from KeyRate history
    if (indicators.keyRate) {
      try {
        const keyRateHistory = await fetchKeyRateHistory(30)
        if (keyRateHistory.length >= 2) {
          const currentRate = keyRateHistory[keyRateHistory.length - 1].value
          const prevRate = keyRateHistory[keyRateHistory.length - 2].value
          indicators.keyRate.direction = getDirection(currentRate, prevRate)
          indicators.keyRate.previousRate = prevRate
          indicators.keyRate.previousDate = keyRateHistory[keyRateHistory.length - 2].date
        }
      } catch {
        // Ignore - direction stays 'stable'
      }
    }
  }

  // Build response
  const response: Record<string, unknown> = {
    baseCurrency: 'RUB',
    rates: currencyRates,
    source: cbrRates ? 'cbr' : 'fallback',
  }

  if (indicators) {
    response.indicators = indicators
  }

  // Fetch history data if requested
  if (includeHistory) {
    const [currencyHistory, keyRateHistory, ruoniaHistory] = await Promise.all([
      fetchCurrencyHistory(historyCurrency, historyDays),
      includeKeyRateHistory ? fetchKeyRateHistory(historyDays) : Promise.resolve([]),
      includeRuoniaHistory ? fetchRuoniaHistory(historyDays) : Promise.resolve([]),
    ])

    response.currencyHistory = currencyHistory
    response.historyCurrency = historyCurrency
    if (keyRateHistory.length > 0) response.keyRateHistory = keyRateHistory
    if (ruoniaHistory.length > 0) response.ruoniaHistory = ruoniaHistory
  }

  return NextResponse.json(response)
}
