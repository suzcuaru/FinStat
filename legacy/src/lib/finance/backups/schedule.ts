/**
 * Расписание плановых копий — чистые функции без базы и без внешних зависимостей.
 *
 * Расписание: ежедневно в `HH:mm` в часовом поясе IANA. Планировщик проверяет время
 * раз в минуту и срабатывает не более одного раза на дату и время: последний сработавший
 * момент хранится в manifest.json в виде ключа прогона «YYYY-MM-DD HH:mm» в часовом
 * поясе расписания.
 */
/** Минимум настроек, нужный расписанию (структурно — часть StoredBackupSettings). */
export interface ScheduleConfig {
  scheduleEnabled: boolean;
  scheduleTime: string;
  timeZone: string;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = partsFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    partsFormatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/** Дата и время «на стене» в данном часовом поясе для мгновения времени. */
export function zonedParts(timeZone: string, at: Date): ZonedParts {
  const parts = partsFormatter(timeZone).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
  };
}

/** Валиден ли часовой пояс (IANA): не бросает исключений. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** «HH:mm», проверенные и приведённые к числам; null для некорректной строки. */
export function parseScheduleTime(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Ключ прогона: «YYYY-MM-DD HH:mm» по стеночным часам пояса. */
export function runKey(timeZone: string, at: Date): string {
  const p = zonedParts(timeZone, at);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

function partsKey(p: ZonedParts): string {
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

function partsTime(p: ZonedParts): string {
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

export interface ScheduleDecision {
  fire: boolean;
  /** Ключ прогона, который надо записать в manifest независимо от срабатывания. */
  runKey: string;
}

/**
 * Пора ли запускать плановую копию сейчас.
 *
 * Правила:
 * - расписание включено и текущее стеночное время пояса достигло времени расписания;
 * - этот момент (дата и время) ещё не отрабатывал: не более одного раза на дату и время;
 * - самый первый запуск сервера (manifest пуст) плановую копию «задним числом» не
 *   создаёт — только запоминает дату, чтобы на следующий день сработать как обычно.
 */
export function scheduleDecision(
  now: Date,
  settings: ScheduleConfig,
  lastRunKey: string | null
): ScheduleDecision {
  const key = runKey(settings.timeZone, now);
  const decision: ScheduleDecision = { fire: false, runKey: key };
  const time = parseScheduleTime(settings.scheduleTime);
  if (!time || !settings.scheduleEnabled) {
    return decision;
  }
  const nowParts = zonedParts(settings.timeZone, now);
  const nowTime = partsTime(nowParts);
  if (nowTime < settings.scheduleTime) {
    return decision;
  }
  if (lastRunKey === null) {
    // Первый запуск: не догоняем прошлые дни, только фиксируем текущий момент
    return decision;
  }
  const lastMatch = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(lastRunKey);
  if (!lastMatch) {
    return decision;
  }
  const today = partsKey(nowParts);
  const lastDate = lastMatch[1];
  const lastTime = lastMatch[2];
  const alreadyFiredToday = lastDate === today && lastTime >= settings.scheduleTime;
  if (alreadyFiredToday) {
    return decision;
  }
  decision.fire = lastDate < today || (lastDate === today && lastTime < settings.scheduleTime);
  return decision;
}

/** Смещение пояса в миллисекундах для стеночного времени (через Intl, двухпроходно). */
function wallOffsetMs(timeZone: string, utcGuess: number): number {
  const asUtc = zonedParts(timeZone, new Date(utcGuess));
  return Date.UTC(asUtc.year, asUtc.month - 1, asUtc.day, asUtc.hour, asUtc.minute) - utcGuess;
}

/** Мгновение (UTC) для стеночного времени «HH:mm» в поясе; на границе DST уточняется. */
function wallTimeToInstant(timeZone: string, p: ZonedParts): Date {
  const guess = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  let instant = guess - wallOffsetMs(timeZone, guess);
  instant = guess - wallOffsetMs(timeZone, instant);
  return new Date(instant);
}

/** Следующее плановое время как ISO-строка; null, когда расписание выключено или сломано. */
export function nextRunAt(now: Date, settings: ScheduleConfig): string | null {
  const time = parseScheduleTime(settings.scheduleTime);
  if (!time || !settings.scheduleEnabled) {
    return null;
  }
  const nowParts = zonedParts(settings.timeZone, now);
  const todayAtTime: ZonedParts = { ...nowParts, hour: time.hour, minute: time.minute };
  const target =
    partsTime(nowParts) < settings.scheduleTime
      ? todayAtTime
      : addDays(todayAtTime, 1);
  return wallTimeToInstant(settings.timeZone, target).toISOString();
}

function addDays(p: ZonedParts, days: number): ZonedParts {
  const shifted = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: p.hour,
    minute: p.minute,
  };
}

/** Имя файла копии по моменту создания: finflow-<ГГГГММДД-ЧЧММСС>.json (время UTC). */
export function backupFileName(at: Date): string {
  const p = utcParts(at);
  const date = `${p.year}${pad2(p.month)}${pad2(p.day)}`;
  const time = `${pad2(p.hour)}${pad2(p.minute)}${pad2(p.second)}`;
  return `finflow-${date}-${time}.json`;
}

/** Части даты в UTC (секунды нужны только для имени файла). */
export function utcParts(at: Date): ZonedParts & { second: number } {
  return {
    year: at.getUTCFullYear(),
    month: at.getUTCMonth() + 1,
    day: at.getUTCDate(),
    hour: at.getUTCHours(),
    minute: at.getUTCMinutes(),
    second: at.getUTCSeconds(),
  };
}
