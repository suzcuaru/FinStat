/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import {
  isValidTimeZone,
  nextRunAt,
  parseScheduleTime,
  runKey,
  scheduleDecision,
} from '../src/lib/finance/backups/schedule';
import { defaultStoredSettings, type StoredBackupSettings } from '../src/lib/finance/backups/settings';

/** Мгновение в Москве (UTC+3 круглый год). */
const MOSCOW = (iso: string) => new Date(iso);

function settings(overrides: Partial<StoredBackupSettings> = {}): StoredBackupSettings {
  const base = defaultStoredSettings();
  return { ...base, scheduleTime: '00:00', timeZone: 'Europe/Moscow', ...overrides };
}

describe('parseScheduleTime', () => {
  test('разбирает ЧЧ:мм', () => {
    expect(parseScheduleTime('00:00')).toEqual({ hour: 0, minute: 0 });
    expect(parseScheduleTime('23:59')).toEqual({ hour: 23, minute: 59 });
    expect(parseScheduleTime('08:05')).toEqual({ hour: 8, minute: 5 });
  });

  test('отклоняет мусор и выход за диапазон', () => {
    expect(parseScheduleTime('24:00')).toBeNull();
    expect(parseScheduleTime('12:60')).toBeNull();
    expect(parseScheduleTime('8:30')).toBeNull();
    expect(parseScheduleTime('')).toBeNull();
    expect(parseScheduleTime('завтра')).toBeNull();
  });
});

describe('isValidTimeZone', () => {
  test('принимает IANA-имена и отклоняет прочее', () => {
    expect(isValidTimeZone('Europe/Moscow')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('Моссквер')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });
});

describe('runKey', () => {
  test('ключ строится по стеночным часам пояса', () => {
    // 21:30 UTC = 00:30 следующего дня в Москве
    const at = MOSCOW('2026-06-15T21:30:00.000Z');
    expect(runKey('Europe/Moscow', at)).toBe('2026-06-16 00:30');
    expect(runKey('UTC', at)).toBe('2026-06-15 21:30');
  });
});

describe('scheduleDecision', () => {
  test('срабатывает в назначенное время', () => {
    const decision = scheduleDecision(
      MOSCOW('2026-06-15T00:00:00.000+03:00'),
      settings(),
      '2026-06-14 00:00'
    );
    expect(decision.fire).toBe(true);
    expect(decision.runKey).toBe('2026-06-15 00:00');
  });

  test('не срабатывает дважды на одно время и повторно в течение дня', () => {
    const settings0 = settings();
    // отработали в 00:00, сейчас 00:01 того же дня
    expect(
      scheduleDecision(MOSCOW('2026-06-15T00:01:00.000+03:00'), settings0, '2026-06-15 00:00').fire
    ).toBe(false);
    // и вечером того же дня
    expect(
      scheduleDecision(MOSCOW('2026-06-15T23:59:00.000+03:00'), settings0, '2026-06-15 00:00').fire
    ).toBe(false);
  });

  test('срабатывает на следующий день и догоняет пропущенное (сервер был выключен)', () => {
    const settings0 = settings();
    expect(
      scheduleDecision(MOSCOW('2026-06-16T00:00:00.000+03:00'), settings0, '2026-06-15 00:00').fire
    ).toBe(true);
    // пропустили 00:00, включились в 14:30 — копия создаётся
    expect(
      scheduleDecision(MOSCOW('2026-06-16T14:30:00.000+03:00'), settings0, '2026-06-15 00:00').fire
    ).toBe(true);
  });

  test('первый запуск сервера не создаёт копию задним числом', () => {
    const decision = scheduleDecision(MOSCOW('2026-06-15T14:30:00.000+03:00'), settings(), null);
    expect(decision.fire).toBe(false);
    expect(decision.runKey).toBe('2026-06-15 14:30');
  });

  test('не срабатывает раньше назначенного времени', () => {
    const s = settings({ scheduleTime: '08:30' });
    expect(scheduleDecision(MOSCOW('2026-06-15T08:29:00.000+03:00'), s, '2026-06-14 08:30').fire).toBe(false);
    expect(scheduleDecision(MOSCOW('2026-06-15T08:30:00.000+03:00'), s, '2026-06-14 08:30').fire).toBe(true);
    // после срабатывания в 08:30 в 08:31 больше не срабатывает
    expect(scheduleDecision(MOSCOW('2026-06-15T08:31:00.000+03:00'), s, '2026-06-15 08:30').fire).toBe(false);
  });

  test('выключенное расписание и сломанное время не срабатывают', () => {
    expect(
      scheduleDecision(MOSCOW('2026-06-15T00:00:00.000+03:00'), settings({ scheduleEnabled: false }), '2026-06-14 00:00').fire
    ).toBe(false);
    expect(
      scheduleDecision(MOSCOW('2026-06-15T00:00:00.000+03:00'), settings({ scheduleTime: '25:00' }), '2026-06-14 00:00').fire
    ).toBe(false);
    expect(
      scheduleDecision(MOSCOW('2026-06-15T00:00:00.000+03:00'), settings({ scheduleTime: 'ab:cd' }), '2026-06-14 00:00').fire
    ).toBe(false);
  });

  test('дата и время считаются в часовом поясе расписания', () => {
    const at = MOSCOW('2026-06-15T21:30:00.000Z'); // 00:30 16-го в Москве, 21:30 15-го в UTC
    // Москва: 16-е ещё не отрабатывало — срабатывает
    expect(scheduleDecision(at, settings(), '2026-06-15 00:00').fire).toBe(true);
    // UTC: 15-е уже отработало в 00:00 — не срабатывает
    expect(scheduleDecision(at, settings({ timeZone: 'UTC' }), '2026-06-15 00:00').fire).toBe(false);
  });

  test('повреждённый ключ последнего прогона безопасен', () => {
    expect(scheduleDecision(MOSCOW('2026-06-15T00:00:00.000+03:00'), settings(), 'мусор').fire).toBe(false);
  });
});

describe('nextRunAt', () => {
  test('сегодня, если время ещё не наступило', () => {
    const next = nextRunAt(MOSCOW('2026-06-15T07:00:00.000+03:00'), settings({ scheduleTime: '08:30' }));
    expect(next).toBe('2026-06-15T05:30:00.000Z'); // 08:30 в Москве
  });

  test('завтра, если сегодняшнее время прошло', () => {
    const next = nextRunAt(MOSCOW('2026-06-15T09:00:00.000+03:00'), settings({ scheduleTime: '08:30' }));
    expect(next).toBe('2026-06-16T05:30:00.000Z');
  });

  test('null при выключенном или сломанном расписании', () => {
    expect(nextRunAt(new Date(), settings({ scheduleEnabled: false }))).toBeNull();
    expect(nextRunAt(new Date(), settings({ scheduleTime: '99:99' }))).toBeNull();
  });

  test('учитывает часовой пояс расписания', () => {
    const next = nextRunAt(MOSCOW('2026-06-15T23:00:00.000Z'), settings({ scheduleTime: '00:00', timeZone: 'UTC' }));
    expect(next).toBe('2026-06-16T00:00:00.000Z');
  });
});
