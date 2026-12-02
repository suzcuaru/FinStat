/**
 * Режим обслуживания на время восстановления: все запросы к `/api/**`, кроме
 * самого восстановления и `getAuth`, получают 503 с сообщением из контракта.
 *
 * Состояние — в памяти процесса сервера (standalone-сборка работает одним
 * процессом Node). Восстановление выполняется в этом же процессе, поэтому
 * глобальной переменной достаточно.
 */
import { NextResponse } from 'next/server';

export const MAINTENANCE_MESSAGE = 'Идёт восстановление из резервной копии';

interface MaintenanceGlobal {
  __finflowMaintenance?: { active: boolean };
}

const globalRef = globalThis as MaintenanceGlobal;

export function isMaintenanceActive(): boolean {
  return globalRef.__finflowMaintenance?.active === true;
}

export function setMaintenance(active: boolean): void {
  globalRef.__finflowMaintenance = { active };
}

export function maintenanceResponse(): NextResponse {
  return NextResponse.json({ error: MAINTENANCE_MESSAGE }, { status: 503 });
}

/**
 * Заглушка для маршрутов `/api/**`: NextResponse 503 в режиме обслуживания,
 * иначе null (запрос обрабатывается как обычно).
 */
export function maintenanceGuard(): NextResponse | null {
  return isMaintenanceActive() ? maintenanceResponse() : null;
}
