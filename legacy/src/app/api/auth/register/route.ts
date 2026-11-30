import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { generateId } from '@/lib/finance/db-utils';
import {
  attachSessionCookie,
  createSession,
  getClientKey,
  hashPassword,
  HttpError,
  registerLimiter,
  validateName,
  validatePassword,
} from '@/lib/finance/auth';
import { seedDefaultCategories } from '@/lib/finance/db-seed';
import { maintenanceGuard } from '@/lib/finance/backups/maintenance';

/** POST /api/auth/register — создать учётную запись { name, password }. */
export async function POST(request: NextRequest) {
  // Во время восстановления из копии регистрация недоступна
  const maintenance = maintenanceGuard();
  if (maintenance) {
    return maintenance;
  }
  try {
    const clientKey = getClientKey(request);
    if (registerLimiter.isBlocked(clientKey)) {
      return NextResponse.json(
        { error: 'Слишком много попыток. Попробуйте позже' },
        { status: 429 },
      );
    }
    registerLimiter.record(clientKey);

    const body = await request.json().catch(() => null) as { name?: unknown; password?: unknown } | null;
    if (!body) {
      return NextResponse.json({ error: 'Неверные данные запроса' }, { status: 400 });
    }

    const nameError = validateName(body.name);
    if (nameError) {
      return NextResponse.json({ error: nameError }, { status: 400 });
    }
    const passwordError = validatePassword(body.password);
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 });
    }

    const name = (body.name as string).trim();
    const password = body.password as string;

    // The first account ever created becomes the administrator
    const passwordHash = await hashPassword(password);
    const user = await db.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { name } });
      if (existing) {
        throw new HttpError(409, 'Это имя уже занято');
      }
      const role = (await tx.user.count()) === 0 ? 'admin' : 'user';
      const created = await tx.user.create({
        data: { id: generateId('user'), name, passwordHash, role },
      });
      // Every user gets their own copy of the default categories on registration
      await seedDefaultCategories(created.id, tx);
      return created;
    });

    const { token } = await createSession(user.id);
    const response = NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        onboardingCompleted: user.onboardingCompleted,
        createdAt: user.createdAt.toISOString(),
      },
    });
    attachSessionCookie(response, request, token);
    return response;
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('POST /api/auth/register error:', error);
    return NextResponse.json({ error: 'Не удалось создать учётную запись' }, { status: 500 });
  }
}
