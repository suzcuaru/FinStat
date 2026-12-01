/**
 * HTTP-помощники для /api/data.
 * При ответе 401 (нет или истекла сессия) сбрасывают состояние входа
 * через auth-store и бросают ApiError — вызывающий код решает, что показать.
 * Ответ 503 (режим обслуживания: идёт восстановление из копии) — не истечение
 * сессии: вход не сбрасывается, интерфейсу отправляется событие maintenance.
 */
import { useAuthStore } from './auth-store'

/**
 * Базовый адрес API: переменная окружения VITE_API_BASE_URL (задаётся при сборке).
 * Пустая строка — тот же источник, что и страница; в разработке путь /api
 * проксируется dev-сервером Vite на VITE_DEV_API_TARGET (см. vite.config.ts).
 */
export const API_BASE_URL: string = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''

/** Событие об истекшей сессии (префикс finflow-, как у прочих событий приложения) */
export const FINFLOW_SESSION_EXPIRED_EVENT = 'finflow-session-expired'

/** Событие «сервер в режиме обслуживания (восстановление из копии)», detail: { message } */
export const FINFLOW_MAINTENANCE_EVENT = 'finflow-maintenance'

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
    window.dispatchEvent(new CustomEvent(FINFLOW_SESSION_EXPIRED_EVENT))
  }
}

function handleMaintenance(res: Response, message: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(FINFLOW_MAINTENANCE_EVENT, { detail: { message } })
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

async function parseResponse<T>(res: Response, options?: ParseOptions): Promise<T> {
  if (res.status === 401) {
    const message = await readErrorMessage(res)
    if (!options?.keepSessionOn401) {
      handleUnauthorized()
    }
    throw new ApiError(401, message)
  }
  if (res.status === 503) {
    // Режим обслуживания (восстановление из резервной копии) — не истечение сессии:
    // вход сохраняем, интерфейс показывает заглушку и ждёт завершения
    const message = await readErrorMessage(res)
    handleMaintenance(res, message)
    throw new ApiError(503, message)
  }
  if (!res.ok) {
    throw new ApiError(res.status, await readErrorMessage(res))
  }
  return (await res.json()) as T
}

/** POST /api/data с действием `action` и дополнительными полями */
export async function apiPost<T = Record<string, unknown>>(
  action: string,
  data?: Record<string, unknown>,
  options?: ParseOptions
): Promise<T> {
  const res = await fetch(`${API_BASE_URL}/api/data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...(data ?? {}) }),
  })
  return parseResponse<T>(res, options)
}

/** GET /api/data — все данные пользователя */
export async function apiGet<T = Record<string, unknown>>(): Promise<T> {
  const res = await fetch(`${API_BASE_URL}/api/data`)
  return parseResponse<T>(res)
}
