'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, send } from '@/lib/client';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Field } from '@/components/ui/common';
import type { WhatsAppResult, WhatsAppStatus } from '@/types/whatsapp';
export interface ShareDocument {
  id: string;
  number: string | null;
  customerName: string;
  phone?: string;
  status: string;
}
export function ShareDocuments({
  documents,
  beforeShare,
  disabled = false,
  onSent,
}: {
  documents: ShareDocument[];
  beforeShare?: () => Promise<void>;
  disabled?: boolean;
  onSent?: () => void;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [phone, setPhone] = useState(''),
    [text, setText] = useState('Please find the attached documents. Thank you.'),
    [includeDrafts, setIncludeDrafts] = useState(false),
    [status, setStatus] = useState<WhatsAppStatus | null>(null),
    [result, setResult] = useState<WhatsAppResult | null>(null),
    [key, setKey] = useState(''),
    [problem, setProblem] = useState(''),
    [checking, setChecking] = useState(false),
    [attempted, setAttempted] = useState(false);
  const drafts = documents.some((d) => d.status === 'DRAFT');
  async function show() {
    if (!documents.length || documents.length > 10) {
      toast.error('Select 1–10 documents to share.');
      return;
    }
    setBusy(true);
    try {
      await beforeShare?.();
      const current = await api<WhatsAppStatus>('/api/whatsapp/status');
      setStatus(current);
      setResult(null);
      setProblem('');
      setIncludeDrafts(false);
      setKey(crypto.randomUUID());
      setAttempted(false);
      const phones = [...new Set(documents.map((d) => d.phone?.replace(/\D/g, '') ?? ''))];
      setPhone(phones.length === 1 ? phones[0] : '');
      setOpen(true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function check() {
    setChecking(true);
    try {
      setResult(await api<WhatsAppResult>('/api/whatsapp/dispatch/' + key));
      setProblem('');
    } catch (e) {
      setProblem(
        (e as Error).message +
          ' Check the recipient’s WhatsApp conversation before starting a new send.',
      );
    } finally {
      setChecking(false);
    }
  }
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled || busy || !documents.length}
        onClick={show}
      >
        <Share2 size={14} />
        {documents.length > 1 ? `Share ${documents.length} bills` : 'Share'}
      </Button>
      <Modal
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
        title="Share through WhatsApp"
      >
        <div className="share-document-list">
          {documents.map((d) => (
            <div key={d.id}>
              <strong>{d.number ?? 'Unnumbered'}</strong>
              <span>
                {d.customerName} · {d.status}
              </span>
            </div>
          ))}
        </div>
        {status?.state !== 'ready' ? (
          <div className="info-box">
            {status?.configured
              ? 'WhatsApp is not connected.'
              : 'WhatsApp has not been configured.'}{' '}
            <Link className="text-link" href="/whatsapp">
              Open WhatsApp connection
            </Link>
          </div>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (attempted) return;
              setBusy(true);
              setProblem('');
              setAttempted(true);
              try {
                const value = await api<WhatsAppResult>('/api/whatsapp/send', {
                  ...send('POST', {
                    key,
                    phone: phone.replace(/[\s()+-]/g, ''),
                    text,
                    documentIds: documents.map((d) => d.id),
                    includeDrafts,
                  }),
                  signal: AbortSignal.timeout(150000),
                });
                setResult(value);
                if (value.status === 'SENT') {
                  toast.success('Documents sent to WhatsApp');
                  onSent?.();
                }
              } catch (e) {
                setProblem((e as Error).message + ' Use Check send status before trying again.');
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field label="Recipient phone (with country code)" required>
              <input
                aria-label="WhatsApp recipient"
                placeholder="919876543210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                pattern="[+0-9 ()-]{7,24}"
                required
                disabled={attempted}
              />
            </Field>
            <p className="inline-help">
              Verify the recipient and selected customers before sending. PDFs are attached directly
              to the message.
            </p>
            <Field label="Message">
              <textarea
                maxLength={4000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={attempted}
              />
            </Field>
            {drafts && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={includeDrafts}
                  onChange={(e) => setIncludeDrafts(e.target.checked)}
                  disabled={attempted}
                  required
                />{' '}
                Include saved documents that have not been issued
              </label>
            )}
            {problem && (
              <div className="error-box" role="alert">
                {problem}
              </div>
            )}
            {result && (
              <div className={result.status === 'SENT' ? 'info-box' : 'error-box'} role="status">
                {result.status === 'SENT'
                  ? `Sent ${result.messages.length} of ${result.total} messages / attachments.`
                  : `Delivery is uncertain. ${result.messages.length} of ${result.total} sends were confirmed. Check the conversation before sending anything again.`}
              </div>
            )}
            <div className="form-actions">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={busy}
              >
                Close
              </Button>
              {attempted && result?.status !== 'SENT' && (
                <Button type="button" variant="outline" onClick={check} disabled={busy || checking}>
                  Check send status
                </Button>
              )}
              {!attempted && (
                <Button disabled={busy || (drafts && !includeDrafts)}>
                  {busy ? 'Sending…' : 'Send PDFs to WhatsApp'}
                </Button>
              )}
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
