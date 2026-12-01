-- Синхронизация и черновики чеков. Основание: docs/02-data-model.md, раздел 4.

-- Очередь действий устройства, ждущих отправки на сервер (docs/05-sync.md).
CREATE TABLE "OutboxItem" (
    "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "OutboxItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "OutboxItem_userId_id_idx" ON "OutboxItem"("userId", "id");

-- Черновик распознанного чека (docs/08-receipts-qr-ocr.md).
CREATE TABLE "ReceiptDraft" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "userId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "qrPayload" TEXT,
    "fn" TEXT,
    "fd" INTEGER,
    "fp" INTEGER,
    "receiptDate" TEXT,
    "sumMinor" INTEGER,
    "merchant" TEXT,
    "items" TEXT NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "ReceiptDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ReceiptDraft_userId_fn_fd_fp_key" ON "ReceiptDraft"("userId", "fn", "fd", "fp");

-- Номер записи журнала в пределах пользователя — для инкрементальной выгрузки.
ALTER TABLE "Entry" ADD COLUMN "seq" INTEGER;
CREATE INDEX "Entry_userId_seq_idx" ON "Entry"("userId", "seq");

-- Ключ защиты от дублей (регулярные платежи, чеки).
ALTER TABLE "Transaction" ADD COLUMN "dedupeKey" TEXT;
CREATE UNIQUE INDEX "Transaction_userId_dedupeKey_key" ON "Transaction"("userId", "dedupeKey");

-- Какие настройки переносятся между устройствами, а какие остаются на устройстве.
ALTER TABLE "Setting" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'synced';

-- Состояние привязки устройства к серверу.
CREATE TABLE "SyncState" (
    "userId" TEXT PRIMARY KEY NOT NULL,
    "serverUrl" TEXT NOT NULL DEFAULT '',
    "cursor" INTEGER NOT NULL DEFAULT 0,
    "epoch" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "SyncState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
