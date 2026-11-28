'use client';
import { BackButton } from '@/components/ui/back-button';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Plus, Search, Download } from 'lucide-react';
import { toast } from 'sonner';
import { api, send } from '@/lib/client';
import { useResource } from '@/hooks/use-resource';
import { useUser } from '@/components/layout/shell';
import { Button } from '@/components/ui/button';
import { ActionMenu } from '@/components/ui/action-menu';
import { Modal } from '@/components/ui/dialog';
import { Loading, ErrorState, Empty, Field, Badge } from '@/components/ui/common';
import { money, today, dateText } from '@/lib/format';
import type { PaymentRecord, PageResult, Bootstrap } from '@/types/client';
import type { RecordDoc } from '@/types/domain';
export function Payments() {
  const params = useSearchParams(),
    user = useUser();
  const [q, setQ] = useState(params.get('search') ?? ''),
    [method, setMethod] = useState(''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [page, setPage] = useState(1),
    [open, setOpen] = useState(!!params.get('invoice') || params.get('new') === 'true'),
    [edit, setEdit] = useState<PaymentRecord | null>(null),
    [operation, setOperation] = useState<{
      payment: PaymentRecord;
      action: string;
      key: string;
    } | null>(null),
    [amount, setAmount] = useState(''),
    [reason, setReason] = useState(''),
    [busy, setBusy] = useState(false);
  const query = new URLSearchParams({ q, method, from, to, page: String(page) });
  const enabledMethods = useResource<string[]>('/api/payment-methods');
  const list = useResource<PageResult<PaymentRecord>>(`/api/payments?${query}`);
  const summary = useResource<{ currency: string; summary: Record<string, string | number> }>(
    '/api/dashboard',
  );
  return (
    <>
      <BackButton href="/dashboard" label="Back to dashboard" />
      <div className="page-heading">
        <div>
          <h1>Payments</h1>
          <p>Record collections, allocate receipts, and track customer advances.</p>
        </div>
        <div className="heading-actions">
          {user.permissions.includes('exports') && (
            <a className="btn btn-outline" href={`/api/exports?type=payments&${query}`}>
              <Download size={15} /> Export CSV
            </a>
          )}
          {user.permissions.includes('payments') && (
            <Button
              onClick={() => {
                setEdit(null);
                setOpen(true);
              }}
            >
              <Plus size={15} /> Record payment
            </Button>
          )}
        </div>
      </div>
      <div className="stats-grid">
        {[
          ['Total received', 'revenue'],
          ['Received today', 'today'],
          ['Customer advances', 'advances'],
          ['Refunds', 'refunds'],
        ].map(([label, key]) => (
          <div className="stat-card" key={key}>
            <div className="stat-top">{label}</div>
            <div className="stat-value">
              {summary.data
                ? money(String(summary.data.summary[key] ?? 0), summary.data.currency)
                : '—'}
            </div>
            <div className="stat-note">Posted receipts, net of refunds</div>
          </div>
        ))}
      </div>
      <section className="panel">
        <div className="filters">
          <div className="filter-search">
            <Search size={14} />
            <input
              placeholder="Search payment, customer, reference…"
              aria-label="Search payments"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            aria-label="Payment method filter"
            value={method}
            onChange={(e) => {
              setMethod(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All methods</option>
            {(enabledMethods.data ?? methods).map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <input
            type="date"
            aria-label="From date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <input
            type="date"
            aria-label="To date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        {list.loading ? (
          <Loading />
        ) : list.error ? (
          <ErrorState message={list.error} retry={list.refresh} />
        ) : !list.data?.records.length ? (
          <Empty
            title="No payments found"
            description="Record a payment against an issued invoice or retain it as customer advance."
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  {[
                    'Payment',
                    'Date',
                    'Customer',
                    'Amount',
                    'Allocated',
                    'Unallocated',
                    'Method',
                    'Reference',
                    'Status',
                    'Actions',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.data.records.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.number}</strong>
                    </td>
                    <td>{dateText(p.date)}</td>
                    <td>{p.customer.name}</td>
                    <td>{money(p.amount, p.data?.currency ?? 'INR')}</td>
                    <td>{money(p.allocated, p.data?.currency ?? 'INR')}</td>
                    <td>{money(p.unallocated, p.data?.currency ?? 'INR')}</td>
                    <td>{p.method}</td>
                    <td>{p.reference || '—'}</td>
                    <td>
                      <Badge status={p.status} />
                    </td>
                    <td>
                      <ActionMenu label="Payment actions">
                        <a href={`/api/payments/${p.id}/receipt`} target="_blank">
                          Download receipt
                        </a>
                        {user.permissions.includes('payments') && p.status === 'POSTED' && (
                          <>
                            <button
                              onClick={() => {
                                setEdit(p);
                                setOpen(true);
                              }}
                            >
                              Reallocate payment
                            </button>
                            <button
                              onClick={() => {
                                setOperation({
                                  payment: p,
                                  action: 'refund',
                                  key: crypto.randomUUID(),
                                });
                                setReason('');
                                setAmount('');
                              }}
                            >
                              Refund
                            </button>
                            <button
                              onClick={() => {
                                setOperation({
                                  payment: p,
                                  action: 'reverse',
                                  key: crypto.randomUUID(),
                                });
                                setReason('');
                              }}
                            >
                              Reverse payment
                            </button>
                          </>
                        )}
                      </ActionMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="pagination">
          <span>{list.data?.count ?? 0} payments</span>
          <div>
            <Button
              size="sm"
              variant="outline"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </Button>
            <span>Page {page}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={!list.data || page * 20 >= list.data.count}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </section>
      {open && (
        <PaymentDialog
          open={open}
          onOpenChange={setOpen}
          edit={edit}
          customerId={params.get('customer') ?? ''}
          invoiceId={params.get('invoice') ?? ''}
          onSaved={() => {
            void list.refresh();
            void summary.refresh();
          }}
        />
      )}
      <Modal
        open={!!operation}
        onOpenChange={() => setOperation(null)}
        title={operation?.action === 'refund' ? 'Refund payment' : 'Reverse payment'}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!operation) return;
            setBusy(true);
            try {
              await api(
                `/api/payments/${operation.payment.id}/${operation.action}`,
                send('POST', { amount, reason, idempotencyKey: operation.key }),
              );
              toast.success('Payment updated');
              setOperation(null);
              await list.refresh();
              await summary.refresh();
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="muted">
            {operation?.action === 'refund'
              ? 'Refunds release allocated amounts where needed and update invoice balances.'
              : 'Reversal invalidates this receipt and restores the allocated invoice balances.'}
          </p>
          {operation?.action === 'refund' && (
            <Field label="Refund amount" required>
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
          <Field label="Reason" required>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              minLength={5}
              required
            />
          </Field>
          <div className="form-actions">
            <Button type="button" variant="outline" onClick={() => setOperation(null)}>
              Back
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
const methods = ['Cash', 'UPI', 'Bank Transfer', 'Credit Card', 'Debit Card', 'Cheque', 'Other'];
function PaymentDialog({
  open,
  onOpenChange,
  edit,
  customerId,
  invoiceId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  edit: PaymentRecord | null;
  customerId: string;
  invoiceId: string;
  onSaved: () => void;
}) {
  const bootstrap = useResource<Bootstrap>('/api/bootstrap'),
    [customer, setCustomer] = useState(edit?.customerId ?? customerId),
    [date, setDate] = useState(edit?.date.slice(0, 10) ?? today()),
    [amount, setAmount] = useState(edit?.amount ?? ''),
    [method, setMethod] = useState(edit?.method ?? 'Bank Transfer'),
    [currency, setCurrency] = useState(edit?.data?.currency ?? 'INR'),
    [reference, setReference] = useState(edit?.reference ?? ''),
    [notes, setNotes] = useState(edit?.notes ?? ''),
    [bankId, setBankId] = useState(edit?.data?.bankId ?? ''),
    [chequeNumber, setChequeNumber] = useState(edit?.data?.chequeNumber ?? ''),
    [proofId, setProofId] = useState(edit?.data?.proofId ?? ''),
    [allocations, setAllocations] = useState<Record<string, string>>(
      Object.fromEntries(edit?.allocations.map((a) => [a.documentId, a.amount]) ?? []),
    ),
    [advance, setAdvance] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [key] = useState(() => crypto.randomUUID());
  const invoices = useResource<PageResult<RecordDoc>>(
    `/api/invoices?customerId=${encodeURIComponent(customer || 'none')}&status=ISSUED&limit=100`,
  );
  useEffect(() => {
    if (invoiceId && !edit) {
      const inv = invoices.data?.records.find((d) => d.id === invoiceId);
      if (inv) {
        setAllocations({ [invoiceId]: inv.balance ?? inv.total });
        setAmount(inv.balance ?? inv.total);
        setCurrency(inv.data.currency);
      }
    }
  }, [invoices.data, invoiceId, edit]);
  useEffect(() => {
    if (
      !edit &&
      bootstrap.data?.paymentMethods.length &&
      !bootstrap.data.paymentMethods.includes(method)
    )
      setMethod(bootstrap.data.paymentMethods[0]);
  }, [bootstrap.data, edit, method]);
  const sum = Object.values(allocations).reduce((s, a) => s + Number(a || 0), 0);
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={edit ? 'Reallocate payment' : 'Record payment'}
      wide
    >
      {bootstrap.loading ? (
        <Loading />
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            try {
              const rows = Object.entries(allocations)
                .filter(([, v]) => Number(v) > 0)
                .map(([documentId, amount]) => ({ documentId, amount }));
              await api(
                edit ? `/api/payments/${edit.id}/allocate` : '/api/payments',
                send('POST', {
                  customerId: customer,
                  currency,
                  date,
                  amount,
                  method,
                  reference,
                  notes,
                  bankId,
                  chequeNumber,
                  proofId,
                  allocations: rows,
                  confirmAdvance: advance,
                  idempotencyKey: key,
                  reason: 'Payment allocation updated by administrator',
                }),
              );
              toast.success(edit ? 'Allocations updated' : 'Payment recorded');
              onOpenChange(false);
              onSaved();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="form-grid">
            <Field label="Customer" required>
              <select
                required
                disabled={!!edit}
                value={customer}
                onChange={(e) => {
                  setCustomer(e.target.value);
                  setAllocations({});
                }}
              >
                <option value="">Select customer</option>
                {bootstrap.data?.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Payment date" required>
              <input
                required
                type="date"
                disabled={!!edit}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <Field label="Payment currency" required>
              <input
                required
                pattern="[A-Z]{3}"
                maxLength={3}
                value={currency}
                disabled={!!edit}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              />
            </Field>
            <Field label="Payment amount" required>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                disabled={!!edit}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
            <Field label="Payment method">
              <select disabled={!!edit} value={method} onChange={(e) => setMethod(e.target.value)}>
                {[...new Set([method, ...(bootstrap.data?.paymentMethods ?? methods)])].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="Transaction reference">
              <input
                disabled={!!edit}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </Field>
            <Field label="Bank account">
              <select value={bankId} onChange={(e) => setBankId(e.target.value)} disabled={!!edit}>
                <option value="">Select bank</option>
                {bootstrap.data?.banks.map((b) => (
                  <option key={String(b.id)} value={String(b.id)}>
                    {String(b.name)}
                  </option>
                ))}
              </select>
            </Field>
            {method === 'Cheque' && (
              <Field label="Cheque number" required>
                <input
                  value={chequeNumber}
                  required
                  onChange={(e) => setChequeNumber(e.target.value)}
                />
              </Field>
            )}
          </div>
          <h3 style={{ fontSize: 13, margin: '10px 0' }}>Invoice allocations</h3>
          {invoices.data?.records.length ? (
            invoices.data.records.map((d) => (
              <div className="row-between" key={d.id} style={{ padding: '8px 0' }}>
                <div>
                  <strong>{d.number}</strong>
                  <p className="inline-help">
                    Outstanding {money(d.balance ?? d.total, d.data.currency)}
                    {edit && ' · existing allocation is available to reallocate'}
                  </p>
                </div>
                <input
                  aria-label={`Allocation for ${d.number}`}
                  type="number"
                  step="0.01"
                  min="0"
                  style={{ width: 130 }}
                  value={allocations[d.id] ?? ''}
                  onChange={(e) => setAllocations((s) => ({ ...s, [d.id]: e.target.value }))}
                  placeholder="0.00"
                />
              </div>
            ))
          ) : (
            <p className="muted">
              No issued invoices for this customer. You can record an advance.
            </p>
          )}
          <div className="totals-box">
            <div>
              <span>Allocated</span>
              <strong>{money(sum, currency)}</strong>
            </div>
            <div>
              <span>Retained as advance</span>
              <strong>
                {money(Number(amount || 0) - sum - Number(edit?.refunded ?? 0), currency)}
              </strong>
            </div>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={advance}
              onChange={(e) => setAdvance(e.target.checked)}
            />{' '}
            I confirm that any unallocated amount is retained as customer advance.
          </label>
          <Field label="Notes">
            <textarea value={notes} disabled={!!edit} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {!edit && (
            <Field label="Payment proof">
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const form = new FormData();
                    form.set('file', file);
                    const f = await api<{ id: string }>('/api/uploads', {
                      method: 'POST',
                      body: form,
                    });
                    setProofId(f.id);
                    toast.success('Proof uploaded');
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
              />
            </Field>
          )}
          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}
          <div className="form-actions">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button disabled={busy || !customer}>
              {busy ? 'Saving…' : edit ? 'Save allocations' : 'Record payment'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
