import { z } from 'zod';
import { json, transaction } from '@/lib/db';
import { templateSchema, templateConfigSchema } from '@/schemas';
import { AppError } from '@/lib/errors';
import { can } from '@/lib/permissions';
import { audit, found, notify, type Actor } from './shared';
export async function saveTemplate(input: unknown, actor: Actor, id?: string) {
  const value = templateSchema.parse(input);
  if (value.config.layout === 'SRK_QUOTATION' && value.kind !== 'QUOTATION')
    throw new AppError('This reference layout is for quotations only.');
  if (value.config.layout === 'SRK_INVOICE' && value.kind !== 'INVOICE')
    throw new AppError('This reference layout is for invoices only.');
  if (value.config.layout === 'SRK_FORM22A' && value.kind !== 'FORM22')
    throw new AppError('This reference layout is for Form 22 A only.');
  return transaction(async (tx) => {
    const old = id ? found(await tx.template.findUnique({ where: { id } })) : null;
    if (old?.verified)
      throw new AppError(
        'Verified statutory templates are locked. Duplicate to create a new unverified template.',
      );
    if (old && old.version !== value.version)
      throw new AppError('Template changed. Reload before saving.', 409);
    if (old && old.kind !== value.kind)
      throw new AppError('The template document type cannot be changed.');
    const row = old
      ? await tx.template.update({
          where: { id, version: old.version },
          data: {
            name: value.name,
            config: json(value.config),
            status: 'DRAFT',
            isDefault: false,
            version: { increment: 1 },
          },
        })
      : await tx.template.create({
          data: { name: value.name, kind: value.kind, config: json(value.config) },
        });
    await audit(tx, actor, 'TEMPLATE_SAVED', 'TEMPLATE', row.id, { version: row.version });
    return row;
  });
}
export async function templateAction(
  id: string,
  action: string,
  input: Record<string, unknown>,
  actor: Actor,
) {
  return transaction(async (tx) => {
    const template = found(await tx.template.findUnique({ where: { id } }), 'Template');
    if (action === 'publish') {
      const config = templateConfigSchema.parse(template.config);
      const types = new Set<string>(config.blocks.filter((b) => !b.hidden).map((b) => b.type));
      for (const required of template.kind === 'FORM22'
        ? ['title', 'vehicle', 'manufacturer', 'signature']
        : ['company', 'title', 'customer', 'items', 'totals'])
        if (!types.has(required)) throw new AppError(`The ${required} block is required.`);
      const table = config.blocks.find((b) => b.type === 'items' && !b.hidden);
      if (table?.columns && (!table.columns.includes('name') || !table.columns.includes('total')))
        throw new AppError('Item name and total columns are mandatory.');
      await tx.templateVersion.upsert({
        where: { templateId_version: { templateId: id, version: template.version } },
        create: { templateId: id, version: template.version, config: json(config) },
        update: {},
      });
      const result = await tx.template.update({ where: { id }, data: { status: 'PUBLISHED' } });
      await audit(tx, actor, 'TEMPLATE_PUBLISHED', 'TEMPLATE', id, { version: template.version });
      await notify(
        tx,
        `template:${id}:${template.version}`,
        `${template.name} published`,
        '/settings/templates',
      );
      return result;
    }
    if (action === 'default') {
      if (template.status !== 'PUBLISHED')
        throw new AppError('Publish the template before making it default.');
      await tx.template.updateMany({
        where: { kind: template.kind, isDefault: true },
        data: { isDefault: false },
      });
      const result = await tx.template.update({ where: { id }, data: { isDefault: true } });
      await audit(tx, actor, 'TEMPLATE_DEFAULT_CHANGED', 'TEMPLATE', id);
      return result;
    }
    if (action === 'duplicate') {
      const result = await tx.template.create({
        data: { name: template.name + ' (copy)', kind: template.kind, config: template.config! },
      });
      await audit(tx, actor, 'TEMPLATE_DUPLICATED', 'TEMPLATE', result.id, { source: id });
      return result;
    }
    if (action === 'archive') {
      const result = await tx.template.update({
        where: { id },
        data: { status: 'ARCHIVED', isDefault: false },
      });
      await audit(tx, actor, 'TEMPLATE_ARCHIVED', 'TEMPLATE', id);
      return result;
    }
    if (action === 'restore') {
      if (template.verified) throw new AppError('Verified statutory templates are locked.');
      const version = found(
        await tx.templateVersion.findUnique({
          where: { templateId_version: { templateId: id, version: Number(input.version) } },
        }),
      );
      const result = await tx.template.update({
        where: { id },
        data: {
          config: version.config!,
          version: { increment: 1 },
          status: 'DRAFT',
          isDefault: false,
        },
      });
      await audit(tx, actor, 'TEMPLATE_RESTORED', 'TEMPLATE', id, {
        restoredVersion: input.version,
      });
      return result;
    }
    if (action === 'verify') {
      if (actor.role !== 'SUPER_ADMIN' || !can(actor, 'form22.issue'))
        throw new AppError('Super Admin with Form 22 authorization is required.', 403);
      if (template.kind !== 'FORM22' || template.status !== 'PUBLISHED')
        throw new AppError('Publish a Form 22 template first.');
      const verification = z
        .object({
          source: z
            .url()
            .refine(
              (v) => new URL(v).hostname.endsWith('.gov.in'),
              'Use an official government source',
            ),
          authorizationReference: z.string().min(10),
          reviewer: z.string().min(3),
          layoutHash: z.string().regex(/^[a-f0-9]{64}$/),
          declarationsApproved: z.literal(true),
        })
        .parse(input);
      const { createHash } = await import('node:crypto');
      const hash = createHash('sha256').update(JSON.stringify(template.config)).digest('hex');
      if (hash !== verification.layoutHash)
        throw new AppError('Reviewed layout hash does not match this template.');
      const result = await tx.template.update({
        where: { id },
        data: {
          verified: true,
          verification: json({
            ...verification,
            verifiedAt: new Date().toISOString(),
            verifiedBy: actor.id,
          }),
        },
      });
      await audit(tx, actor, 'FORM22_TEMPLATE_VERIFIED', 'TEMPLATE', id, verification);
      return result;
    }
    throw new AppError('Unknown template action.', 404);
  });
}
