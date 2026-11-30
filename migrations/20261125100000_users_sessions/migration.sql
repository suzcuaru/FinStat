-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'user',
    "onboardingCompleted" BOOLEAN NOT NULL DEFAULT false,
    "aiEnabled" BOOLEAN NOT NULL DEFAULT false,
    "transactionPeriod" TEXT NOT NULL DEFAULT 'this-month',
    "aiProviders" TEXT NOT NULL DEFAULT '[]',
    "activeAiProvider" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "User_name_key" ON "User"("name");

-- Data migration: the single Auth row becomes the owner user.
-- The old password keeps working under the legacy format ("legacy$" prefix);
-- the first successful login replaces it with a scrypt hash.
-- An empty passwordHash yields "legacy$*": "*" never appears in base64, so no
-- password can match it and signing in without a password is impossible.
INSERT INTO "User" (
    "id", "name", "passwordHash", "role", "onboardingCompleted",
    "aiEnabled", "transactionPeriod", "aiProviders", "activeAiProvider",
    "createdAt", "updatedAt"
)
SELECT
    'user-admin',
    CASE WHEN "userName" <> '' THEN "userName" ELSE 'admin' END,
    CASE WHEN "passwordHash" <> '' THEN 'legacy$' || "passwordHash" ELSE 'legacy$*' END,
    'admin',
    "onboardingCompleted",
    "aiEnabled",
    "transactionPeriod",
    "aiProviders",
    "activeAiProvider",
    CURRENT_TIMESTAMP,
    "updatedAt"
FROM "Auth";

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "Auth";
PRAGMA foreign_keys=on;
