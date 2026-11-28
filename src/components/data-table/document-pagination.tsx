'use client';
import { ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
export function DocumentPagination({
  page,
  limit,
  count,
  loading,
  onPage,
  onLimit,
}: {
  page: number;
  limit: number;
  count: number;
  loading: boolean;
  onPage: (page: number) => void;
  onLimit: (limit: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(count / limit));
  const numbers = Array.from(
    new Set([1, ...Array.from({ length: 5 }, (_, i) => page - 2 + i), pages]),
  )
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  return (
    <footer className="document-pagination">
      <div className="document-pagination-summary">
        <span aria-live="polite">
          {count
            ? `${(page - 1) * limit + 1}–${Math.min(page * limit, count)} of ${count} documents`
            : '0 documents'}
        </span>
        <label>
          Rows per page
          <select
            aria-label="Rows per page"
            value={limit}
            onChange={(e) => onLimit(Number(e.target.value))}
          >
            {[10, 20, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <nav aria-label="Document pages">
        <Button
          variant="outline"
          size="icon"
          aria-label="First page"
          disabled={page <= 1 || loading}
          onClick={() => onPage(1)}
        >
          <ChevronsLeft size={15} />
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label="Previous page"
          disabled={page <= 1 || loading}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft size={15} />
          Previous
        </Button>
        <div className="document-page-numbers">
          {numbers.map((n, i) => (
            <span key={n}>
              {i > 0 && n - numbers[i - 1] > 1 && <span className="page-ellipsis">…</span>}
              <button
                aria-label={`Page ${n}`}
                aria-current={page === n ? 'page' : undefined}
                disabled={loading}
                onClick={() => onPage(n)}
              >
                {n}
              </button>
            </span>
          ))}
        </div>
        <span className="document-page-count">
          Page {page} of {pages}
        </span>
        <Button
          variant="outline"
          size="sm"
          aria-label="Next page"
          disabled={page >= pages || loading}
          onClick={() => onPage(page + 1)}
        >
          Next
          <ChevronRight size={15} />
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label="Last page"
          disabled={page >= pages || loading}
          onClick={() => onPage(pages)}
        >
          <ChevronsRight size={15} />
        </Button>
      </nav>
    </footer>
  );
}
