import type { Snapshot, Kind, TemplateConfig } from '@/types/domain';
import { pageMargin } from './pagination';
import { money, dateText, amountInWords } from './format';
import { renderSrkQuotation, srkQuotationCSS, srkInvoiceCSS } from './srk-quotation';
import { labels } from '@/config/defaults';
import { renderSrkForm22, srkForm22CSS } from './srk-form22';
export const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
export function bind(
  text: string,
  snapshot: Snapshot,
  doc: { number: string | null; date: string; dueDate: string | null },
) {
  const roots: Record<string, unknown> = {
    company: snapshot.company,
    customer: snapshot.data.customer,
    document: {
      number: doc.number ?? '—',
      date: dateText(doc.date, snapshot.formatting),
      dueDate: dateText(doc.dueDate, snapshot.formatting),
      validUntil: dateText(doc.dueDate, snapshot.formatting),
      reference: snapshot.data.reference,
    },
    vehicle: snapshot.data.vehicle,
    customFields: snapshot.data.customFields,
  };
  return text.replace(/{{\s*([\w.]+)\s*}}/g, (_, path: string) => {
    const [root, key] = path.split('.');
    const source = roots[root];
    return source && typeof source === 'object' && key in source
      ? String((source as Record<string, unknown>)[key] ?? '')
      : '';
  });
}
export const documentCSS = `*{box-sizing:border-box}body{margin:0;background:#fff}.document-paper{background:#fff;color:#182333;line-height:1.5;overflow-wrap:anywhere}.document-paper h1{font-size:25px;letter-spacing:1px;margin:0 0 8px}.document-paper h2{font-size:18px;margin:0 0 6px}.document-paper h3{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#64748b;margin:0 0 8px}.document-paper p{margin:3px 0;white-space:pre-wrap}.doc-head{display:flex;justify-content:space-between;gap:20px}.doc-muted{color:#64748b}.doc-rule{border:0;border-top:1px solid #dce2e9;margin:18px 0}.doc-block{margin-bottom:18px}.document-paper table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:inherit}.document-paper th{padding:10px 7px;text-align:left;background:#f1f4f8;border-bottom:1px solid #dce2e9;font-size:.9em}.document-paper td{padding:10px 7px;border-bottom:1px solid #e6eaf0;vertical-align:top}.document-paper th:not(:first-child),.document-paper td:not(:first-child){text-align:right}.document-paper th:first-child{width:38%}.doc-summary{margin-left:auto;width:55%}.doc-summary div{display:flex;justify-content:space-between;padding:4px 0}.doc-grand{font-size:17px;font-weight:bold;border-top:2px solid;margin-top:7px;padding-top:10px!important}.doc-kv{display:grid;grid-template-columns:1fr 1fr;gap:10px 30px}.doc-kv span{color:#64748b}.doc-footer{margin-top:28px;text-align:center;color:#64748b;font-size:.9em}.doc-watermark{border:1px solid #bd7640;background:#fff9ef;color:#935b29;padding:8px 12px;margin-bottom:20px;font-weight:bold}.doc-pagebreak{break-before:page}.doc-signature{text-align:right;margin-top:45px;break-inside:avoid}.document-paper thead{display:table-header-group}.document-paper tr{break-inside:avoid}.doc-block[data-type=items]{break-inside:auto}@media print{.document-paper{width:auto!important;min-height:0!important;padding:0!important;box-shadow:none!important}.doc-pagebreak{break-before:page}.doc-block{break-inside:avoid}.doc-block[data-type=items]{break-inside:auto}}`;
export function renderDocument(
  doc: { number: string | null; date: string; dueDate: string | null; status: string; kind: Kind },
  snapshot: Snapshot,
) {
  if (doc.kind === 'FORM22' && snapshot.template.layout === 'SRK_FORM22A')
    return renderSrkForm22(doc, snapshot, escapeHtml);
  if (
    (doc.kind === 'QUOTATION' && snapshot.template.layout === 'SRK_QUOTATION') ||
    (doc.kind === 'INVOICE' && snapshot.template.layout === 'SRK_INVOICE')
  )
    return renderSrkQuotation(doc, snapshot, escapeHtml);
  const { data, company, template: config, totals } = snapshot;
  const nonGST = data.gstMode === 'NON_GST';
  const e = escapeHtml;
  const cash = (v: string) => e(money(v, data.currency, snapshot.formatting));
  const kv = (object: Record<string, unknown>) =>
    `<div class="doc-kv">${Object.entries(object)
      .filter(([k]) => !['id', 'qrData', 'active', 'isDefault'].includes(k))
      .filter(([, v]) => v !== '' && v !== null && v !== undefined)
      .map(
        ([k, v]) =>
          `<p><span>${e(k.replace(/([A-Z])/g, ' $1'))}</span><br/><strong>${e(v)}</strong></p>`,
      )
      .join('')}</div>`;
  const contents: Record<string, () => string> = {
    company: () =>
      `<div class="doc-head"><div>${company.logoData?.startsWith('data:image/') ? `<img alt="Company logo" src="${e(company.logoData)}" style="max-width:130px;max-height:60px;margin-bottom:10px"/>` : ''}<h2 style="color:${e(config.accent)}">${e(company.name)}</h2><p>${e(company.legalName)}</p><p>${e(company.billingAddress)}</p><p>${e(company.phone)}${company.email ? ' · ' + e(company.email) : ''}</p></div><div style="text-align:right"><p>${company.gstin ? 'GSTIN: ' + e(company.gstin) : ''}</p><p>${company.pan ? 'PAN: ' + e(company.pan) : ''}</p></div></div><hr class="doc-rule"/>`,
    title: () =>
      `<div class="doc-head"><h1 style="color:${e(config.accent)}">${e(doc.kind === 'INVOICE' ? (nonGST ? 'Non-GST Invoice' : data.invoiceType) : labels[doc.kind])}</h1><div style="text-align:right"><strong>${e(doc.number ?? '—')}</strong><p class="doc-muted">${e(data.reference)}</p></div></div>`,
    dates: () =>
      kv({
        'Document date': dateText(doc.date, snapshot.formatting),
        [doc.kind === 'QUOTATION' ? 'Valid until' : 'Due date']: doc.dueDate
          ? dateText(doc.dueDate, snapshot.formatting)
          : '',
        ...(data.poNumber ? { 'Purchase order': data.poNumber } : {}),
        'Place of supply': data.placeOfSupply,
      }),
    customer: () =>
      `<h3>Bill to</h3><strong>${e(data.customer.name)}</strong><p>${e(data.customer.companyName)}</p><p>${e(data.customer.billingAddress)}</p><p>${e(data.customer.phone)}</p><p>${data.customer.gstin ? 'GSTIN: ' + e(data.customer.gstin) : ''}</p>${data.subject ? `<p><strong>${e(data.subject)}</strong></p>` : ''}`,
    shipping: () => `<h3>Ship to</h3><p>${e(data.customer.shippingAddress)}</p>`,
    items: () => {
      const columns = (
        config.blocks.find((b) => b.type === 'items')?.columns ?? [
          'name',
          'hsn',
          'quantity',
          'price',
          'tax',
          'total',
        ]
      ).filter((column) => !nonGST || !['tax', 'hsn'].includes(column));
      const label: Record<string, string> = {
        name: 'Item / Description',
        hsn: 'HSN/SAC',
        quantity: 'Qty',
        price: 'Rate',
        tax: 'Tax',
        total: 'Amount',
      };
      return `<table><thead><tr>${columns.map((c) => `<th>${e(label[c])}</th>`).join('')}</tr></thead><tbody>${data.items
        .map((item, i) => {
          const values: Record<string, string> = {
            name: `<strong>${e(item.name)}</strong><p class="doc-muted">${e(item.description)}</p>`,
            hsn: e(item.hsn),
            quantity: e(item.quantity) + ' ' + e(item.unit),
            price: cash(item.price),
            tax: cash(totals.lines[i]?.tax ?? '0'),
            total: cash(totals.lines[i]?.total ?? '0'),
          };
          return `<tr>${columns.map((c) => `<td>${values[c] ?? ''}</td>`).join('')}</tr>`;
        })
        .join('')}</tbody></table>`;
    },
    totals: () =>
      `<div class="doc-summary">${[
        ['Subtotal', totals.gross],
        ['Item discount', totals.itemDiscount],
        ['Document discount', totals.invoiceDiscount],
        [nonGST ? 'Net amount' : 'Taxable amount', totals.taxable],
        ['Charges', totals.charges],
        ['CGST', totals.cgst],
        ['SGST', totals.sgst],
        ['IGST', totals.igst],
        ['Cess', totals.cess],
        ['Round off', totals.roundOff],
      ]
        .filter(
          ([label, v], i) =>
            (!nonGST || !['CGST', 'SGST', 'IGST', 'Cess'].includes(label)) &&
            (Number(v) !== 0 || i === 0 || i === 3),
        )
        .map(([l, v]) => `<div><span>${e(l)}</span><span>${cash(v)}</span></div>`)
        .join(
          '',
        )}<div class="doc-grand" style="border-color:${e(config.accent)}"><span>Total</span><span>${cash(totals.total)}</span></div></div>${!nonGST && data.reverseCharge ? '<p>Tax payable under reverse charge.</p>' : ''}${nonGST ? '<p class="doc-muted">Non-GST invoice · No GST charged.</p>' : ''}`,
    words: () =>
      `<p class="doc-muted">Amount in words</p><p><strong>${e(amountInWords(totals.total, data.currency))}</strong></p>`,
    bank: () =>
      snapshot.bank
        ? `<h3>Payment details</h3>${kv(snapshot.bank)}${typeof snapshot.bank.qrData === 'string' && snapshot.bank.qrData.startsWith('data:image/png;base64,') ? `<img src="${e(snapshot.bank.qrData)}" alt="UPI payment QR" width="100"/>` : ''}`
        : '',
    terms: () =>
      `<h3>Terms & conditions</h3><p>${e(data.terms)}</p><p>${e(data.paymentTerms)}</p><p>${e(data.deliveryTerms)}</p><p>${e(data.warranty)}</p>`,
    notes: () => `<h3>Notes</h3><p>${e(data.notes)}</p>`,
    signature: () =>
      `<div class="doc-signature"><p>For ${e(company.name)}</p>${company.signatureData?.startsWith('data:image/') ? `<img alt="Authorized signature" src="${e(company.signatureData)}" style="max-width:150px;max-height:70px"/>` : '<div style="height:40px"></div>'}${company.sealData?.startsWith('data:image/') ? `<img alt="Company seal" src="${e(company.sealData)}" style="max-width:80px;max-height:80px"/>` : ''}<strong>${e(data.manufacturer.signatory || 'Authorized signatory')}</strong></div>`,
    vehicle: () => `<h3>Vehicle details</h3>${kv(data.vehicle)}`,
    manufacturer: () => `<h3>Manufacturer</h3>${kv(data.manufacturer)}`,
    customFields: () => kv(data.customFields),
    divider: () => '<hr class="doc-rule"/>',
    spacer: () => '<div style="height:24px"></div>',
    pagebreak: () => '<div class="doc-pagebreak"></div>',
  };
  return `<article class="document-paper" style="font-family:'${e(config.font)}',sans-serif;font-size:${config.fontSize}pt;padding:${config.margin}mm;min-height:${config.paper === 'A4' ? '297mm' : 'auto'};">${doc.kind === 'FORM22' && doc.status !== 'ISSUED' ? '<div class="doc-watermark">Vehicle information worksheet. Not a statutory certificate.</div>' : ''}${doc.status === 'CANCELLED' ? '<div class="doc-watermark">CANCELLED</div>' : ''}${config.blocks
    .filter((b) => !b.hidden)
    .map(
      (b) =>
        `<section class="doc-block" data-type="${e(b.type)}" style="${b.color ? 'color:' + e(b.color) + ';' : ''}${b.background ? 'background:' + e(b.background) + ';' : ''}${b.fontSize ? 'font-size:' + b.fontSize + 'pt;' : ''}text-align:${e(b.align ?? 'left')};padding:${b.padding ?? 0}px">${b.type === 'text' ? `<p>${e(bind(b.text ?? '', snapshot, doc).replace('Draft vehicle information worksheet.', 'Vehicle information worksheet.'))}</p>` : (contents[b.type]?.() ?? '')}</section>`,
    )
    .join('')}<footer class="doc-footer">${e(config.footer)}</footer></article>`;
}
export const templateCSS = (config: TemplateConfig) =>
  documentCSS +
  (['SRK_QUOTATION', 'SRK_INVOICE'].includes(config.layout ?? '') ? srkQuotationCSS : '') +
  (config.layout === 'SRK_INVOICE' ? srkInvoiceCSS : '') +
  (config.layout === 'SRK_FORM22A' ? srkForm22CSS : '');
export function htmlDocument(content: string, config: TemplateConfig) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>Document</title><style>${templateCSS(config)}@page{size:${config.paper} ${config.landscape ? 'landscape' : 'portrait'};margin:${pageMargin(config)}}</style></head><body>${content}</body></html>`;
}
