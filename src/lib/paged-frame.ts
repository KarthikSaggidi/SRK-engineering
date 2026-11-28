import { Previewer } from 'pagedjs';
let latest: { html: string; css: string; printCSS?: string; revision: number } | null = null;
let rendering = false;
let engine: Previewer | null = null;
async function render() {
  if (rendering) return;
  rendering = true;
  try {
    while (latest) {
      const value = latest;
      latest = null;
      const container = document.getElementById('pages')!;
      engine?.chunker.destroy();
      engine?.polisher.destroy();
      container.replaceChildren();
      engine = new Previewer();
      const template = document.createElement('template');
      template.innerHTML = value.html;
      try {
        const flow = await engine.preview(
          template.content,
          [{ [window.location.href]: value.css }],
          container,
        );
        document.getElementById('srk-print-style')?.remove();
        if (value.printCSS) {
          const style = document.createElement('style');
          style.id = 'srk-print-style';
          style.textContent = value.printCSS;
          document.head.append(style);
        }
        document.documentElement.dataset.pagedReady = String(value.revision);
        window.parent.postMessage(
          {
            type: 'srk-pages',
            pages: flow.pages.length,
            height: Math.ceil(container.getBoundingClientRect().height),
            revision: value.revision,
          },
          '*',
        );
      } catch {
        window.parent.postMessage({ type: 'srk-page-error', revision: value.revision }, '*');
      }
    }
  } finally {
    rendering = false;
  }
}
window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window.parent || event.data?.type !== 'srk-render') return;
  const value = event.data;
  if (typeof value.html !== 'string' || typeof value.css !== 'string') return;
  latest = {
    html: value.html,
    css: value.css,
    printCSS: typeof value.printCSS === 'string' ? value.printCSS : '',
    revision: value.revision,
  };
  void render();
});
document.documentElement.dataset.pagerReady = 'true';
window.parent.postMessage({ type: 'srk-pager-ready' }, '*');
