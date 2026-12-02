/**
 * GET /api/backups/{backupId}/download — скачать локальный файл копии (только
 * администратор). Во время восстановления маршрут, как и остальные, отвечает 503.
 */
import { NextRequest, NextResponse } from 'next/server';
import { readFileSync } from 'node:fs';
import { requireAdmin, requireSession, HttpError } from '@/lib/finance/auth';
import { maintenanceGuard } from '@/lib/finance/backups/maintenance';
import { getBackupFilePath, getBackupEntry, BackupNotFoundError } from '@/lib/finance/backups/dump';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ backupId: string }> }
) {
  const maintenance = maintenanceGuard();
  if (maintenance) {
    return maintenance;
  }
  try {
    const sessionUser = await requireSession(request);
    requireAdmin(sessionUser);
    const { backupId } = await context.params;
    const entry = getBackupEntry(backupId);
    const filePath = getBackupFilePath(backupId);
    const body = readFileSync(filePath);
    return new NextResponse(new Uint8Array(body), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${entry.fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof BackupNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('GET /api/backups/[backupId]/download error:', error);
    return NextResponse.json({ error: 'Не удалось отдать файл копии' }, { status: 500 });
  }
}
