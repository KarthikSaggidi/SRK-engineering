'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useDocumentPrinting } from './use-document-printing';
import { Printer } from 'lucide-react';
import { frameHTML, paginationCSS, printingCSS, paperDimensions } from '@/lib/pagination';
import type { TemplateConfig } from '@/types/domain';
export function PrintDocument({
  html,
  css,
  config,
  filename,
}: {
  html: string;
  css: string;
  config: TemplateConfig;
  filename: string;
}) {
  const router = useRouter();
  useEffect(() => {
    const previous = document.title;
    document.title = filename.replace(/\.pdf$/, '');
    return () => {
      document.title = previous;
    };
  }, [filename]);
  const frame = useRef<HTMLIFrameElement>(null),
    [ready, setReady] = useState(false),
    [height, setHeight] = useState(1123),
    [rendered, setRendered] = useState(false);
  const { sync, print } = useDocumentPrinting(frame, config);
  const dims = paperDimensions[config.paper];
  const width = config.landscape ? dims[1] : dims[0];
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === 'srk-pager-ready') setReady(true);
      if (event.data?.type === 'srk-pages') {
        setHeight(event.data.height);
        setRendered(true);
        sync();
      }
    };
    window.addEventListener('message', listener);
    // The iframe can finish loading before React hydrates this page.
    if (frame.current?.contentDocument?.documentElement.dataset.pagerReady === 'true')
      setReady(true);
    return () => window.removeEventListener('message', listener);
  }, [sync]);
  useEffect(() => {
    if (ready)
      frame.current?.contentWindow?.postMessage(
        {
          type: 'srk-render',
          html,
          css: paginationCSS(css, config),
          printCSS: printingCSS(config),
          revision: 1,
        },
        window.location.origin,
      );
  }, [ready, html, css, config]);
  return (
    <main className="print-page" style={{ padding: 24, background: '#e9edf1', minHeight: '100vh' }}>
      <div
        className="editor-toolbar"
        style={{ maxWidth: width, margin: 'auto', position: 'static' }}
      >
        <span className="muted" style={{ marginRight: 'auto' }}>
          {rendered ? 'Document ready to print' : 'Preparing pages…'}
        </span>
        <button className="btn btn-primary" disabled={!rendered} onClick={print}>
          <Printer size={15} /> Print document
        </button>
        <button
          className="btn btn-outline"
          onClick={() => {
            if (window.opener) window.close();
            else router.push('/dashboard');
          }}
        >
          Close
        </button>
      </div>
      <iframe
        ref={frame}
        title="Print-ready document"
        sandbox="allow-scripts allow-same-origin allow-modals"
        onLoad={() => {
          if (frame.current?.contentDocument?.documentElement.dataset.pagerReady === 'true')
            setReady(true);
        }}
        srcDoc={frameHTML}
        style={{
          display: 'block',
          border: 0,
          width,
          height,
          margin: '20px auto',
          maxWidth: '100%',
        }}
      />
    </main>
  );
}
