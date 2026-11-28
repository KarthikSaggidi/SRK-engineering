'use client';
import { useRef, useState, useEffect } from 'react';
import { Maximize, Minus, Plus, Printer, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import { useDocumentPrinting } from './use-document-printing';
import { Button } from '@/components/ui/button';
import { paginationCSS, printingCSS, paperDimensions, frameHTML } from '@/lib/pagination';
import { renderDocument, templateCSS } from '@/lib/renderer';
import type { Snapshot, Kind } from '@/types/domain';
import { documentFileName } from '@/lib/document-file-name';
export function Preview({
  doc,
  snapshot,
  module,
  id,
  onPrint,
  onDownload,
  outputDisabled,
}: {
  doc: { number: string | null; date: string; dueDate: string | null; status: string; kind: Kind };
  snapshot: Snapshot;
  module?: string;
  id?: string;
  onPrint?: () => void;
  onDownload?: () => void;
  outputDisabled?: boolean;
}) {
  const [zoom, setZoom] = useState(0.65);
  const filename = documentFileName(
    doc,
    snapshot.company.name,
    snapshot.data.vehicle.linkedInvoice,
  );
  useEffect(() => {
    const previous = document.title;
    document.title = filename.replace(/\.pdf$/, '');
    return () => {
      document.title = previous;
    };
  }, [filename]);
  const root = useRef<HTMLDivElement>(null);
  const manualZoom = useRef(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const revision = useRef(0);
  const { sync } = useDocumentPrinting(
    frame,
    snapshot.template,
    () =>
      frame.current?.contentDocument?.documentElement.dataset.pagedReady ===
      String(revision.current),
  );
  const [ready, setReady] = useState(false),
    [pageCount, setPageCount] = useState(1),
    [page, setPage] = useState(1),
    [height, setHeight] = useState(1123),
    [paginated, setPaginated] = useState(false);
  const html =
    doc.status !== 'DRAFT' && snapshot.renderedBody
      ? snapshot.renderedBody
      : renderDocument(doc, snapshot);
  const css = snapshot.renderedCSS ?? templateCSS(snapshot.template);
  const settings = snapshot.template;
  const pageCSS = paginationCSS(css, settings);
  const printStyles = printingCSS(settings);
  useEffect(() => {
    const handle = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === 'srk-pager-ready') setReady(true);
      if (event.data?.type === 'srk-pages' && event.data.revision === revision.current) {
        setPageCount(event.data.pages);
        setHeight(event.data.height);
        setPaginated(true);
        sync();
        setPage((p) => Math.min(p, event.data.pages));
      }
      if (event.data?.type === 'srk-page-error') setPaginated(false);
    };
    window.addEventListener('message', handle);
    if (frame.current?.contentDocument?.documentElement.dataset.pagerReady === 'true')
      setReady(true);
    return () => window.removeEventListener('message', handle);
  }, [sync]);
  useEffect(() => {
    if (!ready) return;
    const current = ++revision.current;
    const timer = setTimeout(
      () =>
        frame.current?.contentWindow?.postMessage(
          { type: 'srk-render', html, css: pageCSS, printCSS: printStyles, revision: current },
          window.location.origin,
        ),
      120,
    );
    return () => clearTimeout(timer);
  }, [html, pageCSS, printStyles, ready]);
  const navigatePage = (next: number) => {
    setPage(next);
    root.current?.scrollTo({ top: (next - 1) * (height / pageCount) * zoom, behavior: 'smooth' });
  };

  const dimensions = paperDimensions[snapshot.template.paper];
  const width = snapshot.template.landscape ? dimensions[1] : dimensions[0];
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (!manualZoom.current)
        setZoom(Math.max(0.25, Math.min(1, (node.clientWidth - 46) / width)));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [width]);
  return (
    <div className="editor-preview" ref={root}>
      <div className="preview-toolbar">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous preview page"
          disabled={page <= 1}
          onClick={() => navigatePage(page - 1)}
        >
          <ChevronLeft size={12} />
        </Button>
        <small aria-live="polite">
          {page} / {pageCount}
        </small>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next preview page"
          disabled={page >= pageCount}
          onClick={() => navigatePage(page + 1)}
        >
          <ChevronRight size={12} />
        </Button>
        <span>{snapshot.template.paper} · Document preview</span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Zoom out"
          onClick={() => {
            manualZoom.current = true;
            setZoom((z) => Math.max(0.25, z - 0.1));
          }}
        >
          <Minus size={13} />
        </Button>
        <select
          aria-label="Preview zoom"
          value={zoom.toFixed(2)}
          onChange={(e) => {
            manualZoom.current = true;
            setZoom(Number(e.target.value));
          }}
        >
          {[...new Set([0.4, 0.5, 0.65, 0.75, 1, 1.25, Number(zoom.toFixed(2))])]
            .sort((a, b) => a - b)
            .map((z) => (
              <option key={z} value={z.toFixed(2)}>
                {Math.round(z * 100)}%
              </option>
            ))}
        </select>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Zoom in"
          onClick={() => {
            manualZoom.current = true;
            setZoom((z) => Math.min(1.5, z + 0.1));
          }}
        >
          <Plus size={13} />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setZoom(Math.min(1, ((root.current?.clientWidth ?? 550) - 45) / width))}
        >
          Fit
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Full screen preview"
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen();
            else void root.current?.requestFullscreen();
          }}
        >
          <Maximize size={14} />
        </Button>
        {id && (
          <>
            {onPrint ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Print document"
                disabled={outputDisabled}
                onClick={onPrint}
              >
                <Printer size={14} />
              </Button>
            ) : (
              <a
                className="btn btn-ghost btn-icon"
                title="Print document"
                target="_blank"
                href={`/print/${module}/${id}`}
              >
                <Printer size={14} />
              </a>
            )}
            {onDownload ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Download PDF"
                disabled={outputDisabled}
                onClick={onDownload}
              >
                <Download size={14} />
              </Button>
            ) : (
              <a
                className="btn btn-ghost btn-icon"
                title="Download PDF"
                href={`/api/${module}/${id}/pdf`}
              >
                <Download size={14} />
              </a>
            )}
          </>
        )}
      </div>
      <div className="preview-surface">
        <style>{snapshot.renderedCSS ?? templateCSS(snapshot.template)}</style>
        <div
          style={{
            width: width * zoom,
            height: (paginated ? height : 1123) * zoom,
            position: 'relative',
          }}
        >
          <div
            className="preview-paper-wrap"
            style={{
              width,
              transform: `scale(${zoom})`,
              transformOrigin: 'top left',
              position: 'absolute',
            }}
          >
            <div
              style={{ display: paginated ? 'none' : 'block' }}
              aria-hidden={paginated}
              dangerouslySetInnerHTML={{ __html: html }}
            />
            <iframe
              ref={frame}
              onLoad={() => {
                if (frame.current?.contentDocument?.documentElement.dataset.pagerReady === 'true')
                  setReady(true);
              }}
              title="Paginated document preview"
              sandbox="allow-scripts allow-same-origin"
              style={{
                border: 0,
                width: '100%',
                height,
                display: 'block',
                position: paginated ? 'static' : 'absolute',
                opacity: paginated ? 1 : 0,
                pointerEvents: paginated ? 'auto' : 'none',
                top: 0,
                left: 0,
                background: '#e9edf1',
              }}
              srcDoc={frameHTML}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
