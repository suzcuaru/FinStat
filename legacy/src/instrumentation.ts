/**
 * Хук Next.js: запуск планировщика резервных копий при старте сервера.
 *
 * Работает и в dev-режиме (`next dev`), и в standalone-сборке. Отключается
 * переменной окружения `FINFLOW_JOBS=0` — удобно в разработке и когда копиями
 * управляет отдельный процесс:
 *
 *   FINFLOW_JOBS=0 bun run dev
 *
 * Контейнер (Э3–Э4, раздел 1): FINFLOW_JOBS по умолчанию 1, планировщик живёт
 * внутри процесса сервера.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }
  if (process.env.FINFLOW_JOBS === '0') {
    console.log('instrumentation: планировщик резервных копий отключён (FINFLOW_JOBS=0)');
    return;
  }
  const { startScheduler } = await import('@/lib/finance/backups/scheduler');
  startScheduler();
}
