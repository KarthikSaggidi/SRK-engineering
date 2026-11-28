/* eslint-disable @next/next/no-html-link-for-pages -- API export endpoints require native download links. */
'use client';
import Link from 'next/link';
import { monthNames } from '@/types/preferences';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'next/navigation';
import { Plus, Search, Download, Pencil, Archive, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useResource } from '@/hooks/use-resource';
import { useUser } from '@/components/layout/shell';
import { api, send } from '@/lib/client';
import { dateText, money } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Empty, ErrorState, Loading, Field, Badge } from '@/components/ui/common';
import { MasterDialog } from './master-dialog';
import { BackButton } from '@/components/ui/back-button';
import { Templates } from '@/components/template-builder/templates';
import type { Master } from '@/types/domain';
import type { PageResult } from '@/types/client';
const sections = [
  ['general', 'General settings'],
  ['business', 'Business profile'],
  ['templates', 'Document templates'],
  ['sequences', 'Document numbering'],
  ['taxes', 'Tax configuration'],
  ['banks', 'Bank accounts'],
  ['payment-methods', 'Payment methods'],
  ['customers', 'Customers'],
  ['products', 'Products & services'],
  ['terms', 'Terms & conditions'],
  ['custom-fields', 'Custom fields'],
  ['users', 'Users & permissions'],
  ['notifications', 'Notifications'],
  ['exports', 'Backup & export'],
  ['audit-logs', 'Audit logs'],
  ['profile', 'My profile'],
];
export function Settings({ section }: { section: string }) {
  const user = useUser();
  const allowed = (key: string) =>
    key === 'profile' || key === 'templates'
      ? key === 'profile' || user.permissions.includes('templates')
      : key === 'audit-logs'
        ? user.permissions.includes('audit')
        : key === 'users'
          ? user.permissions.includes('users')
          : user.permissions.includes('settings');
  return (
    <>
      <BackButton href="/dashboard" label="Back to dashboard" />
      <div className="page-heading">
        <div>
          <h1>Settings</h1>
          <p>Configure your business, document standards, and workspace.</p>
        </div>
      </div>
      <div className="settings-layout">
        <nav className="settings-nav">
          {sections
            .filter(([key]) => allowed(key))
            .map(([key, label]) => (
              <Link href={`/settings/${key}`} className={section === key ? 'active' : ''} key={key}>
                {label}
              </Link>
            ))}
        </nav>
        <div>
          {!allowed(section) ? (
            <ErrorState message="You do not have permission to manage these settings." />
          ) : section === 'templates' ? (
            <Templates />
          ) : section === 'customers' || section === 'products' ? (
            <Masters type={section} />
          ) : section === 'users' ? (
            <Users />
          ) : section === 'audit-logs' ? (
            <Audit />
          ) : section === 'exports' ? (
            <Exports />
          ) : section === 'profile' ? (
            <Profile />
          ) : (
            <SettingForm section={section} />
          )}
        </div>
      </div>
    </>
  );
}
export function Masters({ type }: { type: string }) {
  const params = useSearchParams(),
    [q, setQ] = useState(''),
    [page, setPage] = useState(1),
    [open, setOpen] = useState(false),
    [initial, setInitial] = useState<Master | null>(null),
    [archive, setArchive] = useState<Master | null>(null),
    [history, setHistory] = useState<Record<string, unknown> | null>(null);
  const list = useResource<PageResult<Master>>(
    `/api/${type}?q=${encodeURIComponent(q)}&page=${page}`,
  );
  const title = type === 'customers' ? 'Customers' : 'Products & services';
  async function edit(id: string) {
    try {
      setInitial(await api<Master>(`/api/${type}/${id}`));
      setOpen(true);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          <p>Your reusable business master records.</p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setInitial(null);
            setOpen(true);
          }}
        >
          <Plus size={13} /> Add {type === 'customers' ? 'customer' : 'product'}
        </Button>
      </div>
      <div className="filters">
        <div className="filter-search">
          <Search size={14} />
          <input
            aria-label={`Search ${type}`}
            placeholder={`Search ${title.toLowerCase()}…`}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <a className="btn btn-outline btn-sm" href={`/api/exports?type=${type}`}>
          Export CSV
        </a>
        <label className="btn btn-outline btn-sm">
          Import CSV
          <input
            hidden
            type="file"
            accept=".csv"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                const csv = await file.text();
                const result = await api<{ count: number }>(
                  `/api/${type}/import`,
                  send('POST', { csv }),
                );
                toast.success(`${result.count} records imported`);
                await list.refresh();
              } catch (e) {
                toast.error((e as Error).message);
              }
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {params.get('edit') && (
        <div className="info-box">
          <Button variant="ghost" size="sm" onClick={() => edit(params.get('edit')!)}>
            Open selected record
          </Button>
        </div>
      )}
      {list.loading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={list.error} retry={list.refresh} />
      ) : !list.data?.records.length ? (
        <Empty title={`No ${type} yet`} description="Add a record to use it in your documents." />
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>{type === 'customers' ? 'Contact' : 'SKU'}</th>
                <th>{type === 'customers' ? 'GSTIN' : 'Price'}</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.data.records.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                  </td>
                  <td>{type === 'customers' ? r.email || r.phone || '—' : r.sku}</td>
                  <td>
                    {type === 'customers' ? r.gstin || '—' : money(String(r.data.price ?? 0))}
                  </td>
                  <td>
                    <Badge status={r.active ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td>
                    <div className="heading-actions">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Edit record"
                        onClick={() => {
                          setInitial(r);
                          setOpen(true);
                        }}
                      >
                        <Pencil size={14} />
                      </Button>
                      {type === 'customers' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            try {
                              setHistory(await api(`/api/customers/${r.id}`));
                            } catch (e) {
                              toast.error((e as Error).message);
                            }
                          }}
                        >
                          History
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Archive record"
                        onClick={() => setArchive(r)}
                      >
                        <Archive size={14} />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="pagination">
        <span>{list.data?.count ?? 0} records</span>
        <div>
          <Button
            variant="outline"
            size="sm"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span>{page}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={!list.data || page * 20 >= list.data.count}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      </div>
      <MasterDialog
        type={type}
        open={open}
        onOpenChange={setOpen}
        initial={initial}
        onSaved={() => void list.refresh()}
      />
      <Modal open={!!archive} onOpenChange={() => setArchive(null)} title="Archive this record?">
        <p className="muted">
          The record will be unavailable for new documents. Historical documents remain intact.
        </p>
        <div className="form-actions">
          <Button variant="outline" onClick={() => setArchive(null)}>
            Keep active
          </Button>
          <Button
            variant="destructive"
            onClick={async () => {
              try {
                await api(`/api/${type}/${archive?.id}`, { method: 'DELETE' });
                setArchive(null);
                await list.refresh();
                toast.success('Record archived');
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          >
            Archive
          </Button>
        </div>
      </Modal>
      <Modal wide open={!!history} onOpenChange={() => setHistory(null)} title="Customer history">
        {history && (
          <>
            <h3>{String(history.name)}</h3>
            <p className="inline-help">Documents and posted payment history</p>
            {(
              history.documents as {
                id: string;
                number: string;
                kind: string;
                status: string;
                total: string;
                balance?: string;
              }[]
            ).map((d) => (
              <div className="row-between" style={{ padding: '10px 0' }} key={d.id}>
                <Link
                  href={`/${d.kind === 'INVOICE' ? 'invoices' : d.kind === 'QUOTATION' ? 'quotations' : 'form22'}/${d.id}`}
                  className="text-link"
                >
                  {d.number ?? 'Unnumbered'} · {d.kind}
                </Link>
                <span>
                  {money(d.total)} {d.balance && ` · Due ${money(d.balance)}`}
                </span>
                <Badge status={d.status} />
              </div>
            ))}
            {(
              history.payments as { id: string; number: string; amount: string; status: string }[]
            ).map((p) => (
              <div className="row-between" style={{ padding: '10px 0' }} key={p.id}>
                <strong>{p.number}</strong>
                <span>{money(p.amount)}</span>
                <Badge status={p.status} />
              </div>
            ))}
          </>
        )}
      </Modal>
    </section>
  );
}
type Spec = { key: string; label: string; type?: string; options?: string[]; required?: boolean };
const text = (key: string, label?: string, type?: string): Spec => ({
  key,
  label: label ?? key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()),
  type,
});
const specs: Record<string, Spec[]> = {
  business: [
    text('name', 'Business name'),
    text('legalName', 'Legal company name'),
    text('registrationNumber'),
    text('cin', 'CIN'),
    text('gstin', 'GSTIN'),
    text('pan', 'PAN'),
    text('billingAddress', 'Business address', 'textarea'),
    text('country'),
    text('state'),
    text('city'),
    text('pin', 'PIN code'),
    text('phone'),
    text('email', 'Email', 'email'),
    text('website'),
    text('tagline'),
    text('footer', 'Default footer', 'textarea'),
  ],
  general: [
    text('appName', 'Application name'),
    text('currency'),
    text('timezone'),
    {
      key: 'dateFormat',
      label: 'Date format',
      options: ['dd MMM yyyy', 'dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd'],
    },
    { key: 'financialYear', label: 'Financial year begins', options: monthNames },
    text('language'),
    text('quotationDays', 'Default quotation validity (days)', 'number'),
    text('paymentDays', 'Default payment terms (days)', 'number'),
  ],
  banks: [
    text('name', 'Bank name'),
    text('accountHolder'),
    text('accountNumber'),
    text('ifsc', 'IFSC'),
    text('branch'),
    text('upi', 'UPI ID'),
    text('active', 'Active', 'checkbox'),
    text('isDefault', 'Default account', 'checkbox'),
  ],
  taxes: [
    text('name', 'Tax name'),
    text('rate', 'Rate %', 'decimal'),
    { key: 'category', label: 'Category', options: ['GST', 'CESS', 'EXEMPT', 'ZERO'] },
    text('hsn', 'HSN/SAC'),
    text('active', 'Active', 'checkbox'),
  ],
  terms: [
    text('name', 'Preset name'),
    {
      key: 'kind',
      label: 'Document type',
      options: ['INVOICE', 'QUOTATION', 'FORM22', 'RECEIPT', 'CREDIT_NOTE'],
    },
    text('text', 'Terms', 'textarea'),
    text('isDefault', 'Default preset', 'checkbox'),
  ],
  'custom-fields': [
    { key: 'kind', label: 'Document type', options: ['INVOICE', 'QUOTATION', 'FORM22'] },
    text('name', 'Field key (letters / numbers / underscore)'),
    text('label', 'Display label'),
    {
      key: 'type',
      label: 'Field type',
      options: ['text', 'textarea', 'number', 'date', 'select', 'checkbox', 'email', 'tel'],
    },
    text('options', 'Dropdown options (comma separated)', 'array'),
    text('defaultValue'),
    text('required', 'Required', 'checkbox'),
    text('print', 'Print on document', 'checkbox'),
    text('active', 'Active', 'checkbox'),
  ],
  notifications: [
    text('overdue', 'Overdue invoice alerts', 'checkbox'),
    text('upcoming', 'Upcoming due date alerts', 'checkbox'),
    text('expiring', 'Expiring quotation alerts', 'checkbox'),
  ],
};
const collectionSections = ['banks', 'taxes', 'terms', 'custom-fields', 'payment-methods'];
function SettingForm({ section }: { section: string }) {
  const resource = useResource<unknown>(`/api/settings/${section}`);
  if (resource.loading) return <Loading />;
  if (resource.error) return <ErrorState message={resource.error} retry={resource.refresh} />;
  return (
    <SettingLoaded
      key={section + JSON.stringify(resource.data)}
      section={section}
      value={resource.data}
      refresh={resource.refresh}
    />
  );
}
function SettingLoaded({
  section,
  value,
  refresh,
}: {
  section: string;
  value: unknown;
  refresh: () => Promise<void>;
}) {
  const collection = collectionSections.includes(section);
  const [data, setData] = useState<Record<string, unknown>>(
      Array.isArray(value) ? {} : ((value as Record<string, unknown>) ?? {}),
    ),
    [rows, setRows] = useState<Record<string, unknown>[]>(
      Array.isArray(value)
        ? value.map((v) => (typeof v === 'string' ? { id: crypto.randomUUID(), name: v } : v))
        : [],
    ),
    [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  const fields = specs[section] ?? [];
  const change = (key: string, v: unknown, index?: number) => {
    if (index === undefined) setData((s) => ({ ...s, [key]: v }));
    else setRows((s) => s.map((r, i) => (i === index ? { ...r, [key]: v } : r)));
  };
  function render(spec: Spec, row: Record<string, unknown>, index?: number) {
    const v = row[spec.key];
    return (
      <Field key={spec.key} label={spec.label}>
        {spec.options ? (
          <select
            value={String(v ?? spec.options[0])}
            onChange={(e) => change(spec.key, e.target.value, index)}
          >
            {spec.options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        ) : spec.type === 'textarea' ? (
          <textarea
            value={String(v ?? '')}
            onChange={(e) => change(spec.key, e.target.value, index)}
          />
        ) : (
          <input
            type={
              spec.type === 'checkbox'
                ? 'checkbox'
                : spec.type === 'number' || spec.type === 'decimal'
                  ? 'number'
                  : spec.type === 'email'
                    ? 'email'
                    : 'text'
            }
            step="any"
            checked={spec.type === 'checkbox' ? Boolean(v) : undefined}
            value={
              spec.type === 'checkbox'
                ? undefined
                : spec.type === 'array'
                  ? ((v as string[]) ?? []).join(', ')
                  : String(v ?? '')
            }
            onChange={(e) =>
              change(
                spec.key,
                spec.type === 'checkbox'
                  ? e.target.checked
                  : spec.type === 'number'
                    ? Number(e.target.value)
                    : spec.type === 'array'
                      ? e.target.value.split(',').map((v) => v.trim())
                      : e.target.value,
                index,
              )
            }
          />
        )}
      </Field>
    );
  }
  const sequenceKeys = ['INVOICE', 'QUOTATION', 'FORM22', 'PAYMENT', 'CREDIT_NOTE'];
  return (
    <section className="panel settings-form">
      <div className="settings-section">
        <h2>{sections.find(([k]) => k === section)?.[1]}</h2>
        <p>Changes apply to newly prepared documents. Issued snapshots remain unchanged.</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            setError('');
            try {
              await api(
                `/api/settings/${section}`,
                send(
                  'PUT',
                  collection
                    ? section === 'payment-methods'
                      ? rows.map((r) => r.name)
                      : rows
                    : data,
                ),
              );
              toast.success('Settings saved');
              await refresh();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setSaving(false);
            }
          }}
        >
          {collection ? (
            <>
              {rows.map((row, i) => (
                <div className="editor-item" key={String(row.id)}>
                  <div className="row-between" style={{ marginBottom: 12 }}>
                    <strong>{String(row.name || row.label || `Record ${i + 1}`)}</strong>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remove configuration"
                      onClick={() => {
                        if (window.confirm('Remove this configuration?'))
                          setRows((s) => s.filter((_, n) => n !== i));
                      }}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                  <div className="form-grid">
                    {(section === 'payment-methods' ? [text('name', 'Method name')] : fields).map(
                      (f) => render(f, row, i),
                    )}
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const row: Record<string, unknown> = { id: crypto.randomUUID() };
                  for (const f of fields)
                    row[f.key] =
                      f.type === 'checkbox'
                        ? f.key === 'active'
                        : f.type === 'array'
                          ? []
                          : (f.options?.[0] ?? '');
                  if (section === 'taxes') row.rate = '0';
                  setRows((s) => [...s, row]);
                }}
              >
                <Plus size={14} /> Add configuration
              </Button>
            </>
          ) : section === 'sequences' ? (
            sequenceKeys.map((kind) => {
              const row = (data[kind] as Record<string, unknown>) ?? {
                prefix:
                  kind === 'INVOICE'
                    ? 'INV'
                    : kind === 'QUOTATION'
                      ? 'QT'
                      : kind === 'FORM22'
                        ? 'F22'
                        : kind === 'PAYMENT'
                          ? 'PAY'
                          : 'CN',
                suffix: '',
                padding: 4,
                start: 1,
                reset: 'financial',
              };
              return (
                <div className="editor-item" key={kind}>
                  <h3 style={{ marginBottom: 12 }}>{kind.replaceAll('_', ' ')}</h3>
                  <div className="form-grid">
                    {(kind === 'FORM22'
                      ? []
                      : ['INVOICE', 'QUOTATION'].includes(kind)
                        ? [text('start', 'Starting number', 'number')]
                        : [
                            text('prefix'),
                            text('suffix'),
                            text('padding', 'Number padding', 'number'),
                            text('start', 'Starting sequence', 'number'),
                            {
                              key: 'reset',
                              label: 'Reset',
                              options: ['financial', 'calendar', 'continuous'],
                            },
                          ]
                    ).map((f) => (
                      <Field label={f.label} key={f.key}>
                        {f.options ? (
                          <select
                            value={String(row[f.key])}
                            onChange={(e) =>
                              setData((s) => ({
                                ...s,
                                [kind]: { ...row, [f.key]: e.target.value },
                              }))
                            }
                          >
                            {f.options.map((o) => (
                              <option key={o}>{o}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={f.type ?? 'text'}
                            value={String(row[f.key])}
                            onChange={(e) =>
                              setData((s) => ({
                                ...s,
                                [kind]: {
                                  ...row,
                                  [f.key]:
                                    f.type === 'number' ? Number(e.target.value) : e.target.value,
                                },
                              }))
                            }
                          />
                        )}
                      </Field>
                    ))}
                  </div>
                  <p className="inline-help">
                    {kind === 'FORM22'
                      ? 'The form uses the selected invoice number.'
                      : ['INVOICE', 'QUOTATION'].includes(kind)
                        ? 'Plain sequential numbers: 1, 2, 3… Each document type has its own sequence. Numbers are reserved on save and never move backwards.'
                        : 'Existing sequences never move backwards. Numbers are assigned atomically on issuance.'}
                  </p>
                </div>
              );
            })
          ) : (
            <div className="form-grid">{fields.map((f) => render(f, data))}</div>
          )}
          {section === 'business' && (
            <div className="form-grid">
              {['logo', 'signature', 'seal'].map((key) => (
                <Field label={`Company ${key}`} key={key}>
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const form = new FormData();
                      form.set('file', file);
                      try {
                        const r = await api<{ id: string }>('/api/uploads', {
                          method: 'POST',
                          body: form,
                        });
                        change(`${key}Id`, r.id);
                        toast.success('Image uploaded. Save settings to apply.');
                      } catch (e) {
                        toast.error((e as Error).message);
                      }
                    }}
                  />
                  {Boolean(data[`${key}Id`]) && (
                    <a className="text-link" href={`/api/uploads/${data[`${key}Id`]}`}>
                      Download current {key}
                    </a>
                  )}
                </Field>
              ))}
            </div>
          )}
          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}
          <div className="form-actions">
            <Button disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</Button>
          </div>
        </form>
      </div>
    </section>
  );
}
function Profile() {
  const user = useUser(),
    {
      register,
      handleSubmit,
      formState: { isSubmitting },
    } = useForm({ defaultValues: { name: user.name, currentPassword: '', password: '' } });
  const [error, setError] = useState('');
  return (
    <section className="panel">
      <div className="settings-section">
        <h2>My profile</h2>
        <p>
          {user.email} · {user.role.replaceAll('_', ' ')}
        </p>
        <form
          onSubmit={handleSubmit(async (v) => {
            try {
              await api(
                '/api/me',
                send('PATCH', {
                  name: v.name,
                  ...(v.password
                    ? { currentPassword: v.currentPassword, password: v.password }
                    : {}),
                }),
              );
              toast.success(
                v.password ? 'Password changed. Please sign in again.' : 'Profile updated',
              );
              window.location.assign(v.password ? '/login' : '/settings/profile');
            } catch (e) {
              setError((e as Error).message);
            }
          })}
        >
          <Field label="Name">
            <input {...register('name', { required: true })} />
          </Field>
          <Field label="Current password">
            <input
              type="password"
              autoComplete="current-password"
              {...register('currentPassword')}
            />
          </Field>
          <Field label="New password (optional)">
            <input type="password" autoComplete="new-password" {...register('password')} />
            <span className="inline-help">
              At least 12 characters with uppercase, lowercase and a number.
            </span>
          </Field>
          {error && <div className="error-box">{error}</div>}
          <div className="form-actions">
            <Button disabled={isSubmitting}>Save profile</Button>
          </div>
        </form>
      </div>
    </section>
  );
}
interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  permissions: string[];
}
function Users() {
  const resource = useResource<UserRow[]>('/api/users'),
    [open, setOpen] = useState(false),
    [initial, setInitial] = useState<UserRow | null>(null);
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Users & permissions</h2>
        <Button
          size="sm"
          onClick={() => {
            setInitial(null);
            setOpen(true);
          }}
        >
          Add administrator
        </Button>
      </div>
      {resource.loading ? (
        <Loading />
      ) : resource.error ? (
        <ErrorState message={resource.error} />
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {resource.data?.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td>{u.role.replaceAll('_', ' ')}</td>
                  <td>
                    <Badge status={u.active ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setInitial(u);
                        setOpen(true);
                      }}
                    >
                      Manage
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={initial ? 'Manage administrator' : 'New administrator'}
      >
        {open && (
          <UserForm
            initial={initial}
            onSaved={() => {
              setOpen(false);
              void resource.refresh();
            }}
          />
        )}
      </Modal>
    </section>
  );
}
function UserForm({ initial, onSaved }: { initial: UserRow | null; onSaved: () => void }) {
  const {
      register,
      handleSubmit,
      formState: { isSubmitting },
    } = useForm({
      defaultValues: {
        name: initial?.name ?? '',
        email: initial?.email ?? '',
        role: initial?.role ?? 'VIEWER',
        active: initial?.active ?? true,
        permissions: initial?.permissions ?? [],
        password: '',
      },
    }),
    [error, setError] = useState('');
  const permissions = [
    'view',
    'create',
    'edit',
    'delete',
    'issue',
    'payments',
    'templates',
    'settings',
    'form22.issue',
    'users',
    'exports',
    'audit',
  ];
  return (
    <form
      onSubmit={handleSubmit(async (v) => {
        try {
          await api(
            `/api/users${initial ? '/' + initial.id : ''}`,
            send(initial ? 'PATCH' : 'POST', { ...v, password: v.password || undefined }),
          );
          toast.success('Administrator saved');
          onSaved();
        } catch (e) {
          setError((e as Error).message);
        }
      })}
    >
      {['name', 'email', 'password'].map((k) => (
        <Field
          label={
            k === 'password'
              ? 'New password (required for new users)'
              : k.replace(/^./, (c) => c.toUpperCase())
          }
          key={k}
        >
          <input
            type={k === 'password' ? 'password' : k === 'email' ? 'email' : 'text'}
            {...register(k as 'name' | 'email' | 'password', {
              required: k !== 'password' || !initial,
            })}
          />
        </Field>
      ))}
      <Field label="Role">
        <select {...register('role')}>
          {['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT', 'VIEWER'].map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </Field>
      <p className="inline-help">
        Roles include baseline permissions. Explicit grants below add capabilities.
      </p>
      <div className="form-grid">
        {permissions.map((p) => (
          <label className="checkbox-row" key={p}>
            <input type="checkbox" value={p} {...register('permissions')} />
            {p}
          </label>
        ))}
      </div>
      <label className="checkbox-row">
        <input type="checkbox" {...register('active')} /> Account active
      </label>
      {error && <div className="error-box">{error}</div>}
      <div className="form-actions">
        <Button disabled={isSubmitting}>Save administrator</Button>
      </div>
    </form>
  );
}
function Audit() {
  const [q, setQ] = useState(''),
    [page, setPage] = useState(1),
    [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const resource = useResource<PageResult<Record<string, unknown>>>(
    `/api/audit-logs?q=${encodeURIComponent(q)}&page=${page}`,
  );
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Audit logs</h2>
        <a className="btn btn-outline btn-sm" href="/api/exports?type=audit-logs">
          Export CSV
        </a>
      </div>
      <div className="filters">
        <input
          placeholder="Search actor or action…"
          aria-label="Search audit logs"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
      </div>
      {resource.loading ? (
        <Loading />
      ) : resource.error ? (
        <ErrorState message={resource.error} />
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Administrator</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {resource.data?.records.map((r) => (
                <tr key={String(r.id)}>
                  <td>{dateText(String(r.createdAt))}</td>
                  <td>{String(r.userName)}</td>
                  <td>{String(r.action).replaceAll('_', ' ')}</td>
                  <td>{String(r.entityType)}</td>
                  <td>
                    <Button variant="ghost" size="sm" onClick={() => setSelected(r)}>
                      View details
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="pagination">
        <span>{resource.data?.count ?? 0} events</span>
        <div>
          <Button
            variant="outline"
            size="sm"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span>{page}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={!resource.data || page * 20 >= resource.data.count}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      </div>
      <Modal open={!!selected} onOpenChange={() => setSelected(null)} title="Audit event">
        <pre style={{ fontSize: 11, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {JSON.stringify(selected, null, 2)}
        </pre>
      </Modal>
    </section>
  );
}
function Exports() {
  return (
    <section className="panel">
      <div className="settings-section">
        <h2>Backup & export</h2>
        <p>
          Export authorized business records. Database backups are managed securely on the server.
        </p>
        <div className="form-grid">
          {[
            'invoices',
            'quotations',
            'form22',
            'payments',
            'customers',
            'products',
            'taxes',
            'templates',
            'audit-logs',
          ].map((type) => (
            <a className="quick-action" href={`/api/exports?type=${type}`} key={type}>
              <Download size={16} />
              {type.replaceAll('-', ' ').replace(/^./, (c) => c.toUpperCase())} CSV
            </a>
          ))}
        </div>
        <div className="info-box">
          Run scripts/backup.sh on the application host to back up PostgreSQL and private uploads.
          Use scripts/restore.sh for a tested restore. Backups are never exposed through the web
          application. See README for retention, offsite storage, and restore instructions.
        </div>
      </div>
    </section>
  );
}
