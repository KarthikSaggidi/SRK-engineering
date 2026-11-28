import type { Role } from '@/types/domain';
export const permissions = [
  'view',
  'create',
  'edit',
  'delete',
  'issue',
  'payments',
  'templates',
  'settings',
  'form22.issue',
  'users',
  'exports',
  'audit',
  'whatsapp',
  'whatsapp.manage',
] as const;
export type Permission = (typeof permissions)[number];
export const rolePermissions: Record<Role, readonly Permission[]> = {
  SUPER_ADMIN: permissions,
  ADMIN: permissions.filter((p) => p !== 'users' && p !== 'form22.issue'),
  ACCOUNTANT: ['view', 'create', 'edit', 'issue', 'payments', 'exports', 'whatsapp'],
  VIEWER: ['view'],
};
export function can(user: { role: string; permissions?: string[] }, permission: Permission) {
  return (
    (rolePermissions[user.role as Role] ?? []).includes(permission) ||
    (user.permissions ?? []).includes(permission)
  );
}
