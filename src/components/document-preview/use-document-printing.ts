'use client';
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { printingCSS } from '@/lib/pagination';
import type { TemplateConfig } from '@/types/domain';
// Native browser printing must use full-size pages directly under <body>.
// Printing a scaled iframe inside the editor clips it to the editor column.
export function useDocumentPrinting(
  frame: RefObject<HTMLIFrameElement | null>,
  config: TemplateConfig,
  isCurrent?: () => boolean,
) {
  const root = useRef<HTMLDivElement | null>(null);
  const latest = useRef({ frame, config, isCurrent });
  latest.current = { frame, config, isCurrent };
  const sync = useCallback(() => {
    const target = root.current;
    if (!target) return false;
    const source = latest.current.frame.current?.contentDocument;
    const pages = source?.querySelector('.pagedjs_pages');
    const valid =
      !!pages &&
      !!source?.documentElement.dataset.pagedReady &&
      (latest.current.isCurrent?.() ?? true);
    const css = valid
      ? Array.from(source!.head.querySelectorAll('style'))
          .map((s) => s.textContent ?? '')
          .join('\n')
      : '';
    const fonts = document.createElement('style');
    fonts.textContent = (css.match(/@font-face\s*\{[^}]*\}/g) ?? []).join('\n');
    const style = document.createElement('style');
    style.media = 'print';
    style.textContent = `${css}\n${printingCSS(latest.current.config)}\n@media print {
      html,body{margin:0!important;padding:0!important;height:auto!important;min-height:0!important;overflow:visible!important;background:white!important}
      body > *:not(#srk-document-print){display:none!important}
      #srk-document-print{display:block!important;position:static!important;transform:none!important;zoom:1!important;margin:0!important;padding:0!important;width:auto!important;height:auto!important;overflow:visible!important}
      #srk-document-print .pagedjs_pages{display:block!important;margin:0!important;padding:0!important;gap:0!important}
      #srk-document-print .pagedjs_page{margin:0!important;box-shadow:none!important;break-after:page!important}
      #srk-document-print .pagedjs_page:last-child{break-after:auto!important}
    }`;
    target.replaceChildren(fonts, style);
    if (valid) target.appendChild(pages!.cloneNode(true));
    else {
      const message = document.createElement('p');
      message.textContent =
        'The document is still preparing. Close print preview and wait for the page preview to finish.';
      target.appendChild(message);
    }
    if (valid)
      for (const face of document.fonts)
        if (face.family.includes('SRK') && face.status === 'unloaded')
          void face.load().catch(() => {});
    return valid;
  }, []);
  const print = useCallback(() => {
    if (!sync()) return;
    void Promise.all(
      Array.from(document.fonts)
        .filter((face) => face.family.includes('SRK'))
        .map((face) => face.load().catch(() => null)),
    )
      .then(() => document.fonts.ready)
      .then(() => window.print());
  }, [sync]);
  useEffect(() => {
    const element = document.createElement('div');
    element.id = 'srk-document-print';
    element.style.display = 'none';
    element.setAttribute('aria-hidden', 'true');
    document.body.appendChild(element);
    root.current = element;
    const before = () => {
      sync();
    };
    const keyboard = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p' && !event.altKey) {
        event.preventDefault();
        print();
      }
    };
    let child: Window | null = null;
    const attach = () => {
      child?.removeEventListener('keydown', keyboard);
      child = frame.current?.contentWindow ?? null;
      child?.addEventListener('keydown', keyboard);
    };
    const node = frame.current;
    node?.addEventListener('load', attach);
    attach();
    window.addEventListener('beforeprint', before);
    window.addEventListener('keydown', keyboard);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('keydown', keyboard);
      node?.removeEventListener('load', attach);
      child?.removeEventListener('keydown', keyboard);
      element.remove();
      root.current = null;
    };
  }, [frame, sync, print]);
  return { sync, print };
}
