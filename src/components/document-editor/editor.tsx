'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Decimal from 'decimal.js';
import { useRouter } from 'next/navigation';
import { useForm, useFieldArray, useWatch, type FieldPath } from 'react-hook-form';
import {
  Plus,
  Trash2,
  Copy,
  ChevronDown,
  GripVertical,
  Save,
  Check,
  LoaderCircle,
  Printer,
  Download,
  ArrowUp,
  ArrowDown,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { useResource } from '@/hooks/use-resource';
import { useUser } from '@/components/layout/shell';
import { Loading, ErrorState, Field, Badge } from '@/components/ui/common';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { BackButton } from '@/components/ui/back-button';
import { ShareDocuments } from '@/components/whatsapp/share-documents';
import { Preview } from '@/components/document-preview/preview';
import { Form22FromInvoice } from './form22-from-invoice';
import { InvoiceVehicleDates } from './invoice-vehicle-dates';
import { MasterDialog } from '@/components/settings/master-dialog';
import { api, send } from '@/lib/client';
import { calculate } from '@/lib/calculations';
import { money, today, dateText } from '@/lib/format';
import { prepareSrkQuotation } from '@/config/srk-quotation';
import { emptyData, newLine, defaultTemplate, moduleKind, labels } from '@/config/defaults';
import type { DocumentData, RecordDoc, Snapshot, Party, Totals, Master } from '@/types/domain';
import type { Bootstrap, PageResult } from '@/types/client';
interface Values {
  number: string;
  customerId: string;
  date: string;
  dueDate: string;
  receivedDate: string;
  deliveryDate: string;
  templateId: string;
  data: DocumentData;
}
export function DocumentEditor({ module, id }: { module: string; id: string }) {
  const bootstrap = useResource<Bootstrap>('/api/bootstrap');
  const record = useResource<RecordDoc | null>(
    id === 'new' ? '/api/empty' : `/api/${module}/${id}`,
  );
  if (bootstrap.loading || (id !== 'new' && record.loading)) return <Loading />;
  if (bootstrap.error || !bootstrap.data || (id !== 'new' && record.error))
    return (
      <ErrorState
        message={bootstrap.error || record.error}
        retry={() => {
          void bootstrap.refresh();
          void record.refresh();
        }}
      />
    );
  if (module === 'form22' && id === 'new') return <Form22FromInvoice />;
  return (
    <EditorForm
      key={id}
      module={module}
      bootstrap={bootstrap.data}
      initial={id === 'new' ? null : record.data}
    />
  );
}
function EditorForm({
  module,
  bootstrap,
  initial,
}: {
  module: string;
  bootstrap: Bootstrap;
  initial: RecordDoc | null;
}) {
  const router = useRouter(),
    user = useUser(),
    kind = moduleKind(module);
  const locked = !!initial && initial.status !== 'DRAFT';
  const canEdit = !locked && user.permissions.includes(initial ? 'edit' : 'create');
  const d = emptyData();
  d.currency = bootstrap.general.currency;
  d.placeOfSupply = String(bootstrap.business.state ?? '');
  d.items = kind === 'FORM22' ? [] : [newLine()];
  d.terms = bootstrap.terms.find((t) => t.kind === kind && t.isDefault)?.text ?? '';
  const defaultLayout = bootstrap.templates.find((t) => t.kind === kind && t.isDefault)?.config
    .layout;
  if (
    (kind === 'QUOTATION' && defaultLayout === 'SRK_QUOTATION') ||
    (kind === 'INVOICE' && defaultLayout === 'SRK_INVOICE')
  )
    Object.assign(d, prepareSrkQuotation(d));
  for (const f of bootstrap.customFields.filter((f) => f.kind === kind && f.active))
    d.customFields[f.name] = f.type === 'checkbox' ? false : f.defaultValue;
  const defaultDate = today();
  const due = new Date(defaultDate);
  due.setUTCDate(
    due.getUTCDate() +
      (kind === 'QUOTATION' ? bootstrap.general.quotationDays : bootstrap.general.paymentDays),
  );
  const defaults: Values = initial
    ? {
        number: initial.number ?? '',
        customerId: initial.customerId,
        date: initial.date.slice(0, 10),
        dueDate: initial.dueDate?.slice(0, 10) ?? '',
        receivedDate: initial.receivedDate?.slice(0, 10) || initial.data.vehicle.receivedDate || '',
        deliveryDate: initial.deliveryDate?.slice(0, 10) || initial.data.vehicle.deliveryDate || '',
        templateId: initial.templateId ?? '',
        data: { ...initial.data, invoiceNumberMode: initial.data.invoiceNumberMode ?? 'AUTO' },
      }
    : {
        number: '',
        customerId: '',
        date: defaultDate,
        dueDate: kind === 'FORM22' ? '' : due.toISOString().slice(0, 10),
        receivedDate: '',
        deliveryDate: '',
        templateId: bootstrap.templates.find((t) => t.kind === kind && t.isDefault)?.id ?? '',
        data: d,
      };
  const { register, control, getValues, setValue } = useForm<Values>({ defaultValues: defaults });
  const values = useWatch({ control }) as Values;
  const chosenTemplate =
    bootstrap.templates.find((t) => t.id === values.templateId) ??
    (!values.templateId
      ? bootstrap.templates.find((t) => t.kind === kind && t.isDefault)
      : undefined);
  const selectedLayout = locked
    ? initial?.snapshot?.template.layout
    : chosenTemplate?.config.layout;
  const referenceLayout =
    (kind === 'QUOTATION' && selectedLayout === 'SRK_QUOTATION') ||
    (kind === 'INVOICE' && selectedLayout === 'SRK_INVOICE');
  const simpleReference =
    referenceLayout &&
    values.data.items.length === 1 &&
    values.data.charges.length === 0 &&
    values.data.discount === '0' &&
    new Decimal(values.data.items[0].quantity || 0).eq(1) &&
    new Decimal(values.data.items[0].discount || 0).isZero() &&
    new Decimal(values.data.items[0].cessRate || 0).isZero() &&
    !values.data.items[0].inclusive;
  const items = useFieldArray({ control, name: 'data.items' }),
    charges = useFieldArray({ control, name: 'data.charges' });
  const idRef = useRef(initial?.id ?? null),
    versionRef = useRef(initial?.version),
    savedRef = useRef(JSON.stringify(defaults)),
    savingRef = useRef(false);
  const [saveState, setSaveState] = useState(initial ? 'All changes saved' : 'New document'),
    [lastSaved, setLastSaved] = useState(''),
    [saveError, setSaveError] = useState(''),
    [tab, setTab] = useState('edit'),
    [ratio, setRatio] = useState(50),
    [confirm, setConfirm] = useState(''),
    [busy, setBusy] = useState(false),
    [customerOpen, setCustomerOpen] = useState(false),
    [customers, setCustomers] = useState(bootstrap.customers),
    [customerQuery, setCustomerQuery] = useState(''),
    [productQuery, setProductQuery] = useState(''),
    [history, setHistory] = useState<unknown[] | null>(null);
  const customerSearch = useResource<PageResult<Master>>(
    `/api/customers?active=true&limit=100&q=${encodeURIComponent(customerQuery)}`,
  );
  const productSearch = useResource<PageResult<Master>>(
    `/api/products?active=true&limit=100&q=${encodeURIComponent(productQuery)}`,
  );
  const products = productSearch.data?.records ?? bootstrap.products;
  useEffect(() => {
    if (customerSearch.data) setCustomers(customerSearch.data.records);
  }, [customerSearch.data]);
  const suggestion = useResource<{ number: string } | null>(
    ['INVOICE', 'QUOTATION'].includes(kind) && !locked
      ? `/api/${kind === 'INVOICE' ? 'invoice' : 'quotation'}-number?date=${values.date}`
      : '/api/empty',
  );
  useEffect(() => {
    if (
      ['INVOICE', 'QUOTATION'].includes(kind) &&
      !locked &&
      (values.data.invoiceNumberMode ?? 'AUTO') === 'AUTO' &&
      !/^[1-9][0-9]*$/.test(getValues('number')) &&
      suggestion.data?.number
    )
      setValue('number', suggestion.data.number);
  }, [kind, locked, values.data.invoiceNumberMode, suggestion.data, getValues, setValue]);
  const layoutRef = useRef<HTMLDivElement>(null);
  const saveLatest = useRef<() => void>(() => {});
  const save = useCallback(
    async (manual = false): Promise<string | null> => {
      if (!canEdit) return idRef.current;
      if (savingRef.current) {
        if (manual) toast.info('A save is in progress. Please retry once it completes.');
        return null;
      }
      const v = structuredClone(getValues());
      if (!v.customerId && !simpleReference) {
        if (manual) toast.error('Select a customer first.');
        return null;
      }
      if (simpleReference && !v.data.customer.billingAddress?.trim()) {
        if (manual) toast.error('Enter the To address.');
        return null;
      }
      if (
        simpleReference &&
        manual &&
        (!v.data.items[0].name.trim() || !new Decimal(v.data.items[0].price || 0).gt(0))
      ) {
        toast.error('Enter the purpose and an amount greater than zero.');
        return null;
      }
      let fingerprint = JSON.stringify(v);
      if (idRef.current && fingerprint === savedRef.current) return idRef.current;
      savingRef.current = true;
      setSaveState('Saving…');
      setSaveError('');
      let succeeded = false;
      try {
        const result = await api<RecordDoc>(
          `/api/${module}${idRef.current ? '/' + idRef.current : ''}`,
          send(idRef.current ? 'PATCH' : 'POST', {
            ...v,
            kind,
            dueDate: v.dueDate || null,
            receivedDate: kind === 'INVOICE' ? v.receivedDate || null : undefined,
            deliveryDate: kind === 'INVOICE' ? v.deliveryDate || null : undefined,
            templateId: v.templateId || null,
            version: versionRef.current,
          }),
        );
        idRef.current = result.id;
        versionRef.current = result.version;
        if (v.customerId !== result.customerId) setValue('customerId', result.customerId);
        if (
          ['INVOICE', 'QUOTATION'].includes(kind) &&
          getValues('number') === v.number &&
          getValues('data.invoiceNumberMode') === v.data.invoiceNumberMode
        )
          setValue('number', result.number ?? '');
        fingerprint = JSON.stringify({
          ...v,
          customerId: result.customerId,
          number: ['INVOICE', 'QUOTATION'].includes(kind) ? (result.number ?? '') : v.number,
        });
        savedRef.current = fingerprint;
        succeeded = true;
        setSaveState(
          JSON.stringify(getValues()) === fingerprint ? 'All changes saved' : 'Unsaved changes',
        );
        setLastSaved(
          new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        );
        if (!initial) window.history.replaceState(null, '', `/${module}/${result.id}`);
        if (manual) toast.success('Document saved');
        return result.id;
      } catch (e) {
        setSaveState('Changes not saved');
        setSaveError((e as Error).message);
        if (manual) toast.error((e as Error).message);
        return null;
      } finally {
        savingRef.current = false;
        if (succeeded && JSON.stringify(getValues()) !== savedRef.current)
          setTimeout(() => saveLatest.current(), 300);
      }
    },
    [canEdit, getValues, setValue, initial, kind, module, simpleReference],
  );
  useEffect(() => {
    saveLatest.current = () => void save();
  }, [save]);
  useEffect(() => {
    if (!canEdit) return;
    const fingerprint = JSON.stringify(values);
    if (fingerprint === savedRef.current) return;
    setSaveState('Unsaved changes');
    const timer = setTimeout(() => void save(), 1200);
    return () => clearTimeout(timer);
  }, [values, canEdit, save]);
  useEffect(() => {
    const dirty = () => canEdit && JSON.stringify(getValues()) !== savedRef.current;
    const unload = (e: BeforeUnloadEvent) => {
      if (dirty()) {
        e.preventDefault();
      }
    };
    const click = (e: MouseEvent) => {
      const link = (e.target as HTMLElement).closest('a');
      if (
        link &&
        link.target !== '_blank' &&
        !link.href.includes('/api/') &&
        dirty() &&
        !window.confirm('Some changes are not saved. Leave this editor?')
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
    };
  }, [canEdit, getValues]);
  let totals: Totals | null = null,
    calculationError = '';
  try {
    totals = calculate(values.data, String(bootstrap.business.state ?? ''));
  } catch (e) {
    calculationError = (e as Error).message;
  }
  const snapshot: Snapshot =
    locked && initial?.snapshot
      ? initial.snapshot
      : {
          data: values.data,
          company: initial?.sourceCompany ?? bootstrap.business,
          template: chosenTemplate?.config ?? defaultTemplate(kind),
          totals: totals ?? calculate(emptyData(), ' '),
          bank: bootstrap.banks.find((b) => b.id === values.data.bankId),
        };
  const input = (name: FieldPath<Values>, label: string, type = 'text', required = false) => (
    <Field key={name} label={label} required={required}>
      <input
        type={type}
        step={type === 'number' ? 'any' : undefined}
        {...register(name, { required })}
        disabled={!canEdit}
        readOnly={
          !!initial?.invoiceId &&
          (name.startsWith('data.customer.') ||
            [
              'date',
              'data.vehicle.chassis',
              'data.vehicle.engineNumber',
              'data.vehicle.motorNumber',
              'data.vehicle.linkedInvoice',
              'data.vehicle.receivedDate',
              'data.vehicle.deliveryDate',
            ].includes(name))
        }
      />
    </Field>
  );
  const area = (name: FieldPath<Values>, label: string) => (
    <Field key={name} label={label}>
      <textarea {...register(name)} disabled={!canEdit} />
    </Field>
  );
  const section = (title: string, children: React.ReactNode, open = true) => (
    <details className="form-section" open={open}>
      <summary>
        {title}
        <ChevronDown size={14} />
      </summary>
      <div className="form-section-body">{children}</div>
    </details>
  );
  async function perform(action: string) {
    setBusy(true);
    try {
      const id = locked ? idRef.current : await save(true);
      if (!id) return;
      const result = await api<RecordDoc>(
        `/api/${module}/${id}/${action}`,
        send('POST', action === 'status' ? { status: confirm } : {}),
      );
      toast.success(action === 'convert' ? 'Invoice created' : 'Document updated');
      savedRef.current = JSON.stringify(getValues());
      if (action === 'convert') router.push(`/invoices/${result.id}`);
      else {
        window.history.replaceState(null, '', `/${module}/${id}`);
        window.location.reload();
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setConfirm('');
    }
  }
  async function output(action: 'print' | 'pdf') {
    const popup = action === 'print' ? window.open('about:blank', '_blank') : null;
    setBusy(true);
    try {
      const id = locked ? idRef.current : await save(true);
      if (!id) {
        popup?.close();
        return;
      }
      if (action === 'print') {
        if (popup && !popup.closed) popup.location.replace(`/print/${module}/${id}`);
        else if (!popup) toast.error('Allow a new browser window to print this document.');
      } else {
        const response = await fetch(`/api/${module}/${id}/pdf`, {
          signal: AbortSignal.timeout(45000),
        });
        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error?.message ?? 'PDF generation failed.');
        }
        const url = URL.createObjectURL(await response.blob());
        const a = document.createElement('a');
        a.href = url;
        a.download =
          response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ??
          `${labels[kind]}.pdf`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch (e) {
      popup?.close();
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading" style={{ marginBottom: 16 }}>
        <div>
          <h1>
            {(['INVOICE', 'QUOTATION'].includes(kind) ? values.number : initial?.number) ||
              `New ${labels[kind].toLowerCase()}`}
          </h1>
          <p>
            {locked
              ? 'Issued documents preserve their original data and layout.'
              : 'Prepare the details. Your document updates as you type.'}
          </p>
          {initial?.invoiceId && (
            <p className="inline-help">
              Created from{' '}
              <a href={`/invoices/${initial.invoiceId}`}>
                invoice {values.data.vehicle.linkedInvoice || initial.number}
              </a>
              . Customer and vehicle identifiers follow the invoice.
            </p>
          )}
        </div>
        <Badge status={initial?.status ?? (idRef.current ? 'DRAFT' : 'NEW')} />
      </div>
      <div className="editor-toolbar">
        <BackButton href={`/${module}`} label={`Back to ${module}`} />
        <span className="save-status">
          {saveState === 'Saving…' ? (
            <LoaderCircle size={12} className="spin" />
          ) : (
            <Check size={12} />
          )}{' '}
          {locked ? 'Read only' : saveState}
          {lastSaved && ` · ${lastSaved}`}
        </span>
        <select
          aria-label="Select document template"
          {...register('templateId')}
          disabled={!canEdit}
          style={{ width: 170, minHeight: 32, fontSize: 12 }}
        >
          <option value="">Default template</option>
          {bootstrap.templates
            .filter((t) => t.kind === kind)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </select>
        {canEdit && kind === 'FORM22' && initial?.invoiceId && (
          <Button
            variant="outline"
            disabled={busy || saveState === 'Saving…'}
            onClick={async () => {
              setBusy(true);
              try {
                if (!(await save(true))) return;
                await api('/api/form22', send('POST', { invoiceId: initial.invoiceId }));
                window.location.reload();
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw size={13} />
            Refresh from invoice
          </Button>
        )}
        {canEdit && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || saveState === 'Saving…'}
            onClick={() => save(true)}
          >
            <Save size={13} /> Save document
          </Button>
        )}
        {idRef.current && (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || saveState === 'Saving…'}
              onClick={() => output('print')}
            >
              <Printer size={13} /> Print
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || saveState === 'Saving…'}
              onClick={() => output('pdf')}
            >
              <Download size={13} /> PDF
            </Button>
          </>
        )}
        {idRef.current &&
          kind !== 'FORM22' &&
          user.permissions.includes('whatsapp') &&
          user.permissions.includes('exports') && (
            <ShareDocuments
              documents={[
                {
                  id: idRef.current,
                  number:
                    (['INVOICE', 'QUOTATION'].includes(kind) ? values.number : initial?.number) ||
                    'Unnumbered',
                  customerName: values.data.customer.name,
                  phone: values.data.customer.phone,
                  status: initial?.status ?? 'DRAFT',
                },
              ]}
              beforeShare={async () => {
                if (canEdit && !(await save(true)))
                  throw new Error('Save the document before sharing.');
              }}
              disabled={busy || saveState === 'Saving…'}
            />
          )}
        {canEdit && user.permissions.includes(kind === 'FORM22' ? 'form22.issue' : 'issue') && (
          <Button size="sm" disabled={busy} onClick={() => setConfirm('issue')}>
            Issue document
          </Button>
        )}
        {initial?.kind === 'QUOTATION' &&
          initial.status === 'SENT' &&
          user.permissions.includes('issue') && (
            <>
              <Button size="sm" onClick={() => setConfirm('ACCEPTED')}>
                Accept
              </Button>
              <Button size="sm" variant="outline" onClick={() => setConfirm('REJECTED')}>
                Reject
              </Button>
            </>
          )}
        {initial?.kind === 'QUOTATION' &&
          initial.status === 'ACCEPTED' &&
          user.permissions.includes('create') && (
            <Button size="sm" onClick={() => setConfirm('convert')}>
              Convert to invoice
            </Button>
          )}
        {initial?.kind === 'INVOICE' && initial.status === 'ISSUED' && (
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              try {
                setHistory(await api<unknown[]>(`/api/invoices/${initial.id}/payments`));
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          >
            Payment history
          </Button>
        )}
      </div>
      {saveError && (
        <div className="error-box" role="alert">
          {saveError}{' '}
          <button className="text-link" onClick={() => save(true)}>
            Retry save
          </button>
        </div>
      )}
      {calculationError && <div className="error-box">{calculationError}</div>}
      <div className="editor-mobile-tabs">
        <button className={tab === 'edit' ? 'active' : ''} onClick={() => setTab('edit')}>
          Edit details
        </button>
        <button className={tab === 'preview' ? 'active' : ''} onClick={() => setTab('preview')}>
          Document preview
        </button>
      </div>
      <div
        className="editor-layout"
        data-tab={tab}
        ref={layoutRef}
        style={{ gridTemplateColumns: `minmax(0,${ratio}fr) 8px minmax(0,${100 - ratio}fr)` }}
      >
        <div className="editor-form">
          {['INVOICE', 'QUOTATION'].includes(kind) &&
            section(
              `${labels[kind]} number`,
              <>
                <Field label={`${labels[kind]} number`}>
                  <input
                    aria-label={`${labels[kind]} number`}
                    inputMode="numeric"
                    value={
                      values.number ||
                      ((values.data.invoiceNumberMode ?? 'AUTO') === 'AUTO'
                        ? suggestion.data?.number
                        : '') ||
                      ''
                    }
                    readOnly={!canEdit || (values.data.invoiceNumberMode ?? 'AUTO') === 'AUTO'}
                    maxLength={64}
                    onChange={(event) =>
                      setValue('number', event.target.value, { shouldDirty: true })
                    }
                  />
                </Field>
                {canEdit &&
                  ((values.data.invoiceNumberMode ?? 'AUTO') === 'AUTO' ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setValue('number', values.number || suggestion.data?.number || '');
                        setValue('data.invoiceNumberMode', 'MANUAL', { shouldDirty: true });
                      }}
                    >
                      Edit number
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setValue('number', '');
                        setValue('data.invoiceNumberMode', 'AUTO', { shouldDirty: true });
                        void suggestion.refresh();
                      }}
                    >
                      Use automatic number
                    </Button>
                  ))}
                <p className="inline-help">
                  {locked
                    ? 'This number is locked because the document has been issued.'
                    : 'Automatic numbers are confirmed when the document is saved. You can edit the number before issuing.'}
                </p>
              </>,
            )}
          {kind === 'INVOICE' &&
            section(
              'Vehicle dates for Form 22 A',
              locked && initial ? (
                <InvoiceVehicleDates
                  id={initial.id}
                  receivedDate={defaults.receivedDate}
                  deliveryDate={defaults.deliveryDate}
                  invoiceDate={values.date}
                  editable={user.permissions.includes('edit') && initial.status !== 'CANCELLED'}
                />
              ) : (
                <>
                  <div className="form-grid">
                    {input('receivedDate', 'Vehicle received date', 'date')}
                    {input('deliveryDate', 'Vehicle delivery date', 'date')}
                  </div>
                  <p className="inline-help">
                    Enter the received date here before generating Form 22 A. Delivery defaults to
                    the invoice date when left blank.
                  </p>
                </>
              ),
            )}
          {kind === 'FORM22' &&
            initial?.invoiceId &&
            section(
              'Dates copied from invoice',
              <>
                <div className="form-grid">
                  {input('data.vehicle.receivedDate', 'Vehicle received date', 'date')}
                  {input('data.vehicle.deliveryDate', 'Vehicle delivery date', 'date')}
                </div>
                <p className="inline-help">
                  Update the vehicle dates on the{' '}
                  <a href={`/invoices/${initial.invoiceId}`}>linked invoice</a> to refresh this
                  form.
                </p>
              </>,
            )}
          {simpleReference && (
            <>
              {section(
                kind === 'INVOICE' ? 'Invoice details' : 'Quotation details',
                <>
                  <Field label="GST treatment">
                    <select
                      aria-label="GST treatment"
                      value={values.data.gstMode ?? 'GST'}
                      disabled={!canEdit}
                      onChange={(event) => {
                        const mode = event.target.value as 'GST' | 'NON_GST';
                        setValue('data.gstMode', mode, { shouldDirty: true });
                        setValue(
                          'data.invoiceType',
                          mode === 'NON_GST' ? 'Commercial Invoice' : 'Tax Invoice',
                          { shouldDirty: true },
                        );
                        if (mode === 'NON_GST')
                          setValue('data.reverseCharge', false, { shouldDirty: true });
                      }}
                    >
                      <option value="GST">GST</option>
                      <option value="NON_GST">Non-GST</option>
                    </select>
                  </Field>
                  <Field label="To address" required>
                    <textarea
                      aria-label="To address"
                      maxLength={5000}
                      rows={6}
                      placeholder={
                        'Customer / company name\nStreet address\nCity, state and PIN code'
                      }
                      disabled={!canEdit}
                      value={values.data.customer.billingAddress ?? ''}
                      onChange={(event) => {
                        const address = event.target.value;
                        const recipient = address.trim().split(/\r?\n/)[0].slice(0, 200);
                        if (recipient !== getValues('data.customer.name')) {
                          setValue('data.customer.phone', '');
                          setValue('data.customer.email', '');
                          setValue('data.customer.gstin', '');
                        }
                        setValue('data.customer.billingAddress', address, { shouldDirty: true });
                        setValue(
                          'data.customer.name',
                          address.trim().split(/\r?\n/)[0].slice(0, 200),
                          { shouldDirty: true },
                        );
                        setValue('customerId', '', { shouldDirty: true });
                      }}
                    />
                  </Field>
                  {kind === 'INVOICE' && (
                    <>
                      <Field label="Customer GSTIN (optional)">
                        <input
                          aria-label="Customer GSTIN (optional)"
                          placeholder="36DDLPA4640D1ZW"
                          maxLength={15}
                          {...register('data.customer.gstin', {
                            onBlur: (e) =>
                              setValue('data.customer.gstin', e.target.value.trim().toUpperCase(), {
                                shouldDirty: true,
                              }),
                          })}
                          disabled={!canEdit}
                        />
                      </Field>
                      <p className="inline-help">Leave this blank if the customer has no GSTIN.</p>
                      {values.data.customer.gstin && canEdit && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setValue('data.customer.gstin', '', { shouldDirty: true })}
                        >
                          Clear customer GSTIN
                        </Button>
                      )}
                    </>
                  )}
                  <Field label="Purpose / description" required>
                    <textarea
                      aria-label="Purpose / description"
                      rows={4}
                      maxLength={300}
                      placeholder="HALF-CLOSED CONTAINER ON PARTNER…"
                      {...register('data.items.0.name')}
                      disabled={!canEdit}
                    />
                  </Field>
                  <Field
                    label={values.data.gstMode === 'NON_GST' ? 'Amount' : 'Amount (before GST)'}
                    required
                  >
                    <input
                      aria-label={
                        values.data.gstMode === 'NON_GST' ? 'Amount' : 'Amount (before GST)'
                      }
                      type="number"
                      min="0.01"
                      step="0.01"
                      placeholder="70000"
                      {...register('data.items.0.price')}
                      disabled={!canEdit}
                    />
                  </Field>
                  {kind === 'INVOICE' && (
                    <div className="form-grid">
                      {input('data.vehicle.chassis', 'Chassis number')}
                      {input('data.vehicle.engineNumber', 'Engine number')}
                    </div>
                  )}
                  <p className="inline-help">
                    {values.data.gstMode === 'NON_GST'
                      ? 'No tax is added. The total equals the entered amount.'
                      : 'GST is added to the entered amount. Tax and amount in words are calculated automatically.'}
                  </p>
                  {totals && (
                    <div
                      className="totals-box"
                      aria-label={kind === 'INVOICE' ? 'Invoice totals' : 'Quotation totals'}
                    >
                      <div>
                        <span>Amount</span>
                        <strong>{money(totals.taxable, values.data.currency)}</strong>
                      </div>
                      {values.data.gstMode !== 'NON_GST' && (
                        <>
                          {totals.sgst !== '0.00' && (
                            <div>
                              <span>SGST</span>
                              <strong>{money(totals.sgst, values.data.currency)}</strong>
                            </div>
                          )}
                          {totals.cgst !== '0.00' && (
                            <div>
                              <span>CGST</span>
                              <strong>{money(totals.cgst, values.data.currency)}</strong>
                            </div>
                          )}
                          {totals.igst !== '0.00' && (
                            <div>
                              <span>IGST</span>
                              <strong>{money(totals.igst, values.data.currency)}</strong>
                            </div>
                          )}
                          {totals.cess !== '0.00' && (
                            <div>
                              <span>Cess</span>
                              <strong>{money(totals.cess, values.data.currency)}</strong>
                            </div>
                          )}
                        </>
                      )}
                      <div>
                        <span>Total</span>
                        <strong>{money(totals.total, values.data.currency)}</strong>
                      </div>
                    </div>
                  )}
                </>,
              )}
              {section(
                'Date, tax & vehicle details',
                <>
                  <div className="form-grid">
                    {input('date', kind === 'INVOICE' ? 'Invoice date' : 'Quotation date', 'date')}
                    {input('dueDate', kind === 'INVOICE' ? 'Due date' : 'Valid until', 'date')}
                    {values.data.gstMode !== 'NON_GST' &&
                      input('data.items.0.taxRate', 'GST rate %', 'number')}
                    {input('data.items.0.hsn', 'HSN code')}
                    {input('data.placeOfSupply', 'Place of supply')}
                    {kind !== 'INVOICE' && (
                      <>
                        {input('data.vehicle.chassis', 'Chassis number')}
                        {input('data.vehicle.engineNumber', 'Engine number')}
                      </>
                    )}
                    {input('data.customer.phone', 'Customer WhatsApp phone', 'tel')}
                  </div>
                  {area('data.terms', 'Terms & conditions')}
                  {area('data.notes', 'Notes')}
                </>,
                false,
              )}
            </>
          )}
          {!simpleReference && (
            <>
              {section(
                'Document information',
                <div className="form-grid">
                  {input('date', 'Document date', 'date', true)}
                  {input('dueDate', kind === 'QUOTATION' ? 'Valid until' : 'Due date', 'date')}
                  {kind !== 'FORM22' && (
                    <Field label="GST treatment">
                      <select
                        aria-label="GST treatment"
                        value={values.data.gstMode ?? 'GST'}
                        disabled={!canEdit}
                        onChange={(e) => {
                          const mode = e.target.value as 'GST' | 'NON_GST';
                          setValue('data.gstMode', mode, { shouldDirty: true });
                          setValue(
                            'data.invoiceType',
                            mode === 'NON_GST' ? 'Commercial Invoice' : 'Tax Invoice',
                            { shouldDirty: true },
                          );
                          if (mode === 'NON_GST')
                            setValue('data.reverseCharge', false, { shouldDirty: true });
                        }}
                      >
                        <option value="GST">GST</option>
                        <option value="NON_GST">Non-GST</option>
                      </select>
                    </Field>
                  )}
                  {kind !== 'FORM22' && values.data.gstMode !== 'NON_GST' && (
                    <Field label="Invoice type">
                      <select {...register('data.invoiceType')} disabled={!canEdit}>
                        {['Tax Invoice', 'Bill of Supply', 'Commercial Invoice'].map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </Field>
                  )}
                  {input('data.reference', 'Reference number')}
                  {input('data.poNumber', 'Purchase order number')}
                  {input('data.poDate', 'Purchase order date', 'date')}
                  {input('data.currency', 'Currency')}
                  {input('data.placeOfSupply', 'Place of supply')}
                  {input(
                    'data.subject',
                    kind === 'QUOTATION' ? 'Subject / project title' : 'Subject',
                  )}
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      {...register('data.reverseCharge')}
                      disabled={!canEdit || values.data.gstMode === 'NON_GST'}
                    />{' '}
                    Reverse charge
                  </label>
                </div>,
              )}
              {section(
                'Customer information',
                <>
                  {canEdit && (
                    <Field label="Search customers">
                      <input
                        value={customerQuery}
                        onChange={(e) => setCustomerQuery(e.target.value)}
                        placeholder="Search all active customers…"
                      />
                    </Field>
                  )}
                  <Field label="Select customer" required>
                    <select
                      aria-label="Select customer"
                      {...register('customerId')}
                      disabled={!canEdit || !!initial?.invoiceId}
                      onChange={(e) => {
                        setValue('customerId', e.target.value);
                        const c = customers.find((c) => c.id === e.target.value);
                        if (c)
                          setValue('data.customer', {
                            ...c.data,
                            name: c.name,
                            email: c.email,
                            phone: c.phone,
                            gstin: c.gstin,
                          } as Party);
                      }}
                    >
                      <option value="">Choose a customer</option>
                      {values.customerId && !customers.some((c) => c.id === values.customerId) && (
                        <option value={values.customerId}>{values.data.customer.name}</option>
                      )}
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {canEdit && user.permissions.includes('settings') && (
                    <Button variant="ghost" size="sm" onClick={() => setCustomerOpen(true)}>
                      <Plus size={12} /> New customer
                    </Button>
                  )}
                  <div className="form-grid">
                    {input('data.customer.name', 'Customer name', 'text', true)}
                    {input('data.customer.companyName', 'Company name')}
                    {input('data.customer.email', 'Email', 'email')}
                    {input('data.customer.phone', 'Phone', 'tel')}
                    {input('data.customer.gstin', 'GSTIN')}
                    {input('data.customer.pan', 'PAN')}
                    {input('data.customer.state', 'State')}
                    {input('data.customer.city', 'City')}
                    {input('data.customer.pin', 'PIN code')}
                    {input('data.customer.country', 'Country')}
                  </div>
                  {area('data.customer.billingAddress', 'Billing address')}
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      onChange={(e) => {
                        if (e.target.checked)
                          setValue(
                            'data.customer.shippingAddress',
                            values.data.customer.billingAddress ?? '',
                          );
                      }}
                    />{' '}
                    Copy billing address to shipping
                  </label>
                  {area('data.customer.shippingAddress', 'Shipping address')}
                </>,
              )}
              {kind !== 'FORM22' &&
                section(
                  'Products & services',
                  <>
                    {canEdit && (
                      <>
                        <Field label="Search products">
                          <input
                            value={productQuery}
                            onChange={(e) => setProductQuery(e.target.value)}
                            placeholder="Search all active products…"
                          />
                        </Field>
                        <Field label="Add from product master">
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              const p = products.find((p) => p.id === e.target.value);
                              if (p) {
                                const line = {
                                  ...newLine(),
                                  ...p.data,
                                  id: crypto.randomUUID(),
                                  name: p.name,
                                  sku: p.sku ?? '',
                                  price: String(p.data.price ?? 0),
                                  taxRate: String(p.data.taxRate ?? 0),
                                };
                                if (items.fields.length === 1 && !getValues('data.items.0.name'))
                                  items.update(0, line);
                                else items.append(line);
                              }
                              e.target.value = '';
                            }}
                          >
                            <option value="">Select product…</option>
                            {products.map((p) => (
                              <option value={p.id} key={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </>
                    )}
                    {items.fields.map((item, i) => (
                      <div className="editor-item" key={item.id}>
                        <div className="item-head">
                          <span>ITEM {i + 1}</span>
                          {canEdit && (
                            <div className="item-actions">
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Move item up"
                                disabled={i === 0}
                                onClick={() => items.move(i, i - 1)}
                              >
                                <ArrowUp size={12} />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Move item down"
                                disabled={i === items.fields.length - 1}
                                onClick={() => items.move(i, i + 1)}
                              >
                                <ArrowDown size={12} />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Duplicate item"
                                onClick={() =>
                                  items.insert(i + 1, {
                                    ...getValues(`data.items.${i}`),
                                    id: crypto.randomUUID(),
                                  })
                                }
                              >
                                <Copy size={12} />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Remove item"
                                onClick={() => items.remove(i)}
                              >
                                <Trash2 size={12} />
                              </Button>
                            </div>
                          )}
                        </div>
                        <div className="item-fields">
                          <div className="item-name">
                            {input(`data.items.${i}.name`, 'Product / service', 'text', true)}
                            {area(`data.items.${i}.description`, 'Description')}
                            {canEdit && user.permissions.includes('settings') && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={async () => {
                                  const line = getValues(`data.items.${i}`);
                                  if (!line.sku) {
                                    toast.error('Enter a SKU before saving this product.');
                                    return;
                                  }
                                  try {
                                    await api(
                                      '/api/products',
                                      send('POST', { ...line, active: true }),
                                    );
                                    toast.success('Product saved to master');
                                    void productSearch.refresh();
                                  } catch (e) {
                                    toast.error((e as Error).message);
                                  }
                                }}
                              >
                                Save to product master
                              </Button>
                            )}
                          </div>
                          {input(`data.items.${i}.quantity`, 'Quantity', 'number', true)}
                          {input(`data.items.${i}.unit`, 'Unit')}
                          {input(`data.items.${i}.price`, 'Unit price', 'number', true)}
                          {input(`data.items.${i}.sku`, 'SKU')}
                          {input(`data.items.${i}.hsn`, 'HSN / SAC')}
                          {values.data.gstMode !== 'NON_GST' && (
                            <>
                              {input(`data.items.${i}.taxRate`, 'Tax rate %', 'number')}
                              {input(`data.items.${i}.cessRate`, 'Cess %', 'number')}
                            </>
                          )}
                          <Field label="Discount type">
                            <select
                              {...register(`data.items.${i}.discountType`)}
                              disabled={!canEdit}
                            >
                              <option value="PERCENT">Percentage</option>
                              <option value="FIXED">Fixed</option>
                            </select>
                          </Field>
                          {input(`data.items.${i}.discount`, 'Discount', 'number')}
                        </div>
                        {values.data.gstMode !== 'NON_GST' && (
                          <>
                            <label className="checkbox-row">
                              <input
                                type="checkbox"
                                {...register(`data.items.${i}.inclusive`)}
                                disabled={!canEdit}
                              />{' '}
                              Tax inclusive pricing
                            </label>
                            <label className="checkbox-row">
                              <input
                                type="checkbox"
                                {...register(`data.items.${i}.exempt`)}
                                disabled={!canEdit}
                              />{' '}
                              Exempt supply
                            </label>
                          </>
                        )}
                        <p className="inline-help">
                          Line total: {money(totals?.lines[i]?.total ?? '0', values.data.currency)}
                        </p>
                      </div>
                    ))}
                    {canEdit && (
                      <Button variant="outline" size="sm" onClick={() => items.append(newLine())}>
                        <Plus size={13} /> Add line item
                      </Button>
                    )}
                  </>,
                )}
              {kind !== 'FORM22' &&
                section(
                  'Charges, discounts & totals',
                  <>
                    {charges.fields.map((c, i) => (
                      <div className="form-grid" key={c.id}>
                        {input(`data.charges.${i}.name`, 'Charge name')}
                        {input(`data.charges.${i}.amount`, 'Amount', 'number')}
                        {values.data.gstMode !== 'NON_GST' &&
                          input(`data.charges.${i}.taxRate`, 'Tax rate %', 'number')}
                        <Button
                          variant="ghost"
                          disabled={!canEdit}
                          onClick={() => charges.remove(i)}
                        >
                          Remove charge
                        </Button>
                      </div>
                    ))}
                    {canEdit && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          charges.append({
                            name: 'Shipping',
                            amount: '0',
                            taxRate: '0',
                            inclusive: false,
                          })
                        }
                      >
                        Add charge
                      </Button>
                    )}
                    <div className="form-grid">
                      <Field label="Document discount type">
                        <select {...register('data.discountType')} disabled={!canEdit}>
                          <option value="FIXED">Fixed amount</option>
                          <option value="PERCENT">Percentage</option>
                        </select>
                      </Field>
                      {input('data.discount', 'Document discount', 'number')}
                      {input('data.roundOff', 'Round off', 'number')}
                    </div>
                    <div className="totals-box">
                      {totals &&
                        [
                          ['Gross subtotal', totals.gross],
                          [
                            'Discounts',
                            new Decimal(totals.itemDiscount)
                              .plus(totals.invoiceDiscount)
                              .toFixed(2),
                          ],
                          [
                            values.data.gstMode === 'NON_GST' ? 'Net amount' : 'Taxable',
                            totals.taxable,
                          ],
                          ['CGST', totals.cgst],
                          ['SGST', totals.sgst],
                          ['IGST', totals.igst],
                          ['Cess', totals.cess],
                          ['Charges', totals.charges],
                          ['Grand total', totals.total],
                        ]
                          .filter(
                            ([label]) =>
                              values.data.gstMode !== 'NON_GST' ||
                              !['CGST', 'SGST', 'IGST', 'Cess'].includes(label),
                          )
                          .map(([l, v]) => (
                            <div key={l}>
                              <span>{l}</span>
                              <span>{money(v, values.data.currency)}</span>
                            </div>
                          ))}
                    </div>
                    {initial?.paid && (
                      <p className="inline-help">
                        Paid {money(initial.paid, values.data.currency)} · Outstanding{' '}
                        {money(initial.balance ?? '0', values.data.currency)}
                      </p>
                    )}
                  </>,
                )}
              {kind === 'FORM22' && (
                <>
                  {section(
                    'Manufacturer information',
                    <div className="form-grid">
                      {[
                        'name',
                        'address',
                        'identification',
                        'representative',
                        'designation',
                        'signatory',
                      ].map((k) =>
                        input(
                          `data.manufacturer.${k}`,
                          k.replace(/^./, (c) => c.toUpperCase()),
                        ),
                      )}
                    </div>,
                  )}
                  {section(
                    'Vehicle information',
                    <div className="form-grid">
                      {[
                        'make',
                        'model',
                        'variant',
                        'category',
                        'class',
                        'type',
                        'chassis',
                        'engineNumber',
                        'motorNumber',
                        'fuel',
                        'color',
                        'manufacturingMonth',
                        'manufacturingYear',
                        'engineCapacity',
                        'motorPower',
                        'emissionStandard',
                        'typeApproval',
                        'placeOfIssue',
                        'regulatoryStandards',
                        'complianceDetails',
                        'linkedInvoice',
                      ].map((k) =>
                        input(
                          `data.vehicle.${k}`,
                          k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()),
                        ),
                      )}
                    </div>,
                  )}
                </>
              )}
              {section(
                'Terms, payment & additional details',
                <>
                  <Field label="Terms preset">
                    <select
                      disabled={!canEdit}
                      defaultValue=""
                      onChange={(e) => {
                        const t = bootstrap.terms.find((t) => t.id === e.target.value);
                        if (t) setValue('data.terms', t.text);
                      }}
                    >
                      <option value="">Choose a preset…</option>
                      {bootstrap.terms
                        .filter((t) => t.kind === kind)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                  {area('data.terms', 'Terms and conditions')}
                  {area('data.paymentTerms', 'Payment terms')}
                  {area('data.deliveryTerms', 'Delivery terms')}
                  {area('data.warranty', 'Warranty')}
                  {area('data.notes', 'Customer notes')}
                  {area('data.internalNotes', 'Internal notes · never printed')}
                  <Field label="Bank account">
                    <select {...register('data.bankId')} disabled={!canEdit}>
                      <option value="">No bank account</option>
                      {bootstrap.banks.map((b) => (
                        <option key={String(b.id)} value={String(b.id)}>
                          {String(b.name)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Supporting attachment">
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp"
                      disabled={!canEdit}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const form = new FormData();
                        form.set('file', file);
                        try {
                          const f = await api<{ id: string; name: string }>('/api/uploads', {
                            method: 'POST',
                            body: form,
                          });
                          setValue(`data.customFields.attachment_${f.id}`, f.name);
                          toast.success('Attachment uploaded');
                        } catch (e) {
                          toast.error((e as Error).message);
                        }
                      }}
                    />
                  </Field>
                  {Object.entries(values.data.customFields)
                    .filter(([k]) => k.startsWith('attachment_'))
                    .map(([k, v]) => (
                      <p key={k}>
                        <a className="text-link" href={`/api/uploads/${k.slice(11)}`}>
                          {String(v)}
                        </a>
                      </p>
                    ))}
                </>,
                false,
              )}
            </>
          )}
          {bootstrap.customFields.some((f) => f.kind === kind && f.active) &&
            section(
              'Custom fields',
              <>
                {bootstrap.customFields
                  .filter((f) => f.kind === kind && f.active)
                  .map((f) => (
                    <Field label={f.label} required={f.required} key={f.id}>
                      {f.type === 'select' ? (
                        <select {...register(`data.customFields.${f.name}`)} disabled={!canEdit}>
                          {f.options.map((o) => (
                            <option key={o}>{o}</option>
                          ))}
                        </select>
                      ) : f.type === 'textarea' ? (
                        <textarea
                          {...register(`data.customFields.${f.name}`)}
                          disabled={!canEdit}
                        />
                      ) : (
                        <input
                          type={f.type}
                          {...register(`data.customFields.${f.name}`, { required: f.required })}
                          disabled={!canEdit}
                        />
                      )}
                    </Field>
                  ))}
              </>,
            )}
        </div>
        <div
          className="editor-divider"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize editor panels"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setRatio((r) => Math.max(30, r - 2));
            if (e.key === 'ArrowRight') setRatio((r) => Math.min(70, r + 2));
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.buttons !== 1) return;
            const rect = layoutRef.current?.getBoundingClientRect();
            if (rect)
              setRatio(Math.max(30, Math.min(70, ((e.clientX - rect.left) / rect.width) * 100)));
          }}
        >
          <GripVertical size={12} />
        </div>
        <Preview
          doc={{
            number:
              (['INVOICE', 'QUOTATION'].includes(kind)
                ? values.number ||
                  ((values.data.invoiceNumberMode ?? 'AUTO') === 'AUTO'
                    ? suggestion.data?.number
                    : '')
                : initial?.number) || null,
            date: values.date,
            dueDate: values.dueDate || null,
            status: initial?.status ?? 'DRAFT',
            kind,
          }}
          snapshot={snapshot}
          onPrint={() => void output('print')}
          onDownload={() => void output('pdf')}
          outputDisabled={busy || saveState === 'Saving…'}
          module={module}
          id={idRef.current ?? undefined}
        />
      </div>
      <MasterDialog
        type="customers"
        open={customerOpen}
        onOpenChange={setCustomerOpen}
        onSaved={(c) => {
          setCustomers((s) => [...s, c]);
          setValue('customerId', c.id);
          setValue('data.customer', { ...c.data, name: c.name } as Party);
        }}
      />
      <Modal
        open={!!confirm}
        onOpenChange={() => setConfirm('')}
        title={
          confirm === 'issue'
            ? 'Issue this document?'
            : confirm === 'convert'
              ? 'Convert quotation to invoice?'
              : `Mark quotation ${confirm.toLowerCase()}?`
        }
      >
        <p className="muted">
          {confirm === 'issue'
            ? 'Issuance assigns a permanent number and locks the document data and template. Review all details before continuing.'
            : confirm === 'convert'
              ? 'A linked invoice will open for review. The original quotation is preserved.'
              : 'The status change is recorded in the audit history.'}
        </p>
        <div className="form-actions">
          <Button variant="outline" onClick={() => setConfirm('')}>
            Back to review
          </Button>
          <Button
            disabled={busy}
            onClick={() => perform(['ACCEPTED', 'REJECTED'].includes(confirm) ? 'status' : confirm)}
          >
            {busy ? 'Processing…' : 'Confirm'}
          </Button>
        </div>
      </Modal>
      <Modal
        open={history !== null}
        onOpenChange={() => setHistory(null)}
        title="Invoice payment history"
      >
        {history?.length ? (
          history.map((entry, i) => {
            const a = entry as {
              amount: string;
              payment: { number: string; date: string; status: string };
            };
            return (
              <div className="row-between" key={i} style={{ padding: '12px 0' }}>
                <div>
                  <strong>{a.payment.number}</strong>
                  <p className="muted">
                    {dateText(a.payment.date)} · {a.payment.status}
                  </p>
                </div>
                <strong>{money(a.amount, values.data.currency)}</strong>
              </div>
            );
          })
        ) : (
          <p className="muted">No payments recorded against this invoice.</p>
        )}
      </Modal>
    </>
  );
}
