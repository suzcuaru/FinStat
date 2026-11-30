/**
 * Auth: password hashing, sessions and access rules for the multi-user login.
 *
 * Passwords are stored as scrypt hashes ("scrypt$N$r$p$<salt hex>$<hash hex>").
 * The pre-migration password survives in the "legacy$..." format and is replaced
 * by a scrypt hash on the first successful login (see verifyPassword / isLegacyHash).
 *
 * Sessions: the client keeps a random 32-byte token in an HttpOnly cookie; the
 * database stores only its SHA-256. Expired sessions are cleaned up on every login.
 */
import {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto';
import { promisify } from 'node:util';
import type { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';

type Tx = Prisma.TransactionClient | typeof db;

// ─── Password hashing ────────────────────────────────────────────────

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SALT_BYTES = 16;

const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;

/** Hash a password with scrypt: "scrypt$N$r$p$<salt hex>$<hash hex>". */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await scryptAsync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${key.toString('hex')}`;
}

/** The password was migrated from the old single-profile auth and still needs rehashing. */
export function isLegacyHash(stored: string): boolean {
  return stored.startsWith('legacy$');
}

/** Length-independent string comparison for secrets. */
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) {
    return false;
  }
  return timingSafeEqual(ab, bb);
}

/** Old format: "legacy$<base64 of the reversed password>". Never use for new hashes. */
function verifyLegacyPassword(password: string, stored: string): boolean {
  const expected = stored.slice('legacy$'.length);
  const actual = Buffer.from(password.split('').reverse().join('')).toString('base64');
  return safeEqual(actual, expected);
}

async function verifyScryptPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, nRaw, rRaw, pRaw, saltHex, keyHex] = parts;
  const n = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  // Hex parts must be non-empty, even-length and real hex: an empty Buffer would
  // otherwise "verify" against any password
  const hexOk = (value: string) => value.length > 0 && value.length % 2 === 0 && /^[0-9a-f]+$/i.test(value);
  if (!Number.isInteger(n) || n <= 0 || !Number.isInteger(r) || r <= 0 || !Number.isInteger(p) || p <= 0) {
    return false;
  }
  if (!hexOk(saltHex) || !hexOk(keyHex)) {
    return false;
  }
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(keyHex, 'hex');
    const key = await scryptAsync(password, salt, expected.length, { N: n, r, p });
    return key.length === expected.length && timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

/**
 * Check a password against a stored hash. Accepts both "scrypt$..." and the
 * legacy "legacy$..." format; the caller rehashes after a successful legacy
 * verification (see isLegacyHash).
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (isLegacyHash(stored)) {
    return verifyLegacyPassword(password, stored);
  }
  return verifyScryptPassword(password, stored);
}

// ─── Validation ──────────────────────────────────────────────────────

/** Returns an error text in Russian, or null when the name is valid. */
export function validateName(name: unknown): string | null {
  if (typeof name !== 'string') {
    return 'Имя обязательно';
  }
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 40) {
    return 'Имя должно содержать от 2 до 40 символов';
  }
  if (!/^[\p{L}\p{N}_-]+$/u.test(trimmed)) {
    return 'Имя может содержать только буквы, цифры, дефис и подчёркивание';
  }
  return null;
}

/** Returns an error text in Russian, or null when the password is valid. */
export function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string') {
    return 'Пароль обязателен';
  }
  if (password.length < 8) {
    return 'Пароль должен содержать не менее 8 символов';
  }
  if (password.length > 128) {
    return 'Пароль должен содержать не более 128 символов';
  }
  return null;
}

// ─── Rate limiting (pure, request-independent) ───────────────────────

/**
 * Counts attempts per key (client address) inside a sliding window.
 * Kept free of any request dependency so it can be unit-tested.
 */
export class RateLimiter {
  private readonly attempts = new Map<string, number[]>();

  constructor(private readonly limit: number, private readonly windowMs: number) {}

  /** Valid attempts recorded for the key within the window. */
  count(key: string, now: number = Date.now()): number {
    const fresh = (this.attempts.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (fresh.length === 0) {
      this.attempts.delete(key);
    } else {
      this.attempts.set(key, fresh);
    }
    return fresh.length;
  }

  /** TRUE when the key has already reached the limit and must get 429. */
  isBlocked(key: string, now: number = Date.now()): boolean {
    return this.count(key, now) >= this.limit;
  }

  record(key: string, now: number = Date.now()): void {
    const fresh = [...(this.attempts.get(key) ?? []).filter((t) => now - t < this.windowMs), now];
    this.attempts.set(key, fresh);
  }

  /** Clears the key's history (e.g. after a successful login). */
  reset(key: string): void {
    this.attempts.delete(key);
  }
}

/** Login: 10 failed attempts per 15 minutes per address, then 429. */
export const loginLimiter = new RateLimiter(10, 15 * 60 * 1000);
/** Registration: 20 attempts per hour per address, then 429. */
export const registerLimiter = new RateLimiter(20, 60 * 60 * 1000);

/**
 * Best-effort client address for the rate limiters.
 *
 * `X-Forwarded-For` is written by whoever sends the request, so it is trusted
 * only behind a proxy known to overwrite it (TRUST_PROXY=1, e.g. Caddy in
 * production). Without that flag every client shares one bucket: a stranger can
 * at worst lock the owner out of logging in for the window, never brute-force
 * around the limit.
 */
export function getClientKey(request: NextRequest): string {
  if (process.env.TRUST_PROXY === '1') {
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
      return forwarded.split(',')[0].trim();
    }
    return request.headers.get('x-real-ip') ?? 'local';
  }
  return 'local';
}

// ─── Errors for route handlers ───────────────────────────────────────

/** An error that maps directly to an HTTP response ({ error: message }). */
export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'HttpError';
  }
}

// ─── Sessions ────────────────────────────────────────────────────────

export const SESSION_COOKIE_NAME = 'finflow_session';
const SESSION_TOKEN_BYTES = 32;
export const SESSION_TTL_DAYS = 30;
const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;

/** The cookie holds the token; the database stores only its SHA-256. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Create a session for the user. Expired sessions are cleaned up here,
 * which happens on every login. Accepts a transaction client.
 */
export async function createSession(
  userId: string,
  client: Tx = db,
): Promise<{ token: string; expiresAt: Date }> {
  await client.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const token = randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await client.session.create({
    data: { id: hashSessionToken(token), userId, expiresAt },
  });
  return { token, expiresAt };
}

/** Delete the session behind a token (logout). */
export async function deleteSession(token: string, client: Tx = db): Promise<void> {
  await client.session.deleteMany({ where: { id: hashSessionToken(token) } });
}

// ─── Current user ────────────────────────────────────────────────────

export interface SessionUser {
  id: string;
  name: string;
  role: string;
  onboardingCompleted: boolean;
  createdAt: string;
}

/** Shape returned to the client: never includes passwordHash. */
export function toSessionUser(user: {
  id: string;
  name: string;
  role: string;
  onboardingCompleted: boolean;
  createdAt: Date | string;
}): SessionUser {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    onboardingCompleted: user.onboardingCompleted,
    createdAt: user.createdAt instanceof Date ? user.createdAt.toISOString() : new Date(user.createdAt).toISOString(),
  };
}

/** Resolve the signed-in user from the session cookie, or null. */
export async function getSessionUser(request: NextRequest): Promise<SessionUser | null> {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  const session = await db.session.findUnique({
    where: { id: hashSessionToken(token) },
    include: { user: true },
  });
  if (!session) {
    return null;
  }
  if (session.expiresAt.getTime() <= Date.now()) {
    await db.session.deleteMany({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  return toSessionUser(session.user);
}

/** Same as getSessionUser but throws 401 "Требуется вход" when there is no session. */
export async function requireSession(request: NextRequest): Promise<SessionUser> {
  const user = await getSessionUser(request);
  if (!user) {
    throw new HttpError(401, 'Требуется вход');
  }
  return user;
}

/** Throws 403 "Нужны права администратора" unless the user is an admin. */
export function requireAdmin(user: SessionUser): SessionUser {
  if (user.role !== 'admin') {
    throw new HttpError(403, 'Нужны права администратора');
  }
  return user;
}

// ─── Cookie helpers ──────────────────────────────────────────────────

function isSecureRequest(request: NextRequest): boolean {
  const proto = request.headers.get('x-forwarded-proto');
  if (proto) {
    return proto.split(',')[0].trim() === 'https';
  }
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Attach the session cookie: HttpOnly, SameSite=Lax, 30 days, secure over HTTPS only. */
export function attachSessionCookie(response: NextResponse, request: NextRequest, token: string): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

/** Drop the session cookie on logout. */
export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}
