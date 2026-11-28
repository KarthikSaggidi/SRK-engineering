'use client';
import Link from 'next/link';
import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus, Search, Download, Columns3 } from 'lucide-react';
import { toast } from 'sonner';
import { useResource } from '@/hooks/use-resource';
import { useUser } from '@/components/layout/shell';
import { ShareDocuments, type ShareDocument } from '@/components/whatsapp/share-documents';
import { BackButton } from '@/components/ui/back-button';
import { Loading, ErrorState, Empty, Badge, Field } from '@/components/ui/common';
import { Button } from '@/components/ui/button';
import { ActionMenu } from '@/components/ui/action-menu';
import { Modal } from '@/components/ui/dialog';
import { api, send } from '@/lib/client';
import { money, dateText } from '@/lib/format';
import type { RecordDoc } from '@/types/domain';
import type { PageResult } from '@/types/client';
import { DocumentPagination } from './document-pagination';
export function DocumentList({ module }: { module: string }) {
  const router = useRouter(),
    user = useUser(),
    params = useSearchParams();
  const [q, setQ] = useState(params.get('search') ?? ''),
    [status, setStatus] = useState(params.get('status') ?? ''),
    [paymentStatus, setPaymentStatus] = useState(params.get('paymentStatus') ?? ''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [sort, setSort] = useState('date'),
    [page, setPage] = useState(1),
    [limit, setLimit] = useState(20),
    [hide, setHide] = useState(false),
    [operation, setOperation] = useState<{ id: string; action: string; key: string } | null>(null),
    [reason, setReason] = useState(''),
    [amount, setAmount] = useState(''),
    [busy, setBusy] = useState(false),
    [creditKey, setCreditKey] = useState(0);
  const [selected, setSelected] = useState<Record<string, ShareDocument>>({});
  const shareable =
    module !== 'form22' &&
    user.permissions.includes('whatsapp') &&
    user.permissions.includes('exports');
  useEffect(() => setSelected({}), [module]);
  const shareRow = (d: RecordDoc): ShareDocument => ({
    id: d.id,
    number: d.number,
    customerName: d.customer?.name ?? d.data.customer.name,
    phone: d.data.customer.phone,
    status: d.status,
  });
  const title =
    module === 'invoices' ? 'Invoices' : module === 'quotations' ? 'Quotations' : 'Form 22';
  const query = new URLSearchParams({
    q,
    status,
    paymentStatus,
    from,
    to,
    sort,
    page: String(page),
    limit: String(limit),
  });
  const { data, error, loading, refresh } = useResource<PageResult<RecordDoc>>(
    `/api/${module}?${query}`,
  );
  useEffect(() => {
    if (data && !loading)
      setPage((current) => Math.min(current, Math.max(1, Math.ceil(data.count / limit))));
  }, [data, limit, loading]);
  async function action(id: string, action: string) {
    try {
      const r = await api<RecordDoc>(`/api/${module}/${id}/${action}`, send('POST', {}));
      toast.success('Document duplicated');
      router.push(`/${module}/${r.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <>
      <BackButton href="/dashboard" label="Back to dashboard" />
      <div className="page-heading">
        <div>
          <h1>{title}</h1>
          <p>
            {module === 'form22'
              ? 'Vehicle documentation and controlled certificate issuance.'
              : 'Manage your ' + title.toLowerCase() + ' from creation to completion.'}
          </p>
        </div>
        <div className="heading-actions">
          {shareable && (
            <ShareDocuments documents={Object.values(selected)} onSent={() => setSelected({})} />
          )}
          {Object.keys(selected).length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setSelected({})}>
              Clear {Object.keys(selected).length} selected
            </Button>
          )}
          {user.permissions.includes('exports') && (
            <a className="btn btn-outline" href={`/api/exports?type=${module}&${query}`}>
              <Download size={15} /> Export CSV
            </a>
          )}
          {user.permissions.includes('create') && (
            <Link className="btn btn-primary" href={`/${module}/new`}>
              <Plus size={15} /> Create{' '}
              {module === 'invoices'
                ? 'invoice'
                : module === 'quotations'
                  ? 'quotation'
                  : 'Form 22'}
            </Link>
          )}
        </div>
      </div>
      {module === 'form22' && (
        <div className="info-box">
          Form 22 copies invoice details automatically. Certificate issuance uses a reviewed
          statutory template and manufacturer authorization.
        </div>
      )}
      <section className="panel">
        <div className="filters">
          <div className="filter-search">
            <Search size={14} />
            <input
              aria-label="Search documents"
              placeholder={
                module === 'form22'
                  ? 'Search certificate, chassis, engine…'
                  : 'Search number or customer…'
              }
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            aria-label="Document status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {(module === 'quotations'
              ? ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED', 'CANCELLED']
              : ['DRAFT', 'ISSUED', 'CANCELLED']
            ).map((s) => (
              <option key={s} value={s}>
                {s === 'DRAFT' ? 'Saved' : s.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
          {module === 'invoices' && (
            <select
              aria-label="Payment status"
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All payment statuses</option>
              {['UNPAID', 'PARTIALLY_PAID', 'PAID', 'OVERDUE'].map((s) => (
                <option key={s} value={s}>
                  {s === 'DRAFT' ? 'Saved' : s.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          )}
          <input
            aria-label="From date"
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
          />
          <input
            aria-label="To date"
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
          />
          <select
            aria-label="Sort documents"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="date">Newest first</option>
            <option value="total">Highest total</option>
            <option value="number">Document number</option>
          </select>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle date columns"
            onClick={() => setHide(!hide)}
          >
            <Columns3 size={16} />
          </Button>
        </div>
        {shareable && (
          <p className="inline-help" style={{ padding: '0 18px' }}>
            Select up to 10 bills to share their PDFs through WhatsApp.
          </p>
        )}
        {loading ? (
          <Loading />
        ) : error ? (
          <ErrorState message={error} retry={refresh} />
        ) : !data?.records.length ? (
          <Empty
            title={`No ${title.toLowerCase()} found`}
            description="Create a document or adjust your filters."
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  {shareable && (
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select bills on this page"
                        checked={
                          !!data?.records.filter((d) => d.status !== 'CANCELLED').length &&
                          data.records
                            .filter((d) => d.status !== 'CANCELLED')
                            .slice(0, 10)
                            .every((d) => selected[d.id])
                        }
                        onChange={(e) => {
                          const next = { ...selected };
                          for (const d of data.records.filter((d) => d.status !== 'CANCELLED')) {
                            if (!e.target.checked) delete next[d.id];
                            else if (Object.keys(next).length < 10 || next[d.id])
                              next[d.id] = shareRow(d);
                          }
                          setSelected(next);
                        }}
                      />
                    </th>
                  )}
                  <th>Document number</th>
                  <th>Customer</th>
                  {!hide && (
                    <>
                      <th>Date</th>
                      <th>{module === 'quotations' ? 'Valid until' : 'Due date'}</th>
                    </>
                  )}
                  <th>Total</th>
                  {module === 'invoices' && (
                    <>
                      <th>Paid</th>
                      <th>Outstanding</th>
                      <th>Payment status</th>
                    </>
                  )}
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.records.map((d) => (
                  <tr key={d.id}>
                    {shareable && (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${d.number ?? `document ${d.id.slice(-6)}`}`}
                          checked={!!selected[d.id]}
                          disabled={
                            d.status === 'CANCELLED' ||
                            (Object.keys(selected).length >= 10 && !selected[d.id])
                          }
                          onChange={(e) =>
                            setSelected((prev) => {
                              const next = { ...prev };
                              if (e.target.checked) next[d.id] = shareRow(d);
                              else delete next[d.id];
                              return next;
                            })
                          }
                        />
                      </td>
                    )}
                    <td>
                      <Link href={`/${module}/${d.id}`}>
                        <strong>{d.number ?? `Document ${d.id.slice(-6).toUpperCase()}`}</strong>
                        {module === 'invoices' && (
                          <small className="muted" style={{ display: 'block' }}>
                            {d.data.gstMode === 'NON_GST' ? 'Non-GST' : 'GST'}
                          </small>
                        )}
                      </Link>
                    </td>
                    <td>{d.customer?.name}</td>
                    {!hide && (
                      <>
                        <td>{dateText(d.date)}</td>
                        <td>{dateText(d.dueDate)}</td>
                      </>
                    )}
                    <td className="amount">{money(d.total, d.data.currency)}</td>
                    {module === 'invoices' && (
                      <>
                        <td>{money(d.paid ?? '0', d.data.currency)}</td>
                        <td>{money(d.balance ?? d.total, d.data.currency)}</td>
                        <td>
                          <Badge status={d.paymentStatus ?? 'UNPAID'} />
                        </td>
                      </>
                    )}
                    <td>
                      <Badge
                        status={
                          (d as RecordDoc & { effectiveStatus?: string }).effectiveStatus ??
                          d.status
                        }
                      />
                    </td>
                    <td>
                      <ActionMenu label="Document actions">
                        <Link href={`/${module}/${d.id}`}>Open document</Link>
                        <a href={`/print/${module}/${d.id}`} target="_blank">
                          Print / view
                        </a>
                        <a href={`/api/${module}/${d.id}/pdf`}>Download PDF</a>
                        {shareable && d.status !== 'CANCELLED' && (
                          <ShareDocuments documents={[shareRow(d)]} />
                        )}
                        {module !== 'form22' && user.permissions.includes('create') && (
                          <button onClick={() => action(d.id, 'duplicate')}>Duplicate</button>
                        )}
                        {module === 'invoices' &&
                          d.status === 'ISSUED' &&
                          user.permissions.includes('payments') && (
                            <Link href={`/payments?invoice=${d.id}&customer=${d.customerId}`}>
                              Record payment
                            </Link>
                          )}
                        {module === 'invoices' &&
                          d.status === 'ISSUED' &&
                          user.permissions.includes('issue') && (
                            <button
                              onClick={() => {
                                setOperation({
                                  id: d.id,
                                  action: 'credit',
                                  key: crypto.randomUUID(),
                                });
                                setReason('');
                              }}
                            >
                              Create credit note
                            </button>
                          )}
                        {user.permissions.includes('issue') && d.status !== 'CANCELLED' && (
                          <button
                            onClick={() => {
                              setOperation({
                                id: d.id,
                                action: 'cancel',
                                key: crypto.randomUUID(),
                              });
                              setReason('');
                            }}
                          >
                            Cancel document
                          </button>
                        )}
                        {d.status === 'DRAFT' && user.permissions.includes('delete') && (
                          <button
                            onClick={() =>
                              setOperation({
                                id: d.id,
                                action: 'delete',
                                key: crypto.randomUUID(),
                              })
                            }
                          >
                            Delete document
                          </button>
                        )}
                      </ActionMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <DocumentPagination
          page={page}
          limit={limit}
          count={data?.count ?? 0}
          loading={loading}
          onPage={setPage}
          onLimit={(value) => {
            setLimit(value);
            setPage(1);
          }}
        />
      </section>
      {module === 'invoices' && <CreditNotes key={creditKey} />}
      <Modal
        open={!!operation}
        onOpenChange={() => setOperation(null)}
        title={
          operation?.action === 'delete'
            ? 'Delete document?'
            : operation?.action === 'credit'
              ? 'Create credit note'
              : 'Cancel document'
        }
      >
        <p className="muted">
          {operation?.action === 'delete'
            ? 'The document will be permanently removed. Issued documents cannot be deleted.'
            : 'This action is recorded in the audit history.'}
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!operation) return;
            setBusy(true);
            try {
              if (operation.action === 'credit')
                await api(
                  '/api/credit-notes',
                  send('POST', {
                    documentId: operation.id,
                    amount,
                    reason,
                    idempotencyKey: operation.key,
                  }),
                );
              else if (operation.action === 'delete')
                await api(`/api/${module}/${operation.id}`, { method: 'DELETE' });
              else await api(`/api/${module}/${operation.id}/cancel`, send('POST', { reason }));
              toast.success('Action completed');
              setOperation(null);
              setCreditKey((v) => v + 1);
              await refresh();
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {operation?.action === 'credit' && (
            <Field label="Credit amount" required>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </Field>
          )}
          {operation?.action !== 'delete' && (
            <Field label="Reason" required>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                minLength={5}
                required
              />
            </Field>
          )}
          <div className="form-actions">
            <Button variant="outline" type="button" onClick={() => setOperation(null)}>
              Keep document
            </Button>
            <Button variant="destructive" disabled={busy}>
              Confirm
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

function CreditNotes() {
  const { data, error, loading } = useResource<
    {
      id: string;
      number: string;
      documentId: string;
      amount: string;
      reason: string;
      createdAt: string;
    }[]
  >('/api/credit-notes');
  if (loading || !data?.length) return null;
  return (
    <section className="panel" style={{ marginTop: 20 }}>
      <div className="panel-head">
        <h2>Credit notes</h2>
        <small className="muted">Latest 100 adjustments</small>
      </div>
      {error ? (
        <ErrorState message={error} />
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Credit note</th>
                <th>Date</th>
                <th>Amount</th>
                <th>Reason</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.number}</strong>
                  </td>
                  <td>{dateText(c.createdAt)}</td>
                  <td>{c.amount}</td>
                  <td>{c.reason}</td>
                  <td>
                    <Link className="text-link" href={`/invoices/${c.documentId}`}>
                      Invoice
                    </Link>{' '}
                    ·{' '}
                    <a className="text-link" href={`/api/credit-notes/${c.id}/pdf`}>
                      Download PDF
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
