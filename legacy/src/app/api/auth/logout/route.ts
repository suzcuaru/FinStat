import { NextRequest, NextResponse } from 'next/server';
import {
  clearSessionCookie,
  deleteSession,
  SESSION_COOKIE_NAME,
} from '@/lib/finance/auth';
import { maintenanceGuard } from '@/lib/finance/backups/maintenance';

/** POST /api/auth/logout — завершить сессию и очистить cookie. */
export async function POST(request: NextRequest) {
  // Во время восстановления из копии маршрут отвечает 503
  const maintenance = maintenanceGuard();
  if (maintenance) {
    return maintenance;
  }
  try {
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      await deleteSession(token);
    }
    const response = NextResponse.json({ success: true });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    console.error('POST /api/auth/logout error:', error);
    return NextResponse.json({ error: 'Не удалось выйти из системы' }, { status: 500 });
  }
}
