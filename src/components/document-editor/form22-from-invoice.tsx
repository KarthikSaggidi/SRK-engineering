'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, FileText, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useResource } from '@/hooks/use-resource';
import { api, send } from '@/lib/client';
import { dateText } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { BackButton } from '@/components/ui/back-button';
import { Field, Loading, ErrorState } from '@/components/ui/common';
import type { RecordDoc } from '@/types/domain';
import type { PageResult } from '@/types/client';
import { form22Dates, invoicePurpose, missingForm22Details } from '@/lib/form22';
export function Form22FromInvoice() {
  const router = useRouter();
  const [q, setQ] = useState(''),
    [selected, setSelected] = useState(''),
    [busy, setBusy] = useState(false);
  const { data, loading, error, refresh } = useResource<PageResult<RecordDoc>>(
    `/api/invoices?limit=100&q=${encodeURIComponent(q)}`,
  );
  const invoices = data?.records.filter((d) => d.status !== 'CANCELLED' && d.number) ?? [];
  const invoice = invoices.find((d) => d.id === selected);
  const dates = invoice ? form22Dates(invoice) : null;
  const missing = invoice && dates ? missingForm22Details(invoice.data, dates.receivedDate) : [];
  return (
    <>
      <BackButton href="/form22" label="Back to Form 22" />
      <div className="page-heading">
        <div>
          <h1>Create Form 22</h1>
          <p>Select an invoice to copy its customer, purpose and vehicle details automatically.</p>
        </div>
      </div>
      <section className="panel form22-source-panel">
        <div className="panel-head">
          <FileText size={20} />
          <div>
            <h2>Create from an invoice</h2>
            <p>The form is saved immediately and linked to this invoice.</p>
          </div>
        </div>
        <div className="panel-body">
          <Field label="Search invoices">
            <div className="filter-search">
              <Search size={15} />
              <input
                aria-label="Search invoices"
                placeholder="Invoice number or customer name"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setSelected('');
                }}
              />
            </div>
          </Field>
          {loading ? (
            <Loading />
          ) : error ? (
            <ErrorState message={error} retry={refresh} />
          ) : (
            <Field label="Select invoice" required>
              <select
                aria-label="Select invoice"
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">Choose an invoice…</option>
                {invoices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.number} · {d.data.customer.name} · {dateText(d.date)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {invoice && (
            <div className="form22-source-summary">
              <div>
                <span>Customer</span>
                <strong>{invoice.data.customer.name}</strong>
                <p>{invoice.data.customer.billingAddress}</p>
              </div>
              <div>
                <span>Purpose</span>
                <strong>{invoicePurpose(invoice.data) || '—'}</strong>
              </div>
              <div>
                <span>Chassis number</span>
                <strong>{invoice.data.vehicle.chassis || '—'}</strong>
              </div>
              <div>
                <span>Engine number</span>
                <strong>
                  {invoice.data.vehicle.engineNumber || invoice.data.vehicle.motorNumber || '—'}
                </strong>
              </div>
              <div>
                <span>Vehicle received date</span>
                <strong>
                  {dates?.receivedDate ? dateText(dates.receivedDate) : 'Required on invoice'}
                </strong>
              </div>
              <div>
                <span>Delivery / Form 22 A date</span>
                <strong>{dateText(dates?.deliveryDate || null)}</strong>
              </div>
            </div>
          )}
          {invoice && missing.length > 0 && (
            <div className="info-box">
              Complete these invoice details first: {missing.join(', ')}.{' '}
              <Link href={`/invoices/${invoice.id}`}>Open invoice {invoice.number}</Link>
            </div>
          )}
          {!loading && !invoices.length && (
            <p className="inline-help">
              No matching invoices. <Link href="/invoices/new">Create an invoice</Link> first.
            </p>
          )}
          <Button
            disabled={!invoice || busy || missing.length > 0}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await api<RecordDoc>(
                  '/api/form22',
                  send('POST', { invoiceId: selected }),
                );
                toast.success('Form 22 saved from invoice');
                router.push(`/form22/${result.id}`);
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Creating…' : 'Create & save Form 22'}
            <ArrowRight size={15} />
          </Button>
        </div>
      </section>
    </>
  );
}
