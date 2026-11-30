/**
 * Pure rules for the administration actions in /api/data — no database access, so they
 * are unit-testable. The database layer only counts administrators and applies them.
 */

/** TRUE when this user is the only remaining administrator: role removal or account deletion must be refused. */
export function isLastAdmin(role: string, adminCount: number): boolean {
  return role === 'admin' && adminCount <= 1;
}

/** The only roles the API accepts. */
export function isValidRole(role: unknown): role is 'admin' | 'user' {
  return role === 'admin' || role === 'user';
}
