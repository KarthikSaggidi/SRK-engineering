import type { TemplateConfig } from '@/types/domain';
export const paperDimensions = {
  A4: [794, 1123],
  A5: [559, 794],
  Letter: [816, 1056],
  Legal: [816, 1344],
};
export const frameHTML =
  '<!doctype html><html><head><meta charset="utf-8"/></head><body><div id="pages"></div><script src="/paged-preview.js"></script></body></html>';
export const pageMargin = (settings: TemplateConfig) =>
  settings.layout === 'SRK_INVOICE'
    ? `${settings.margin}mm ${settings.margin}mm 7mm`
    : `${settings.margin}mm`;
export function paginationCSS(css: string, settings: TemplateConfig) {
  return `${css} @page{size:${settings.paper} ${settings.landscape ? 'landscape' : 'portrait'};margin:${pageMargin(settings)};@bottom-center{content:"Page " counter(page) " of " counter(pages);font-size:8pt;color:#64748b}} .document-paper{padding:0!important;min-height:0!important}body{background:#e9edf1!important;margin:0} .pagedjs_pages{display:flex;flex-direction:column;gap:20px;align-items:center}.pagedjs_page{background:white;box-shadow:0 2px 8px #172d4714;margin:0!important}`;
}

export function printingCSS(settings: TemplateConfig) {
  return `@media print{@page{size:${settings.paper} ${settings.landscape ? 'landscape' : 'portrait'};margin:0}.pagedjs_pages{display:block!important;gap:0}.pagedjs_page{margin:0!important;box-shadow:none!important}.pagedjs_page:last-child{break-after:auto!important;page-break-after:auto!important}body{background:white!important}}`;
}
