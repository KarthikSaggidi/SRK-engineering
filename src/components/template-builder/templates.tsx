/* eslint-disable @next/next/no-html-link-for-pages -- API export endpoints require native download links. */
'use client';
import { useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  arrayMove,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Plus,
  GripVertical,
  Undo2,
  Redo2,
  Copy,
  Trash2,
  Upload,
  Download,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';
import { useResource } from '@/hooks/use-resource';
import { api, send } from '@/lib/client';
import { today, dateText } from '@/lib/format';
import { defaultTemplate, emptyData, newLine, labels } from '@/config/defaults';
import { prepareSrkQuotation } from '@/config/srk-quotation';
import { Preview } from '@/components/document-preview/preview';
import { calculate } from '@/lib/calculations';
import { renderDocument, templateCSS } from '@/lib/renderer';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Loading, ErrorState, Field, Badge } from '@/components/ui/common';
import type { TemplateRecord, Bootstrap } from '@/types/client';
import type { Kind, TemplateConfig, Block, Snapshot } from '@/types/domain';
const allKinds: Kind[] = ['INVOICE', 'QUOTATION', 'FORM22', 'RECEIPT', 'CREDIT_NOTE'];
export function Templates() {
  const resource = useResource<TemplateRecord[]>('/api/templates'),
    [kind, setKind] = useState<Kind>('INVOICE'),
    [editing, setEditing] = useState<TemplateRecord | null>(null),
    [creating, setCreating] = useState(false),
    [name, setName] = useState(''),
    [history, setHistory] = useState<{
      template: TemplateRecord;
      versions: { id: string; version: number; createdAt: string }[];
    } | null>(null),
    [verify, setVerify] = useState<TemplateRecord | null>(null);
  async function action(t: TemplateRecord, action: string, input: unknown = {}) {
    try {
      await api(`/api/templates/${t.id}/${action}`, send('POST', input));
      toast.success('Template updated');
      await resource.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  if (
    ['SRK_QUOTATION', 'SRK_INVOICE', 'SRK_FORM22A'].includes(editing?.config.layout ?? '') &&
    editing
  )
    return <ReferenceQuotationPreview template={editing} onBack={() => setEditing(null)} />;
  if (editing)
    return (
      <Builder
        initial={editing}
        onBack={() => {
          setEditing(null);
          void resource.refresh();
        }}
      />
    );
  return (
    <>
      <div className="row-between" style={{ marginBottom: 20 }}>
        <h2>Document templates</h2>
        <div className="heading-actions">
          <label className="btn btn-outline btn-sm">
            <Upload size={13} /> Import
            <input
              type="file"
              accept=".json"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const content: unknown = JSON.parse(await file.text());
                  for (const t of Array.isArray(content) ? content : [content])
                    await api('/api/templates/import', send('POST', t));
                  toast.success('Templates imported as unpublished');
                  await resource.refresh();
                } catch (e) {
                  toast.error((e as Error).message);
                }
                e.target.value = '';
              }}
            />
          </label>
          <a className="btn btn-outline btn-sm" href="/api/templates/export">
            <Download size={13} /> Export
          </a>
          <Button
            size="sm"
            onClick={() => {
              setName('');
              setCreating(true);
            }}
          >
            <Plus size={13} /> Create
          </Button>
        </div>
      </div>
      <div className="template-tabs">
        {allKinds.map((k) => (
          <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
            {labels[k]}
          </button>
        ))}
      </div>
      {resource.loading ? (
        <Loading />
      ) : resource.error ? (
        <ErrorState message={resource.error} retry={resource.refresh} />
      ) : (
        <div className="template-grid">
          {resource.data
            ?.filter((t) => t.kind === kind)
            .map((t) => (
              <article className="template-card" key={t.id}>
                <button
                  className="template-thumb full"
                  aria-label={`Edit ${t.name}`}
                  onClick={() => setEditing(t)}
                >
                  <div>
                    <div
                      style={{
                        height: 10,
                        width: '55%',
                        background: t.config.accent,
                        marginBottom: 12,
                      }}
                    />
                    {Array.from({ length: 9 }, (_, i) => (
                      <i key={i} style={{ width: i % 3 === 0 ? '60%' : '100%' }} />
                    ))}
                  </div>
                </button>
                <div className="template-card-info">
                  <h3>{t.name}</h3>
                  <div className="row-between">
                    <Badge status={t.status} />
                    {t.isDefault && (
                      <small>
                        <Check size={10} style={{ display: 'inline' }} /> Default
                      </small>
                    )}
                  </div>
                  <p style={{ marginTop: 8 }}>
                    <small>
                      Version {t.version} · {dateText(t.updatedAt)}
                      {t.verified ? ' · Verified & locked' : ''}
                    </small>
                  </p>
                </div>
                <div className="template-card-actions">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(t)}>
                    Edit / preview
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => action(t, 'duplicate')}>
                    Duplicate
                  </Button>
                  {t.status === 'DRAFT' && (
                    <Button variant="ghost" size="sm" onClick={() => action(t, 'publish')}>
                      Publish
                    </Button>
                  )}
                  {t.status === 'PUBLISHED' && !t.isDefault && (
                    <Button variant="ghost" size="sm" onClick={() => action(t, 'default')}>
                      Set default
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      try {
                        setHistory({
                          template: t,
                          versions: await api(`/api/templates/${t.id}/versions`),
                        });
                      } catch (e) {
                        toast.error((e as Error).message);
                      }
                    }}
                  >
                    Versions
                  </Button>
                  {t.kind === 'FORM22' && t.status === 'PUBLISHED' && !t.verified && (
                    <Button variant="ghost" size="sm" onClick={() => setVerify(t)}>
                      Regulatory review
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (
                        window.confirm(
                          'Archive this template? Historical document snapshots remain intact.',
                        )
                      )
                        void action(t, 'archive');
                    }}
                  >
                    Archive
                  </Button>
                </div>
              </article>
            ))}
        </div>
      )}
      <Modal open={creating} onOpenChange={setCreating} title="Create document template">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const t = await api<TemplateRecord>(
                '/api/templates',
                send('POST', { name, kind, config: defaultTemplate(kind) }),
              );
              setCreating(false);
              setEditing(t);
            } catch (e) {
              toast.error((e as Error).message);
            }
          }}
        >
          <Field label="Template name" required>
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
          <div className="form-actions">
            <Button>Create template</Button>
          </div>
        </form>
      </Modal>
      <Modal
        open={!!history}
        onOpenChange={() => setHistory(null)}
        title="Published version history"
      >
        {history?.versions.length ? (
          history.versions.map((v) => (
            <div className="row-between" key={v.id} style={{ padding: '12px 0' }}>
              <span>
                Version {v.version} · {dateText(v.createdAt)}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={history.template.verified}
                onClick={async () => {
                  if (window.confirm('Restore this version as an unpublished template?')) {
                    await action(history.template, 'restore', { version: v.version });
                    setHistory(null);
                  }
                }}
              >
                Restore template
              </Button>
            </div>
          ))
        ) : (
          <p className="muted">Publish this template to create its first version.</p>
        )}
      </Modal>
      {verify && (
        <VerifyModal
          template={verify}
          onClose={() => setVerify(null)}
          onVerify={async (input) => {
            await action(verify, 'verify', input);
            setVerify(null);
          }}
        />
      )}
    </>
  );
}
const palette = [
  'company',
  'title',
  'dates',
  'customer',
  'shipping',
  'items',
  'totals',
  'words',
  'bank',
  'terms',
  'signature',
  'manufacturer',
  'vehicle',
  'notes',
  'customFields',
  'text',
  'divider',
  'spacer',
  'pagebreak',
];
function Builder({ initial, onBack }: { initial: TemplateRecord; onBack: () => void }) {
  const [template, setTemplate] = useState(initial),
    [name, setName] = useState(initial.name),
    [config, setConfig] = useState(initial.config),
    [selected, setSelected] = useState(initial.config.blocks[0]?.id),
    [past, setPast] = useState<TemplateConfig[]>([]),
    [future, setFuture] = useState<TemplateConfig[]>([]),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(JSON.stringify({ name: initial.name, config: initial.config })),
    [mode, setMode] = useState(false),
    [zoom, setZoom] = useState(0.7);
  const bootstrap = useResource<Bootstrap>('/api/bootstrap');
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const block = config.blocks.find((b) => b.id === selected);
  const locked = template.verified;
  const change = (next: TemplateConfig) => {
    if (locked) return;
    setPast((p) => [...p.slice(-49), config]);
    setFuture([]);
    setConfig(next);
  };
  const patch = (p: Partial<Block>) =>
    change({
      ...config,
      blocks: config.blocks.map((b) => (b.id === selected ? { ...b, ...p } : b)),
    });
  const data = emptyData();
  data.customer = {
    name: 'Sample customer · Preview only',
    billingAddress: 'Sample billing address',
    gstin: '',
  };
  data.subject = 'Sample document';
  data.items = [{ ...newLine(), name: 'Sample product / service', price: '1000', taxRate: '18' }];
  data.placeOfSupply = String(bootstrap.data?.business.state ?? '');
  data.vehicle = {
    make: 'Sample manufacturer',
    model: 'Sample model',
    chassis: 'PREVIEW-ONLY',
    engineNumber: 'PREVIEW-ONLY',
  };
  data.manufacturer = { name: 'Sample manufacturer', signatory: 'Authorized representative' };
  const snapshot: Snapshot = {
    data,
    company: bootstrap.data?.business ?? { name: 'Your business' },
    template: config,
    totals: calculate(data, data.placeOfSupply),
  };
  const doc = {
    kind: initial.kind,
    number: 'SAMPLE / PREVIEW',
    date: today(),
    dueDate: today(),
    status: 'DRAFT',
  };
  const drag = (e: DragEndEvent) => {
    if (e.over && e.active.id !== e.over.id)
      change({
        ...config,
        blocks: arrayMove(
          config.blocks,
          config.blocks.findIndex((b) => b.id === e.active.id),
          config.blocks.findIndex((b) => b.id === e.over!.id),
        ),
      });
  };
  async function save(publish = false) {
    setBusy(true);
    try {
      const saved = await api<TemplateRecord>(
        `/api/templates/${template.id}`,
        send('PATCH', { name, kind: template.kind, version: template.version, config }),
      );
      setTemplate(saved);
      if (publish) {
        await api(`/api/templates/${saved.id}/publish`, send('POST', {}));
        setTemplate({ ...saved, status: 'PUBLISHED' });
      }
      setSaved(JSON.stringify({ name, config }));
      toast.success(publish ? 'Template published' : 'Template saved');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <div className="editor-toolbar" style={{ top: 80 }}>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            if (
              JSON.stringify({ name, config }) !== saved &&
              !window.confirm('Leave the template builder? Save your changes first.')
            )
              return;
            onBack();
          }}
        >
          Back
        </Button>
        <input
          aria-label="Template name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={locked}
          style={{ width: 180, minHeight: 30, fontSize: 12 }}
        />
        <Button
          size="icon"
          variant="ghost"
          aria-label="Undo"
          disabled={!past.length || locked}
          onClick={() => {
            setFuture((f) => [config, ...f]);
            setConfig(past[past.length - 1]);
            setPast((p) => p.slice(0, -1));
          }}
        >
          <Undo2 size={14} />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Redo"
          disabled={!future.length || locked}
          onClick={() => {
            setPast((p) => [...p, config]);
            setConfig(future[0]);
            setFuture((f) => f.slice(1));
          }}
        >
          <Redo2 size={14} />
        </Button>
        <Button size="sm" variant="outline" onClick={() => setMode(!mode)}>
          {mode ? 'Edit blocks' : 'Full preview'}
        </Button>
        <select
          aria-label="Template preview zoom"
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
          style={{ width: 70, minHeight: 30 }}
        >
          {[0.5, 0.7, 1].map((v) => (
            <option value={v} key={v}>
              {v * 100}%
            </option>
          ))}
        </select>
        <Button size="sm" variant="outline" disabled={busy || locked} onClick={() => save()}>
          Save template
        </Button>
        <Button size="sm" disabled={busy || locked} onClick={() => save(true)}>
          Publish
        </Button>
      </div>
      {locked && (
        <div className="info-box">
          This verified statutory template is locked. Duplicate it to prepare a new unverified
          revision.
        </div>
      )}
      <style>{templateCSS(config)}</style>
      <div className="builder-layout">
        <aside className="builder-blocks">
          <h3>Document blocks</h3>
          {palette
            .filter((type) =>
              initial.kind === 'FORM22'
                ? !['items', 'totals', 'words', 'bank'].includes(type)
                : !['vehicle', 'manufacturer'].includes(type),
            )
            .map((type) => (
              <button
                key={type}
                className="block-palette"
                disabled={locked}
                onClick={() => {
                  const b = {
                    id: crypto.randomUUID(),
                    type,
                    label: type.replace(/^./, (c) => c.toUpperCase()),
                    ...(type === 'text' ? { text: 'Custom text · {{customer.name}}' } : {}),
                  };
                  change({ ...config, blocks: [...config.blocks, b] });
                  setSelected(b.id);
                }}
              >
                <Plus size={11} />
                {type.replace(/^./, (c) => c.toUpperCase())}
              </button>
            ))}
          <p className="inline-help">
            Drag blocks on the canvas to reorder. Keyboard: Space, arrow keys, Space.
          </p>
        </aside>
        <div className="builder-canvas">
          <div style={{ zoom, background: 'white', padding: 15, minWidth: 430 }}>
            {mode ? (
              <div dangerouslySetInnerHTML={{ __html: renderDocument(doc, snapshot) }} />
            ) : (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drag}>
                <SortableContext
                  items={config.blocks.map((b) => b.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {config.blocks.map((b) => (
                    <SortableBlock
                      key={b.id}
                      block={b}
                      selected={selected === b.id}
                      select={() => setSelected(b.id)}
                      html={renderDocument(
                        { ...doc, status: 'ISSUED' },
                        {
                          ...snapshot,
                          template: { ...config, blocks: [b], footer: '' },
                        },
                      )}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            )}
          </div>
        </div>
        <aside className="builder-properties">
          <h3>Page properties</h3>
          <Field label="Accent color">
            <input
              type="color"
              value={config.accent}
              disabled={locked}
              onChange={(e) => change({ ...config, accent: e.target.value })}
            />
          </Field>
          <Field label="Font family">
            <select
              value={config.font}
              disabled={locked}
              onChange={(e) => change({ ...config, font: e.target.value })}
            >
              {['Arial', 'Helvetica', 'Georgia', 'Times New Roman'].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </Field>
          <Field label="Font size (pt)">
            <input
              type="number"
              min={8}
              max={24}
              value={config.fontSize}
              disabled={locked}
              onChange={(e) => change({ ...config, fontSize: Number(e.target.value) })}
            />
          </Field>
          <Field label="Paper size">
            <select
              value={config.paper}
              disabled={locked}
              onChange={(e) =>
                change({ ...config, paper: e.target.value as TemplateConfig['paper'] })
              }
            >
              {['A4', 'A5', 'Letter', 'Legal'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
          <Field label="Margins (mm)">
            <input
              type="number"
              min={8}
              max={40}
              value={config.margin}
              disabled={locked}
              onChange={(e) => change({ ...config, margin: Number(e.target.value) })}
            />
          </Field>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={config.landscape}
              disabled={locked}
              onChange={(e) => change({ ...config, landscape: e.target.checked })}
            />{' '}
            Landscape
          </label>
          <Field label="Document footer">
            <textarea
              value={config.footer}
              disabled={locked}
              onChange={(e) => change({ ...config, footer: e.target.value })}
            />
          </Field>
          {block && (
            <>
              <hr className="doc-rule" />
              <h3>Selected · {block.type}</h3>
              <Field label="Block label">
                <input
                  value={block.label}
                  disabled={locked}
                  onChange={(e) => patch({ label: e.target.value })}
                />
              </Field>
              {block.type === 'text' && (
                <>
                  <Field label="Content / variables">
                    <textarea
                      value={block.text ?? ''}
                      disabled={locked}
                      onChange={(e) => patch({ text: e.target.value })}
                    />
                  </Field>
                  <p className="inline-help">
                    Use {'{{company.name}}'}, {'{{customer.name}}'}, {'{{document.number}}'},{' '}
                    {'{{vehicle.chassis}}'}, {'{{customFields.key}}'}.
                  </p>
                </>
              )}
              <Field label="Text color">
                <input
                  type="color"
                  value={block.color ?? '#182333'}
                  disabled={locked}
                  onChange={(e) => patch({ color: e.target.value })}
                />
              </Field>
              <Field label="Background">
                <input
                  type="color"
                  value={block.background ?? '#ffffff'}
                  disabled={locked}
                  onChange={(e) => patch({ background: e.target.value })}
                />
              </Field>
              <Field label="Font size (pt)">
                <input
                  type="number"
                  min={8}
                  max={48}
                  value={block.fontSize ?? config.fontSize}
                  disabled={locked}
                  onChange={(e) => patch({ fontSize: Number(e.target.value) })}
                />
              </Field>
              <Field label="Alignment">
                <select
                  value={block.align ?? 'left'}
                  disabled={locked}
                  onChange={(e) => patch({ align: e.target.value as Block['align'] })}
                >
                  {['left', 'center', 'right'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
              <Field label="Padding (px)">
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={block.padding ?? 0}
                  disabled={locked}
                  onChange={(e) => patch({ padding: Number(e.target.value) })}
                />
              </Field>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={block.hidden ?? false}
                  disabled={locked}
                  onChange={(e) => patch({ hidden: e.target.checked })}
                />{' '}
                Hide block
              </label>
              {block.type === 'items' && (
                <>
                  <h3>Table columns</h3>
                  {['name', 'hsn', 'quantity', 'price', 'tax', 'total'].map((c) => (
                    <label className="checkbox-row" key={c}>
                      <input
                        type="checkbox"
                        disabled={locked}
                        checked={(
                          block.columns ?? ['name', 'hsn', 'quantity', 'price', 'tax', 'total']
                        ).includes(c)}
                        onChange={(e) => {
                          const cols = block.columns ?? [
                            'name',
                            'hsn',
                            'quantity',
                            'price',
                            'tax',
                            'total',
                          ];
                          patch({
                            columns: e.target.checked ? [...cols, c] : cols.filter((v) => v !== c),
                          });
                        }}
                      />
                      {c}
                    </label>
                  ))}
                </>
              )}
              <div className="heading-actions">
                <Button
                  size="icon"
                  variant="outline"
                  disabled={locked}
                  aria-label="Duplicate block"
                  onClick={() => {
                    const b = { ...block, id: crypto.randomUUID() };
                    change({ ...config, blocks: [...config.blocks, b] });
                    setSelected(b.id);
                  }}
                >
                  <Copy size={14} />
                </Button>
                <Button
                  size="icon"
                  variant="outline"
                  disabled={locked}
                  aria-label="Delete block"
                  onClick={() => {
                    change({ ...config, blocks: config.blocks.filter((b) => b.id !== selected) });
                    setSelected(config.blocks.find((b) => b.id !== selected)?.id ?? '');
                  }}
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
function SortableBlock({
  block,
  selected,
  select,
  html,
}: {
  block: Block;
  selected: boolean;
  select: () => void;
  html: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: block.id,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`builder-sortable ${selected ? 'selected' : ''}`}
      onClick={select}
    >
      <div className="block-label">
        <button
          className="builder-drag"
          aria-label={`Move ${block.label}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={13} />
        </button>
        {block.label}
        {block.hidden ? ' · Hidden' : ''}
      </div>
      <div style={{ opacity: block.hidden ? 0.3 : 1 }} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
function VerifyModal({
  template,
  onClose,
  onVerify,
}: {
  template: TemplateRecord;
  onClose: () => void;
  onVerify: (v: unknown) => Promise<void>;
}) {
  const [source, setSource] = useState(''),
    [reviewer, setReviewer] = useState(''),
    [reference, setReference] = useState(''),
    [approved, setApproved] = useState(false),
    [busy, setBusy] = useState(false);
  return (
    <Modal open onOpenChange={onClose} title="Form 22 regulatory review">
      <p className="muted">
        Record an independent review of the exact layout and declarations. This workflow does not
        establish legal compliance. Server issuance remains disabled until explicitly enabled by the
        operator.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const digest = await crypto.subtle.digest(
              'SHA-256',
              new TextEncoder().encode(JSON.stringify(template.config)),
            );
            const layoutHash = Array.from(new Uint8Array(digest), (v) =>
              v.toString(16).padStart(2, '0'),
            ).join('');
            await onVerify({
              source,
              reviewer,
              authorizationReference: reference,
              layoutHash,
              declarationsApproved: approved,
            });
          } catch (e) {
            toast.error((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Official government source URL" required>
          <input type="url" required value={source} onChange={(e) => setSource(e.target.value)} />
        </Field>
        <Field label="Independent reviewer" required>
          <input
            required
            minLength={3}
            value={reviewer}
            onChange={(e) => setReviewer(e.target.value)}
          />
        </Field>
        <Field label="Manufacturer authorization reference" required>
          <input
            required
            minLength={10}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        </Field>
        <label className="checkbox-row">
          <input
            type="checkbox"
            required
            checked={approved}
            onChange={(e) => setApproved(e.target.checked)}
          />{' '}
          The exact layout, regulatory fields and declarations have been independently reviewed and
          approved.
        </label>
        <div className="form-actions">
          <Button disabled={busy || !approved}>Record review & lock template</Button>
        </div>
      </form>
    </Modal>
  );
}

function ReferenceQuotationPreview({
  template,
  onBack,
}: {
  template: TemplateRecord;
  onBack: () => void;
}) {
  const bootstrap = useResource<Bootstrap>('/api/bootstrap');
  if (!bootstrap.data)
    return bootstrap.error ? <ErrorState message={bootstrap.error} /> : <Loading />;
  const data = prepareSrkQuotation(emptyData());
  data.customer = {
    name: 'Sample customer',
    billingAddress: 'Sample customer\nStreet address\nHyderabad, Telangana',
  };
  data.items[0].name = 'HALF-CLOSED CONTAINER';
  data.items[0].price = '70000';
  data.vehicle = {
    chassis: 'MB1AB42E6TRKX3080',
    engineNumber: 'KTH035751P',
    receivedDate: '2026-07-28',
    deliveryDate: today(),
    workDescription: 'CLOSED CONTAINER ON BADA DOST I5 TNDD CC - NON AC BSVI-PH2 DIESEL',
  };
  data.placeOfSupply = String(bootstrap.data.business.state ?? '');
  const snapshot: Snapshot = {
    data,
    company: bootstrap.data.business,
    template: template.config,
    totals: calculate(data, data.placeOfSupply),
  };
  return (
    <>
      <div className="editor-toolbar">
        <Button variant="outline" size="sm" onClick={onBack}>
          Back to templates
        </Button>
        <strong>{template.name}</strong>
      </div>
      <div className="info-box">
        {template.kind === 'FORM22'
          ? 'This A4 layout matches your supplied Form 22 A. Select an invoice to copy its complete purpose, chassis, engine and vehicle dates. Enter received and delivery dates on the invoice.'
          : `This fixed Letter-size layout matches your supplied document. Enter the To address, purpose and amount under ${template.kind === 'INVOICE' ? 'Invoices' : 'Quotations'}. Update company details under Business profile.`}
      </div>
      <div style={{ height: '75vh' }}>
        <Preview
          snapshot={snapshot}
          doc={{
            kind: template.kind,
            number: 'SAMPLE',
            date: today(),
            dueDate: null,
            status: 'DRAFT',
          }}
        />
      </div>
    </>
  );
}
