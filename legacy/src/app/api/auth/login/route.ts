import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  attachSessionCookie,
  createSession,
  getClientKey,
  hashPassword,
  HttpError,
  isLegacyHash,
  loginLimiter,
  toSessionUser,
  verifyPassword,
} from '@/lib/finance/auth';
import { maintenanceGuard } from '@/lib/finance/backups/maintenance';

/** POST /api/auth/login — войти { name, password }, ставит cookie сессии. */
export async function POST(request: NextRequest) {
  // Во время восстановления из копии вход недоступен
  const maintenance = maintenanceGuard();
  if (maintenance) {
    return maintenance;
  }
  try {
    const clientKey = getClientKey(request);
    if (loginLimiter.isBlocked(clientKey)) {
      return NextResponse.json(
        { error: 'Слишком много попыток. Попробуйте позже' },
        { status: 429 },
      );
    }

    const body = await request.json().catch(() => null) as { name?: unknown; password?: unknown } | null;
    if (!body || typeof body.name !== 'string' || typeof body.password !== 'string' || !body.name.trim() || !body.password) {
      return NextResponse.json({ error: 'Укажите имя и пароль' }, { status: 400 });
    }

    const user = await db.user.findUnique({ where: { name: body.name.trim() } });
    const ok = user ? await verifyPassword(body.password, user.passwordHash) : false;
    if (!user || !ok) {
      // One message for both a wrong name and a wrong password
      loginLimiter.record(clientKey);
      return NextResponse.json({ error: 'Неверное имя или пароль' }, { status: 401 });
    }

    // The migrated password still uses the legacy format: rehash it now
    if (isLegacyHash(user.passwordHash)) {
      await db.user.update({
        where: { id: user.id },
        data: { passwordHash: await hashPassword(body.password) },
      });
    }

    loginLimiter.reset(clientKey);
    const { token } = await createSession(user.id);
    const response = NextResponse.json({ user: toSessionUser(user) });
    attachSessionCookie(response, request, token);
    return response;
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('POST /api/auth/login error:', error);
    return NextResponse.json({ error: 'Не удалось выполнить вход' }, { status: 500 });
  }
}
