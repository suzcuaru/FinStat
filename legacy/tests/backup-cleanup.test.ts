/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { selectExpired } from '../src/lib/finance/backups/cleanup';

function item(id: string, fileName: string, ageDays: number, now: Date) {
  return { id, fileName, createdAt: new Date(now.getTime() - ageDays * 24 * 60 * 60 * 1000) };
}

describe('selectExpired', () => {
  const now = new Date('2026-06-15T12:00:00.000Z');

  test('0 дней означает «не удалять никогда»', () => {
    const items = [item('a', 'finflow-20260101-000000.json', 3000, now)];
    expect(selectExpired(items, now, 0)).toEqual([]);
  });

  test('копии старше срока выбираются, свежие остаются', () => {
    const items = [
      item('old', 'finflow-20260601-000000.json', 30, now),
      item('fresh', 'finflow-20260614-000000.json', 1, now),
    ];
    const expired = selectExpired(items, now, 7);
    expect(expired).toEqual(['old']);
  });

  test('граница: ровно на границе срока копия ещё жива', () => {
    const items = [item('edge', 'finflow-20260608-120000.json', 7, now)];
    expect(selectExpired(items, now, 7)).toEqual([]);
    const older = [item('edge-plus', 'finflow-20260608-115959.json', 7.0001, now)];
    expect(selectExpired(older, now, 7)).toEqual(['edge-plus']);
  });

  test('файлы не по шаблону имени не удаляются даже старые', () => {
    const items = [
      item('manifest', 'manifest.json', 300, now),
      item('tmp', 'finflow-20260101-000000.json.tmp', 300, now),
    ];
    expect(selectExpired(items, now, 7)).toEqual([]);
  });
});
