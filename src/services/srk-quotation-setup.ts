import { json, transaction } from '@/lib/db';
import {
  srkQuotationId,
  srkQuotationTemplate,
  srkInvoiceTemplate,
  srkInvoiceId,
  srkBusiness,
} from '@/config/srk-quotation';
import { templateConfigSchema } from '@/schemas';
import { srkForm22Id, srkForm22Template } from '@/config/srk-form22';
import { audit, business, type Actor } from './shared';
export function installSrkQuotation(actor: Actor, makeDefault = true) {
  return installSrkReference(actor, 'QUOTATION', makeDefault);
}
export function installSrkInvoice(actor: Actor, makeDefault = true) {
  return installSrkReference(actor, 'INVOICE', makeDefault);
}
export function installSrkForm22(actor: Actor, makeDefault = true) {
  return installSrkReference(actor, 'FORM22', makeDefault);
}
async function installSrkReference(
  actor: Actor,
  kind: 'INVOICE' | 'QUOTATION' | 'FORM22',
  makeDefault: boolean,
) {
  const templateId =
    kind === 'INVOICE' ? srkInvoiceId : kind === 'FORM22' ? srkForm22Id : srkQuotationId;
  const config = templateConfigSchema.parse(
    kind === 'INVOICE'
      ? srkInvoiceTemplate()
      : kind === 'FORM22'
        ? srkForm22Template()
        : srkQuotationTemplate(),
  );
  return transaction(async (tx) => {
    const existing = await tx.template.findUnique({ where: { id: templateId } });
    if (!existing) {
      await tx.template.create({
        data: {
          id: templateId,
          name: `SRK Engineering Works · Reference ${kind === 'INVOICE' ? 'invoice' : kind === 'FORM22' ? 'Form 22 A' : 'quotation'}`,
          kind,
          status: 'PUBLISHED',
          config: json(config),
          versions: { create: { version: 1, config: json(config) } },
        },
      });
      await audit(tx, actor, 'TEMPLATE_INSTALLED', 'TEMPLATE', templateId);
    }
    if (makeDefault) {
      await tx.template.updateMany({
        where: { kind, isDefault: true },
        data: { isDefault: false },
      });
      await tx.template.update({ where: { id: templateId }, data: { isDefault: true } });
      await audit(tx, actor, 'TEMPLATE_DEFAULT_CHANGED', 'TEMPLATE', templateId);
    }
    const current = await business(tx);
    const matchingBusiness =
      !current.name ||
      current.name === 'Your business' ||
      current.name.trim().toUpperCase() === srkBusiness.name;
    const filled: string[] = [];
    if (matchingBusiness) {
      const next = { ...current };
      for (const field of [
        'name',
        'legalName',
        'gstin',
        'phone',
        'state',
        'billingAddress',
      ] as const) {
        if (!next[field]?.trim() || (field === 'name' && next[field] === 'Your business')) {
          next[field] = srkBusiness[field] ?? '';
          filled.push(field);
        }
      }
      if (filled.length) {
        await tx.setting.upsert({
          where: { key: 'business' },
          create: { key: 'business', value: json(next) },
          update: { value: json(next) },
        });
        await audit(tx, actor, 'BUSINESS_REFERENCE_FIELDS_FILLED', 'Setting', 'business', {
          fields: filled,
        });
      }
    }
    return { templateId, filledFields: filled };
  });
}
