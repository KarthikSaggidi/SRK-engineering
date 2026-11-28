import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { db, json, transaction } from '@/lib/db';
import { partySchema, passwordSchema, userSchema } from '@/schemas';
import { audit, found, pageParams, type Actor } from './shared';
import { AppError } from '@/lib/errors';
import { hash } from 'bcryptjs';
import { can, rolePermissions } from '@/lib/permissions';
const productSchema = z.object({
  name: z.string().min(1).max(300),
  sku: z.string().min(1).max(100),
  price: z.string().regex(/^\d+(\.\d{1,2})?$/),
  taxRate: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/)
    .refine((v) => Number(v) <= 100),
  description: z.string().max(10000),
  hsn: z.string().max(20),
  unit: z.string().max(20),
  inclusive: z.boolean().optional(),
  active: z.boolean().optional(),
});
export async function listMaster(type: string, url: URL) {
  const { skip, limit, page } = pageParams(url),
    q = url.searchParams.get('q') ?? '';
  const where = {
    ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}),
    ...(url.searchParams.get('active') === 'true' ? { active: true } : {}),
  };
  const [records, count] =
    type === 'customers'
      ? await Promise.all([
          db.customer.findMany({ where, skip, take: limit, orderBy: { name: 'asc' } }),
          db.customer.count({ where }),
        ])
      : await Promise.all([
          db.product.findMany({ where, skip, take: limit, orderBy: { name: 'asc' } }),
          db.product.count({ where }),
        ]);
  return { records, count, page, limit };
}
export async function saveMaster(
  type: string,
  input: unknown,
  actor: Actor,
  id?: string,
  existingTx?: Prisma.TransactionClient,
) {
  const work = async (tx: Prisma.TransactionClient) => {
    let row;
    if (type === 'customers') {
      const v = partySchema.extend({ active: z.boolean().optional() }).parse(input);
      const data = {
        name: v.name,
        email: v.email ?? '',
        phone: v.phone ?? '',
        gstin: v.gstin ?? '',
        data: json(v),
        active: v.active ?? true,
      };
      row = id
        ? await tx.customer.update({ where: { id }, data })
        : await tx.customer.create({ data });
    } else {
      const v = productSchema.parse(input),
        data = { name: v.name, sku: v.sku, data: json(v), active: v.active ?? true };
      row = id
        ? await tx.product.update({ where: { id }, data })
        : await tx.product.create({ data });
    }
    await audit(tx, actor, id ? 'MASTER_UPDATED' : 'MASTER_CREATED', type, row.id);
    return row;
  };
  return existingTx ? work(existingTx) : transaction(work);
}
export async function archiveMaster(type: string, id: string, actor: Actor) {
  return transaction(async (tx) => {
    const row =
      type === 'customers'
        ? await tx.customer.update({ where: { id }, data: { active: false } })
        : await tx.product.update({ where: { id }, data: { active: false } });
    await audit(tx, actor, 'MASTER_ARCHIVED', type, id);
    return row;
  });
}
export async function saveUser(input: unknown, actor: Actor, id?: string) {
  const v = userSchema.parse(input);
  if (
    actor.role !== 'SUPER_ADMIN' &&
    (v.role === 'SUPER_ADMIN' ||
      v.permissions.some((p) => !can(actor, p)) ||
      rolePermissions[v.role].some((p) => !can(actor, p)))
  )
    throw new AppError('You cannot grant permissions beyond your own authority.', 403);
  if (id === actor.id && (!v.active || v.role !== 'SUPER_ADMIN'))
    throw new AppError('You cannot deactivate or demote your own account.');
  if (!id && !v.password) throw new AppError('A strong initial password is required.');
  const passwordHash = v.password ? await hash(passwordSchema.parse(v.password), 12) : undefined;
  return transaction(async (tx) => {
    if (id) {
      const old = found(await tx.user.findUnique({ where: { id } }));
      if (old.role === 'SUPER_ADMIN' && old.active && (!v.active || v.role !== 'SUPER_ADMIN')) {
        const count = await tx.user.count({ where: { role: 'SUPER_ADMIN', active: true } });
        if (count <= 1) throw new AppError('At least one active Super Admin is required.');
      }
    }
    const { password: _, ...publicData } = v;
    void _;
    const data = { ...publicData, email: v.email.toLowerCase(), passwordHash };
    const user = id
      ? await tx.user.update({ where: { id }, data: { ...data, sessionVersion: { increment: 1 } } })
      : await tx.user.create({ data: { ...data, passwordHash: passwordHash! } });
    await audit(tx, actor, 'USER_UPDATED', 'User', user.id, {
      role: v.role,
      active: v.active,
      permissions: v.permissions,
    });
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      active: user.active,
      permissions: user.permissions,
    };
  });
}
