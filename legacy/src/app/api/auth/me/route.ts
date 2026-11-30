import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/finance/auth';
import { maintenanceGuard } from '@/lib/finance/backups/maintenance';

/** GET /api/auth/me — данные вошедшего пользователя, без сессии — 401. */
export async function GET(request: NextRequest) {
  // Во время восстановления из копии маршрут отвечает 503
  const maintenance = maintenanceGuard();
  if (maintenance) {
    return maintenance;
  }
  try {
    const user = await getSessionUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Требуется вход' }, { status: 401 });
    }
    return NextResponse.json({ user });
  } catch (error) {
    console.error('GET /api/auth/me error:', error);
    return NextResponse.json({ error: 'Ошибка при получении данных пользователя' }, { status: 500 });
  }
}
