import Decimal from 'decimal.js';
import { calculate } from './calculations';
import fonts from '@/assets/quotation-fonts/fonts.json';
import { money, amountInWords } from './format';
import type { Snapshot } from '@/types/domain';
export const srkQuotationCSS = `
@font-face{font-family:SRKCarlito;src:url('${fonts.carlito400}') format('woff2');font-weight:400;font-display:block}
@font-face{font-family:SRKCarlito;src:url('${fonts.carlito700}') format('woff2');font-weight:700;font-display:block}
@font-face{font-family:SRKTinos;src:url('${fonts.tinos700}') format('woff2');font-weight:700;font-display:block}
.srk-sheet{font-family:SRKCarlito,Arial,sans-serif!important;color:#000!important;font-size:12pt!important;line-height:14.64pt;position:relative;min-height:0!important;max-width:553.5pt}
.srk-sheet p{margin:0;white-space:pre-wrap}.srk-letterhead{height:127.1pt;position:relative;break-inside:avoid}.srk-gstin{position:absolute;top:6pt;left:9pt;font-size:9.95pt;font-weight:700}.srk-caption{position:absolute;top:6pt;left:218pt;font-size:9.95pt;font-weight:700;text-decoration:underline}.srk-phone{position:absolute;top:30.5pt;right:-3pt;font-size:9.95pt;font-weight:400}.srk-company{position:absolute;top:43pt;left:0;right:0;text-align:center;transform:translateX(11pt);font-family:SRKTinos,'Times New Roman',serif;font-size:24.95pt;line-height:30pt;font-weight:700}.srk-address{white-space:pre-wrap;position:absolute;top:74.5pt;left:0;right:0;transform:translateX(11pt);text-align:center;font-size:15.95pt;line-height:19.44pt;font-weight:700}
.srk-recipient{display:flex;min-height:104.1pt;border:1.44pt solid #000;font-weight:700;break-inside:avoid}.srk-to{width:52.66%;padding:2pt 4.6pt;white-space:pre-wrap}.srk-meta{width:47.34%;border-left:1.44pt solid #000;padding:24pt 7pt;display:flex;gap:8pt;align-items:flex-start}.srk-number{font-size:12pt;line-height:17pt;flex:1;overflow-wrap:anywhere}.srk-date{font-size:11.05pt;line-height:17pt;white-space:nowrap;padding-right:30pt}
.srk-sheet .srk-table{border-collapse:collapse;table-layout:fixed;width:100%;font-size:12pt;font-weight:700;border:1.44pt solid #000;border-top:0}.srk-sheet .srk-table th{font-size:12pt;background:#fff;color:#000;border:1.44pt solid #000;border-top:0;height:45.45pt;padding:11.3pt 5pt 0;text-align:left;vertical-align:top;line-height:14.64pt}.srk-sheet .srk-table th:first-child{width:auto}.srk-sheet .srk-table th.description,.srk-sheet .srk-table th.amount{text-align:center}.srk-sheet .srk-table th.pa{text-align:center;vertical-align:bottom;padding-bottom:0}
.srk-sheet .srk-table td{border:0;border-left:1.44pt solid #000;border-right:1.44pt solid #000;padding:0 5pt;text-align:left;vertical-align:top;line-height:14.64pt}.srk-sheet .srk-table .job td{padding-top:14pt}.srk-sheet .srk-table .job td:nth-child(2){padding-left:10pt}.srk-sheet .srk-table .job .rate{text-align:right;padding-right:8pt}.srk-sheet .srk-table .job .quantity{text-align:center;padding-left:0;padding-right:0}.srk-sheet .srk-table .job .sn{text-align:center}.srk-sheet .srk-table .job .quantity,.srk-sheet .srk-table .job .rate,.srk-sheet .srk-table .job .rupees,.srk-sheet .srk-table .job .paise{padding-top:28.6pt}.srk-sheet .srk-table td.rupees{text-align:right;padding-right:10pt}.srk-sheet .srk-table td.paise{text-align:center;padding-left:0;padding-right:0}.srk-hsn{margin-top:14.6pt!important}.srk-sheet .srk-table td.tax-label{text-align:right;padding-right:18pt}.srk-sheet .srk-table .summary td{height:14.64pt}.srk-sheet .srk-table .grand td{height:18pt}.srk-sheet .srk-table .grand .rupees span,.srk-sheet .srk-table .grand .paise span{display:block;border-top:.6pt solid;border-bottom:.6pt solid;padding:2pt 0 1pt}.srk-sheet .srk-table .words td{height:58pt;padding-top:0}.srk-sheet .srk-table .vehicle td{height:76pt;padding-top:0}.srk-sheet .srk-table .job{break-inside:auto}.srk-sheet .srk-table .summary,.srk-sheet .srk-table .grand,.srk-sheet .srk-table .words,.srk-sheet .srk-table .vehicle{break-inside:avoid}
.srk-footer{display:grid;grid-template-columns:minmax(0,1fr) 38%;gap:12pt;font-weight:400;padding:6pt 0 0;min-height:92pt;break-inside:avoid;font-size:10pt;line-height:12pt}.srk-terms{white-space:pre-wrap;overflow-wrap:break-word}.srk-signature{text-align:right;display:flex;flex-direction:column;align-items:flex-end;min-width:0}.srk-signature strong{font-size:12pt}.srk-authorized{margin-top:auto;padding-top:15pt}.srk-cancelled{position:absolute;top:-13pt;right:0;font-size:8pt;line-height:9pt;color:#9a3412;letter-spacing:1pt}.srk-signature-image{display:block;max-width:110pt;max-height:35pt;margin:5pt 0 0 auto}

`;
export const srkInvoiceCSS = `
@font-face{font-family:SRKTinos;src:url('${fonts.tinos400}') format('woff2');font-weight:400;font-display:block}
.srk-invoice.srk-sheet{font-family:SRKTinos,'Times New Roman',serif!important;font-size:12.5pt!important;line-height:14pt;max-width:540pt}
.srk-invoice .srk-letterhead{height:111pt}.srk-invoice .srk-gstin{top:-13.2pt;left:0;font-size:12.5pt;line-height:14pt}.srk-invoice .srk-caption{top:-13.2pt;left:281.8pt;font-size:12.5pt;line-height:14pt;white-space:nowrap}.srk-invoice .srk-phone{top:14.5pt;right:-8.5pt;font-size:12pt;line-height:14pt}.srk-invoice .srk-company{top:28.5pt;transform:translateX(10pt)}.srk-invoice .srk-address{top:58pt;line-height:19pt;font-size:16pt;transform:translateX(10pt)}.srk-invoice-dot{position:absolute;top:100pt;left:50%;transform:translateX(10pt);font-size:12pt;line-height:12pt}
.srk-invoice .srk-recipient{min-height:143pt;border-width:1pt}.srk-invoice .srk-to{width:57.78%;padding:0 1pt;font-size:12.5pt;line-height:14pt}.srk-invoice .srk-customer-gstin{margin-top:14pt!important}.srk-invoice .srk-meta{width:42.22%;border-left-width:1pt;padding:13pt 1.5pt;gap:6pt}.srk-invoice .srk-number{font-size:14pt;line-height:16pt}.srk-invoice .srk-date{font-size:11pt;line-height:16pt;padding-right:2pt}
.srk-invoice.srk-sheet .srk-table{font-size:12pt;border-width:1pt}.srk-invoice.srk-sheet .srk-table th{font-size:12pt;line-height:14pt;height:45pt;padding:14pt 1pt 0;border-width:1pt}.srk-invoice.srk-sheet .srk-table th:first-child{white-space:nowrap;padding-left:.5pt;padding-right:0}.srk-invoice.srk-sheet .srk-table td{line-height:14pt;border-left-width:1pt;border-right-width:1pt;padding-left:1.5pt;padding-right:1.5pt}.srk-invoice.srk-sheet .srk-table .job td{padding-top:15.5pt}.srk-invoice.srk-sheet .srk-table .job td:nth-child(2){padding-left:3pt}.srk-invoice.srk-sheet .srk-table .job .quantity,.srk-invoice.srk-sheet .srk-table .job .rate,.srk-invoice.srk-sheet .srk-table .job .rupees,.srk-invoice.srk-sheet .srk-table .job .paise{padding-top:28.6pt}.srk-invoice.srk-sheet .srk-table .job .rate{padding-right:8pt}.srk-invoice.srk-sheet .srk-table td.rupees{padding-right:10pt;font-variant-numeric:tabular-nums}.srk-invoice.srk-sheet .srk-table td.paise{padding-left:0;padding-right:0}.srk-invoice.srk-sheet .srk-table .summary td{height:14pt}.srk-invoice.srk-sheet .srk-table .grand td{height:19pt;line-height:14pt;vertical-align:middle}.srk-invoice.srk-sheet .srk-table .words td{height:56.75pt}.srk-invoice.srk-sheet .srk-table .vehicle td{height:104.3pt}.srk-invoice.srk-sheet .srk-table td.tax-label{padding-right:10pt}.srk-invoice.srk-sheet .srk-table tr[data-tax=SGST] td.tax-label{padding-right:10pt}.srk-invoice.srk-sheet .srk-table .grand .paise span,.srk-invoice.srk-sheet .srk-table .grand .rupees span{border-top:.75pt solid;border-bottom:.75pt solid;padding:1pt 0;line-height:14pt}.srk-invoice.srk-sheet .srk-table .words td.rupees{position:relative}.srk-invoice-total{position:absolute;left:1pt;right:14pt;top:14.5pt;text-align:right;padding-right:15pt;border-bottom:.8pt solid;line-height:14pt}
.srk-invoice .srk-footer{padding-top:6pt;min-height:92pt;font-size:10pt;line-height:12pt}.srk-invoice.srk-sheet .srk-table .vehicle td{height:80pt}

`;
export function renderSrkQuotation(
  doc: { number: string | null; date: string; status: string },
  snapshot: Snapshot,
  escape: (value: unknown) => string,
) {
  const e = escape,
    { data, company, totals } = snapshot;
  const invoice = snapshot.template.layout === 'SRK_INVOICE';
  const number = (value: string) =>
    money(value, data.currency, snapshot.formatting)
      .replace(/[^\d,.-]/g, '')
      .replace(/\.00$/, '');
  const parts = (value: string) => {
    const d = new Decimal(value);
    return {
      rupees: d.isNegative() && d.trunc().isZero() ? '-0' : number(d.trunc().toFixed(2)),
      paise: d.abs().toFixed(2).split('.')[1],
    };
  };
  const cells = (description: string, rate = '', amount?: string) => {
    const v = amount === undefined ? null : parts(amount);
    return `<td></td><td class="tax-label">${description}</td><td></td><td>${rate}</td><td class="rupees">${v ? e(v.rupees) : ''}</td><td class="paise">${v ? e(v.paise) : ''}</td>`;
  };
  const row = (label: string, amount: string) =>
    new Decimal(amount).isZero()
      ? ''
      : `<tr class="summary" data-tax="${e(label.split(' ')[0])}">${cells(e(label), '', amount)}</tr>`;
  const rates = [
    ...new Set([
      ...data.items.filter((i) => !i.exempt).map((i) => i.taxRate),
      ...data.charges.filter((c) => new Decimal(c.amount).gt(0)).map((c) => c.taxRate),
    ]),
  ];
  const rate = rates.length === 1 ? new Decimal(rates[0]) : null;
  const taxLabel = (kind: string, half: boolean) =>
    `${kind}${rate ? ` @ ${half ? rate.div(2).toString() : rate.toString()}%` : ''}`;
  const fullTo = data.customer.billingAddress?.trim() || data.customer.name;
  const toAddress =
    fullTo.split(/\r?\n/)[0]?.trim() === data.customer.name.trim()
      ? fullTo
      : `${data.customer.name}\n${fullTo}`;
  const beforeDiscount = calculate({ ...data, discount: '0' }, String(company.state ?? ''));
  const items = data.items
    .map((item, i) => {
      const amount = parts(beforeDiscount.lines[i]?.taxable ?? '0');
      return `<tr class="job" style="height:${i === data.items.length - 1 ? Math.max(55, (invoice ? 154.8 : 160.8) - i * 55) : 55}pt"><td class="sn">${String(i + 1).padStart(2, '0')}.</td><td><p>${e(item.name)}</p>${item.description ? `<p>${e(item.description)}</p>` : ''}${item.hsn ? `<p class="srk-hsn">HSN CODE:- ${e(item.hsn)}</p>` : ''}</td><td class="quantity">${e(item.quantity)} ${e(item.unit)}</td><td class="rate">${e(number(item.price))}/-</td><td class="rupees">${e(amount.rupees)}</td><td class="paise">${e(amount.paise)}</td></tr>`;
    })
    .join('');
  const [year, month, day] = doc.date.slice(0, 10).split('-');
  const total = parts(totals.total);
  const words = amountInWords(totals.total, data.currency)
    .replace(/^Rupees /, '')
    .replace(/ Only$/, new Decimal(totals.total).mod(1).isZero() ? ' Rupees Only' : ' Only')
    .toUpperCase();
  const taxRows = [
    row('Document discount', new Decimal(totals.invoiceDiscount).negated().toFixed(2)),
    row('Additional charges', totals.charges),
    row(taxLabel('SGST', true), totals.sgst),
    row(taxLabel('CGST', true), totals.cgst),
    row(taxLabel('IGST', false), totals.igst),
    row('Cess', totals.cess),
    row('Round off', totals.roundOff),
  ].filter(Boolean);
  if (invoice) while (taxRows.length < 2) taxRows.push(`<tr class="summary">${cells('')}</tr>`);
  const columns = invoice
    ? [5.65, 52.13, 6.2, 11.48, 21.48, 3.06]
    : [7.32, 50.28, 7.44, 12.2, 18.24, 4.52];
  const conditions = `<div class="srk-terms">${e(data.terms)}</div>`;
  return `<article class="document-paper srk-sheet${invoice ? ' srk-invoice' : ''}" style="padding:${snapshot.template.margin}mm">
    ${doc.status === 'CANCELLED' ? '<div class="srk-cancelled">CANCELLED</div>' : ''}
    <header class="srk-letterhead"><div class="srk-gstin">GST IN: ${e(company.gstin)}</div><div class="srk-caption">${invoice ? (data.gstMode === 'NON_GST' ? 'NON-GST INVOICE' : data.invoiceType.toUpperCase()) : 'QUOTATION'}</div><div class="srk-phone">Cell No: ${e(company.phone)}</div><div class="srk-company">${e(company.name)}</div><div class="srk-address">${e(company.billingAddress)}</div>${invoice ? '<div class="srk-invoice-dot">.</div>' : ''}</header>
    <div class="srk-recipient"><div class="srk-to">TO\n${e(toAddress)}${invoice && data.customer.gstin && !toAddress.includes(data.customer.gstin) ? `<p class="srk-customer-gstin">GSTIN:${e(data.customer.gstin)}</p>` : ''}</div><div class="srk-meta"><div class="srk-number">${invoice ? 'Invoice' : 'Quotation'} No:- ${e(doc.number ?? '—')}</div><div class="srk-date">Date:${e(`${day}.${month}.${year}`)}</div></div></div>
    <table class="srk-table"><colgroup>${columns.map((width) => `<col style="width:${width}%"/>`).join('')}</colgroup><thead><tr><th>S.NO</th><th class="description">DESCRIPTION</th><th>QTY</th><th>RATE<br/>Each</th><th class="amount">AMOUNT<br/>Rs.</th><th class="pa">Ps</th></tr></thead><tbody>
      ${items}${taxRows.join('')}
      <tr class="grand"><td></td><td>${data.gstMode === 'NON_GST' ? 'No GST charged.' : data.reverseCharge ? 'Tax payable under reverse charge.' : ''}</td><td></td><td>Total Rs.</td><td class="rupees"><span>${e(total.rupees)}</span></td><td class="paise"><span>${e(total.paise)}</span></td></tr>
      <tr class="words"><td></td><td>Rupees: -${e(words)}</td><td></td><td></td><td class="rupees"></td><td></td></tr>
      <tr class="vehicle"><td></td><td>${invoice || data.vehicle.chassis ? `<p>CHASSIS NO:-${invoice ? '' : ' '}${e(data.vehicle.chassis)}</p>` : ''}${invoice || data.vehicle.engineNumber ? `<p>ENGINE NO:-${e(data.vehicle.engineNumber)}</p>` : ''}${data.notes ? `<p>${e(data.notes)}</p>` : ''}</td><td></td><td></td><td></td><td></td></tr>
    </tbody></table><footer class="srk-footer">${conditions}<div class="srk-signature"><div>For <strong>${e(company.name)}</strong></div>${company.signatureData?.startsWith('data:image/') ? `<img class="srk-signature-image" alt="Signature" src="${e(company.signatureData)}"/>` : ''}<div class="srk-authorized">Authorized signatory</div></div></footer>
  </article>`;
}
