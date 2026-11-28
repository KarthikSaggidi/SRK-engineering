import fonts from '@/assets/quotation-fonts/fonts.json';
import type { Snapshot } from '@/types/domain';
import { invoicePurpose } from './form22';
export const srkForm22CSS = `
@font-face{font-family:SRKTinos;src:url('${fonts.tinos400}') format('woff2');font-weight:400;font-display:block}
@font-face{font-family:SRKTinos;src:url('${fonts.tinos700}') format('woff2');font-weight:700;font-display:block}
@font-face{font-family:SRKCarlito;src:url('${fonts.carlito700}') format('woff2');font-weight:700;font-display:block}
.document-paper.form22a{font-family:SRKTinos,'Times New Roman',serif!important;color:#000;line-height:16.08pt;font-weight:700;width:415.3pt!important;max-width:100%;margin-left:67.32pt;font-size:14.05pt!important;overflow-wrap:anywhere}
.form22a p{margin:0;white-space:pre-wrap}.form22a-content{padding-top:132pt}.form22a-date{font-size:15.95pt;line-height:18.48pt;text-align:right;padding-right:18pt}.form22a-title{font-family:Arial,SRKCarlito,sans-serif;font-size:20.05pt!important;line-height:24pt!important;letter-spacing:0!important;text-align:center;margin:11.5pt 0 42pt!important;transform:translateX(-4.7pt)}
.form22a-purpose-type{text-align:center;margin-bottom:16.08pt!important}.form22a-purpose-spec{white-space:pre-wrap}.form22a-identifiers{font-size:15.95pt;line-height:18.48pt;margin-top:27pt;break-inside:avoid}.form22a-compliance-intro{margin-top:22pt!important;margin-left:81pt!important}.form22a-compliance-rule{margin-top:16.08pt!important;text-align:justify;line-height:16.08pt}.form22a-received{font-size:15.95pt;line-height:18.48pt;margin-top:30pt!important}.form22a-delivered{font-size:15.95pt;line-height:18.48pt;margin-top:18.36pt!important}.form22a-signature{margin-top:38pt;text-align:right;padding-right:4.7pt;break-inside:avoid}.form22a-for{font-weight:400}.form22a-authorized{margin-top:48pt!important;padding-right:20pt}.form22a-signature-image{display:block;max-width:110pt;max-height:35pt;margin:4pt 20pt 0 auto}.form22a-signature:has(img) .form22a-authorized{margin-top:9pt!important}
`;
export function renderSrkForm22(
  doc: { date: string; status: string },
  snapshot: Snapshot,
  escape: (value: unknown) => string,
) {
  const e = escape,
    { data, company } = snapshot;
  const description = (data.vehicle.workDescription || invoicePurpose(data))
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  const split = description.search(/\bON\b/i);
  const body = split > 0 ? description.slice(0, split).trim() : description;
  const specification = split > 0 ? description.slice(split).trim() : '';
  const format = (value: string) => {
    const [y, m, d] = value.slice(0, 10).split('-');
    return y && m && d ? `${d}-${m}-${y}` : '__________';
  };
  return `<article class="document-paper form22a"><div class="form22a-content">${doc.status === 'CANCELLED' ? '<p>CANCELLED</p>' : ''}<p class="form22a-date">Date: -${e(format(doc.date))}.</p><h1 class="form22a-title">FORM NO. 22 - A</h1><div class="form22a-purpose"><p class="form22a-purpose-type">CERTIFIED THE VEHICLE OF ${e(body)}</p>${specification ? `<p class="form22a-purpose-spec">${e(specification)}</p>` : ''}</div><div class="form22a-identifiers"><p>CHASSIS NO:-${e(data.vehicle.chassis)}</p><p>ENGINE NO:-${e(data.vehicle.engineNumber || data.vehicle.motorNumber)}</p></div><p class="form22a-compliance-intro">Has been Fitted by us and the same complies with the</p><p class="form22a-compliance-rule">Provision of the motor Vehicle Act. 1988 and the rule made there under.</p><p class="form22a-received">Vehicle received on ${e(format(data.vehicle.receivedDate || ''))} and fabricated vehicle</p><p class="form22a-delivered">Delivered on ${e(format(data.vehicle.deliveryDate || doc.date))}.</p><div class="form22a-signature"><p><span class="form22a-for">For </span>${e(company.name)}</p>${company.signatureData?.startsWith('data:image/') ? `<img class="form22a-signature-image" alt="Signature" src="${e(company.signatureData)}"/>` : ''}<p class="form22a-authorized">AUTHORIZED SIGNATORY</p></div></div></article>`;
}
