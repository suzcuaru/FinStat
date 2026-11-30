/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import {
  applySettingsPatch,
  defaultStoredSettings,
  toClientSettings,
} from '../src/lib/finance/backups/settings';

/** Заглушка шифрования: тесты проверяют валидацию, а не сам шифр. */
const identityEncrypt = (password: string) => `enc(${password})`;

function stored() {
  return defaultStoredSettings();
}

describe('applySettingsPatch', () => {
  test('пустой патч ничего не меняет', () => {
    const base = stored();
    const applied = applySettingsPatch(base, {}, identityEncrypt);
    expect('error' in applied).toBe(false);
    if (!('error' in applied)) {
      expect(applied.next).toEqual(base);
    }
  });

  test('патч должен быть объектом', () => {
    expect('error' in applySettingsPatch(stored(), 'строка', identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), null, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), [], identityEncrypt)).toBe(true);
  });

  test('расписание: время, включённость, часовой пояс', () => {
    const applied = applySettingsPatch(
      stored(),
      { scheduleEnabled: false, scheduleTime: '12:34', timeZone: 'Europe/Berlin' },
      identityEncrypt
    );
    expect('error' in applied).toBe(false);
    if (!('error' in applied)) {
      expect(applied.next.scheduleEnabled).toBe(false);
      expect(applied.next.scheduleTime).toBe('12:34');
      expect(applied.next.timeZone).toBe('Europe/Berlin');
    }
  });

  test('некорректные значения расписания отклоняются', () => {
    expect('error' in applySettingsPatch(stored(), { scheduleTime: '24:00' }, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), { scheduleTime: '9:30' }, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), { scheduleEnabled: 'да' }, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), { timeZone: 'Нигде' }, identityEncrypt)).toBe(true);
  });

  test('localKeepDays: целое от 0, включая 0 = не удалять', () => {
    const ok = applySettingsPatch(stored(), { localKeepDays: 0 }, identityEncrypt);
    expect('error' in ok).toBe(false);
    expect('error' in applySettingsPatch(stored(), { localKeepDays: -1 }, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), { localKeepDays: 7.5 }, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), { localKeepDays: 'семь' }, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), { localKeepDays: 4000 }, identityEncrypt)).toBe(true);
  });

  test('FTP: хост, порт, пользователь, режим шифрования, путь', () => {
    const applied = applySettingsPatch(
      stored(),
      { ftp: { host: 'backup.example.ru', port: 990, user: 'finflow', secure: 'implicit', remotePath: '/копии' } },
      identityEncrypt
    );
    expect('error' in applied).toBe(false);
    if (!('error' in applied)) {
      expect(applied.next.ftp.host).toBe('backup.example.ru');
      expect(applied.next.ftp.port).toBe(990);
      expect(applied.next.ftp.user).toBe('finflow');
      expect(applied.next.ftp.secure).toBe('implicit');
      expect(applied.next.ftp.remotePath).toBe('/копии');
    }
    expect('error' in applySettingsPatch(stored(), { ftp: { port: 0 } }, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), { ftp: { port: 65536 } }, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), { ftp: { port: 21.5 } }, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), { ftp: { secure: 'tls' } }, identityEncrypt)).toBe(true);
    expect('error' in applySettingsPatch(stored(), { ftp: { host: 123 } }, identityEncrypt)).toBe(true);
  });

  test('пароль FTP: задать, не менять, удалить', () => {
    // задать новый
    const set = applySettingsPatch(stored(), { ftp: { password: 'секрет' } }, identityEncrypt);
    expect('error' in set).toBe(false);
    const setNext = 'error' in set ? stored() : set.next;
    if (!('error' in set)) {
      expect(set.next.ftp.passwordEncrypted).toBe('enc(секрет)');
    }
    // отсутствие поля — не менять
    const keep = applySettingsPatch(setNext, { ftp: { host: 'x' } }, identityEncrypt);
    expect('error' in keep).toBe(false);
    const keepNext = 'error' in keep ? stored() : keep.next;
    if (!('error' in keep)) {
      expect(keep.next.ftp.passwordEncrypted).toBe('enc(секрет)');
    }
    // пустая строка — удалить
    const cleared = applySettingsPatch(keepNext, { ftp: { password: '' } }, identityEncrypt);
    expect('error' in cleared).toBe(false);
    if (!('error' in cleared)) {
      expect(cleared.next.ftp.passwordEncrypted).toBeNull();
    }
    // не строка — ошибка
    expect('error' in applySettingsPatch(stored(), { ftp: { password: 123 } }, identityEncrypt)).toBe(true);
  });

  test('включение обычного FTP даёт предупреждение об открытой передаче', () => {
    const applied = applySettingsPatch(stored(), { ftpEnabled: true }, identityEncrypt);
    expect('error' in applied).toBe(false);
    if (!('error' in applied)) {
      expect(applied.warning).toBeTruthy();
    }
    // включение FTPS без предупреждений
    const tls = applySettingsPatch(
      stored(),
      { ftpEnabled: true, ftp: { secure: 'explicit' } },
      identityEncrypt
    );
    expect('error' in tls).toBe(false);
    if (!('error' in tls)) {
      expect(tls.warning).toBeUndefined();
    }
  });

  test('неизвестные поля игнорируются', () => {
    const applied = applySettingsPatch(stored(), { hackerField: true, ftp: { ownField: 1 } }, identityEncrypt);
    expect('error' in applied).toBe(false);
  });
});

describe('toClientSettings', () => {
  test('пароль заменяется признаком «задан» и наружу не попадает', () => {
    const withPassword = {
      ...stored(),
      ftp: { ...stored().ftp, passwordEncrypted: 'enc(секрет)' },
    };
    const client = toClientSettings(withPassword);
    expect(client.ftp.passwordSet).toBe(true);
    expect(JSON.stringify(client)).not.toContain('enc(секрет)');
    const without = toClientSettings(stored());
    expect(without.ftp.passwordSet).toBe(false);
  });
});
