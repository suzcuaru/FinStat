/**
 * Помощники для /api/data: два транспорта с одним контрактом.
 * В окне Tauri (есть window.__TAURI_INTERNALS__) — IPC-команды десктопа,
 * в браузере — HTTP. Компоненты не знают, какой транспорт используется.
 * При ответе 401 (нет или истекла сессия) сбрасывают состояние входа
 * через auth-store и бросают ApiError — вызывающий код решает, что показать.
 * Ответ 503 (режим обслуживания: идёт восстановление из копии) — не истечение
 * сессии: вход не сбрасывается, интерфейсу отправляется событие maintenance.
 */
import { invoke } from '@tauri-apps/api/core'
import { useAuthStore } from './auth-store'

/**
 * Базовый адрес API: переменная окружения VITE_API_BASE_URL (задаётся при сборке).
 * Пустая строка — тот же источник, что и страница; в разработке путь /api
 * проксируется dev-сервером Vite на VITE_DEV_API_TARGET (см. vite.config.ts).
 * В окне Tauri базовый адрес не используется: запросы идут через IPC.
 */
export const API_BASE_URL: string = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''

/** Событие об истекшей сессии (префикс finstat-, как у прочих событий приложения) */
export const FINSTAT_SESSION_EXPIRED_EVENT = 'finstat-session-expired'

/** Событие «сервер в режиме обслуживания (восстановление из копии)», detail: { message } */
export const FINSTAT_MAINTENANCE_EVENT = 'finstat-maintenance'

/** Окно Tauri: команды уходят через IPC, а не HTTP (см. src-tauri/src/lib.rs) */
const isTauri: boolean =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** Ошибка API: HTTP-статус и текст из ответа сервера */
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function handleUnauthorized(): void {
  useAuthStore.getState().sessionExpired()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FINSTAT_SESSION_EXPIRED_EVENT))
  }
}

function handleMaintenance(message: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(FINSTAT_MAINTENANCE_EVENT, { detail: { message } })
    )
  }
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown }
    if (typeof data?.error === 'string' && data.error) return data.error
  } catch {
    // Тело не JSON или пустое — используем общий текст
  }
  return `Ошибка запроса (${res.status})`
}

interface ParseOptions {
  /**
   * Не сбрасывать вход при 401. Нужно для restoreBackup: сервер возвращает 401
   * на неверный пароль администратора, а сессия при этом действительна.
   */
  keepSessionOn401?: boolean
}

/** Применяет последствия ошибки и бросает ApiError. HTTP и IPC — одинаково. */
function throwApiError(
  status: number,
  message: string,
  options?: ParseOptions
): never {
  if (status === 401) {
    if (!options?.keepSessionOn401) {
      handleUnauthorized()
    }
    throw new ApiError(401, message)
  }
  if (status === 503) {
    // Режим обслуживания (восстановление из резервной копии) — не истечение сессии:
    // вход сохраняем, интерфейс показывает заглушку и ждёт завершения
    handleMaintenance(message)
    throw new ApiError(503, message)
  }
  throw new ApiError(status, message)
}

async function parseResponse<T>(res: Response, options?: ParseOptions): Promise<T> {
  if (!res.ok) {
    throwApiError(res.status, await readErrorMessage(res), options)
  }
  return (await res.json()) as T
}

/**
 * Разбор ошибки IPC: объект `{ status, message }` от десктопа (docs/04-api-contract.md,
 * раздел 5). Возвращает статус и текст; пустой текст заменяется общим.
 */
function ipcErrorParts(raw: unknown): { status: number; message: string } {
  let status = 0
  let message = ''
  if (typeof raw === 'object' && raw !== null) {
    const shape = raw as { status?: unknown; message?: unknown }
    if (typeof shape.status === 'number') status = shape.status
    if (typeof shape.message === 'string') message = shape.message
  }
  if (!message) {
    message = status > 0 ? `Ошибка запроса (${status})` : 'Не удалось выполнить запрос'
  }
  return { status, message }
}

/**
 * Разбор ошибки IPC с последствиями (401 сбрасывает вход, 503 — обслуживание):
 * строит ApiError так же, как HTTP-ответ с тем же статусом.
 */
function throwIpcError(raw: unknown, options?: ParseOptions): never {
  const { status, message } = ipcErrorParts(raw)
  throwApiError(status, message, options)
}

/** POST /api/data с действием `action` и дополнительными полями */
export async function apiPost<T = Record<string, unknown>>(
  action: string,
  data?: Record<string, unknown>,
  options?: ParseOptions
): Promise<T> {
  if (isTauri) {
    try {
      return await invoke<T>('api_post', { action, payload: data ?? {} })
    } catch (raw) {
      throwIpcError(raw, options)
    }
  }
  const res = await fetch(`${API_BASE_URL}/api/data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...(data ?? {}) }),
  })
  return parseResponse<T>(res, options)
}

/** GET /api/data — все данные пользователя */
export async function apiGet<T = Record<string, unknown>>(): Promise<T> {
  if (isTauri) {
    try {
      return await invoke<T>('api_get', { path: '/api/data' })
    } catch (raw) {
      throwIpcError(raw)
    }
  }
  const res = await fetch(`${API_BASE_URL}/api/data`)
  return parseResponse<T>(res)
}

/**
 * POST на маршрут /api/auth/<path> (вход, регистрация): в окне Tauri — команды
 * IPC `auth_login` / `auth_register`, в браузере — HTTP без изменений. Тела
 * запросов и ответы — те же JSON. Ошибка — ApiError со статусом и текстом как
 * у HTTP-ответа, но без побочных действий: 401 здесь — неверные учётные
 * данные, а не истёкшая сессия.
 */
export async function apiAuthPost<T = Record<string, unknown>>(
  path: 'login' | 'register',
  body: Record<string, unknown>
): Promise<T> {
  if (isTauri) {
    try {
      return await invoke<T>(path === 'login' ? 'auth_login' : 'auth_register', { body })
    } catch (raw) {
      const { status, message } = ipcErrorParts(raw)
      throw new ApiError(status, message)
    }
  }
  const res = await fetch(`${API_BASE_URL}/api/auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    throw new ApiError(res.status, await readErrorMessage(res))
  }
  return (await res.json()) as T
}

/**
 * POST /api/auth/logout: в окне Tauri — команда IPC `auth_logout`, в браузере —
 * HTTP. Вызывающий код выходит локально даже при недоступном сервере.
 */
export async function apiAuthLogout(): Promise<void> {
  if (isTauri) {
    await invoke('auth_logout')
    return
  }
  await fetch(`${API_BASE_URL}/api/auth/logout`, { method: 'POST' })
}

/**
 * GET на маршрут вне /api/data (курсы валют): в окне Tauri — команда IPC
 * `api_get`, в браузере — HTTP. Ошибка — ApiError без побочных действий:
 * маршруты вроде /api/currency в десктопе пока отвечают 404, и вкладка
 * показывает это как обычную ошибку загрузки.
 */
export async function apiGetPath<T = Record<string, unknown>>(path: string): Promise<T> {
  if (isTauri) {
    try {
      return await invoke<T>('api_get', { path })
    } catch (raw) {
      const { status, message } = ipcErrorParts(raw)
      throw new ApiError(status, message)
    }
  }
  const res = await fetch(`${API_BASE_URL}${path}`)
  if (!res.ok) {
    throw new ApiError(res.status, await readErrorMessage(res))
  }
  return (await res.json()) as T
}

/** Окно Tauri (IPC), а не браузер (HTTP): так первый экран показывает кнопку
 * импорта прежней базы — в браузере, где прежнего приложения и его базы нет,
 * кнопка не показывается */
export function isDesktop(): boolean {
  return isTauri
}

/** Результат импорта базы прежней версии: сколько строк вошло в базу приложения */
export interface LegacyImportResult {
  users: number
  accounts: number
  transactions: number
}

/**
 * Импорт базы прежней версии (только в приложении): десктоп сам показывает
 * диалог выбора файла и заменяет свою пустую базу подготовленным файлом.
 * Ответ — счётчики строк или null, если файл не выбран (отмена диалога).
 * Ошибка — ApiError со статусом и текстом десктопа без побочных действий:
 * импорт идёт до входа, 401 и 503 здесь не возникают.
 */
export async function importLegacyDatabase(): Promise<LegacyImportResult | null> {
  if (!isTauri) {
    throw new ApiError(400, 'Импорт прежней базы доступен только в приложении FinStat')
  }
  try {
    return await invoke<LegacyImportResult | null>('import_legacy_database', {})
  } catch (raw) {
    const { status, message } = ipcErrorParts(raw)
    throw new ApiError(status, message)
  }
}
