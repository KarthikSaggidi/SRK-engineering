'use client';
import { useCallback, useEffect, useState } from 'react';
import { MessageCircle, Paperclip, RefreshCw, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, send } from '@/lib/client';
import { useUser } from '@/components/layout/shell';
import { Button } from '@/components/ui/button';
import { Field, ErrorState } from '@/components/ui/common';
import { Modal } from '@/components/ui/dialog';
import type {
  WhatsAppStatus,
  WhatsAppChat,
  WhatsAppMessage,
  WhatsAppResult,
} from '@/types/whatsapp';
const stateLabels: Record<string, string> = {
  not_configured: 'Setup required',
  disconnected: 'Disconnected',
  initializing: 'Starting WhatsApp…',
  qr: 'Scan to connect',
  authenticated: 'Synchronizing…',
  ready: 'Connected',
  auth_failure: 'Connection expired',
  error: 'Connection failed',
};
export function WhatsAppWorkspace() {
  const user = useUser(),
    manage = user.permissions.includes('whatsapp.manage');
  const [status, setStatus] = useState<WhatsAppStatus | null>(null),
    [problem, setProblem] = useState(''),
    [busy, setBusy] = useState(false),
    [disconnect, setDisconnect] = useState(false);
  const load = useCallback(async () => {
    try {
      setStatus(await api<WhatsAppStatus>('/api/whatsapp/status'));
      setProblem('');
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 5000);
    return () => clearInterval(timer);
  }, [load]);
  async function connection(action: 'connect' | 'disconnect') {
    setBusy(true);
    try {
      await api(`/api/whatsapp/${action}`, send('POST', {}));
      await load();
      setDisconnect(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="whatsapp-workspace">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>
              <MessageCircle size={18} /> WhatsApp
            </h2>
            <p>
              {stateLabels[status?.state ?? ''] ?? 'Checking connection…'}
              {status?.account ? ` · +${status.account}` : ''}
            </p>
          </div>
          <div className="heading-actions">
            <Button size="sm" variant="outline" onClick={load} disabled={busy}>
              <RefreshCw size={14} />
              Refresh
            </Button>
            {manage &&
              status?.configured &&
              (status.state === 'ready' ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDisconnect(true)}
                  disabled={busy}
                >
                  Disconnect
                </Button>
              ) : (
                <Button
                  size="sm"
                  disabled={busy || ['initializing', 'qr', 'authenticated'].includes(status.state)}
                  onClick={() => connection('connect')}
                >
                  Connect WhatsApp
                </Button>
              ))}
          </div>
        </div>
        {problem && <ErrorState message={problem} retry={load} />}
        {status && !status.configured && (
          <div className="settings-section">
            <div className="info-box">
              The WhatsApp connection service must be started by your administrator. Once
              configured, connect here and scan the QR code from WhatsApp → Linked devices → Link a
              device.
            </div>
          </div>
        )}
        {status?.qrData && (
          <div className="whatsapp-pairing">
            <img src={status.qrData} width={270} height={270} alt="WhatsApp connection QR code" />
            <div>
              <h3>Link your WhatsApp</h3>
              <p>
                {status.pairingMethod === 'CAMERA' ? (
                  <>
                    Open your phone’s camera and scan this code. Follow the link in WhatsApp; it may
                    ask you to scan the code again to finish linking.
                  </>
                ) : (
                  <>
                    Open WhatsApp on your phone, choose{' '}
                    <strong>Linked devices → Link a device</strong>, and scan this code.
                  </>
                )}
              </p>
              <p className="muted">
                The code refreshes automatically. Anyone granted WhatsApp access in this workspace
                can use the linked company inbox.
              </p>
            </div>
          </div>
        )}
        {status?.state === 'qr' && !manage && (
          <p className="settings-section muted">
            Ask an administrator with WhatsApp connection permission to scan the code.
          </p>
        )}
        {['initializing', 'authenticated'].includes(status?.state ?? '') && (
          <p className="settings-section muted">
            Preparing the connection. This may take a moment…
          </p>
        )}
      </section>
      {status?.state === 'ready' && <ChatInbox />}
      <Modal open={disconnect} onOpenChange={setDisconnect} title="Disconnect WhatsApp?">
        <p>
          The company inbox will stop synchronizing. You will need to scan a new code to reconnect.
        </p>
        <div className="form-actions">
          <Button variant="outline" onClick={() => setDisconnect(false)} disabled={busy}>
            Keep connected
          </Button>
          <Button variant="destructive" onClick={() => connection('disconnect')} disabled={busy}>
            Disconnect
          </Button>
        </div>
      </Modal>
    </div>
  );
}
function ChatInbox() {
  const [chats, setChats] = useState<WhatsAppChat[]>([]),
    [chatId, setChatId] = useState(''),
    [phone, setPhone] = useState(''),
    [messages, setMessages] = useState<WhatsAppMessage[]>([]),
    [query, setQuery] = useState(''),
    [text, setText] = useState(''),
    [files, setFiles] = useState<{ id: string; name: string }[]>([]),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [problem, setProblem] = useState(''),
    [sendKey, setSendKey] = useState(''),
    [uncertain, setUncertain] = useState(false),
    [result, setResult] = useState<WhatsAppResult | null>(null);
  const loadChats = useCallback(async () => {
    try {
      setChats(await api<WhatsAppChat[]>('/api/whatsapp/chats'));
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void loadChats();
    const t = setInterval(() => {
      if (!document.hidden) void loadChats();
    }, 15000);
    return () => clearInterval(t);
  }, [loadChats]);
  useEffect(() => {
    const ctrl = new AbortController();
    const load = async () => {
      if (!chatId) {
        setMessages([]);
        return;
      }
      try {
        const value = await api<WhatsAppMessage[]>(
          `/api/whatsapp/messages?chatId=${encodeURIComponent(chatId)}`,
          { signal: ctrl.signal },
        );
        if (!ctrl.signal.aborted) setMessages(value);
      } catch (e) {
        if (!ctrl.signal.aborted) setProblem((e as Error).message);
      }
    };
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 6000);
    return () => {
      ctrl.abort();
      clearInterval(timer);
    };
  }, [chatId]);
  function choose(id: string) {
    setChatId(id);
    setMessages([]);
    setText('');
    setFiles([]);
    setProblem('');
    setUncertain(false);
    setResult(null);
  }
  function completed(value: WhatsAppResult) {
    setResult(value);
    if (value.status === 'SENT') {
      setText('');
      setFiles([]);
      setUncertain(false);
      setProblem('');
      if (!chatId) setChatId(value.chatId);
      void loadChats();
      toast.success('Sent to WhatsApp');
    } else {
      setUncertain(true);
      setProblem('Delivery is uncertain. Check the conversation before sending again.');
    }
  }
  const active = chats.find((c) => c.id === chatId);
  return (
    <section className="panel whatsapp-inbox">
      <aside className="whatsapp-chat-list">
        <div className="whatsapp-chat-search">
          <h3>Conversations</h3>
          <input
            aria-label="Search WhatsApp chats"
            placeholder="Search chats…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={busy || uploading || uncertain}
            onClick={() => choose('')}
          >
            New conversation
          </Button>
        </div>
        <div className="whatsapp-threads">
          {chats
            .filter((c) => (c.name + c.id).toLowerCase().includes(query.toLowerCase()))
            .map((c) => (
              <button
                className={chatId === c.id ? 'active' : ''}
                key={c.id}
                disabled={busy || uploading || uncertain}
                onClick={() => choose(c.id)}
              >
                <strong>{c.name || c.id.split('@')[0]}</strong>
                <small>
                  +{c.id.split('@')[0]}
                  {c.unread ? ` · ${c.unread} unread` : ''}
                </small>
              </button>
            ))}
          {!chats.length && (
            <p className="muted">No conversations yet. Start one with a phone number.</p>
          )}
        </div>
      </aside>
      <div className="whatsapp-conversation">
        <div className="panel-head">
          <h3>{active?.name ?? (chatId ? '+' + chatId.split('@')[0] : 'New conversation')}</h3>
        </div>
        <div className="whatsapp-messages" aria-label="WhatsApp messages">
          {messages.map((m) => (
            <div key={m.id} className={`whatsapp-message ${m.fromMe ? 'outgoing' : ''}`}>
              <p>{m.body}</p>
              {m.hasMedia && (
                <a
                  className="text-link"
                  href={`/api/whatsapp/media?${new URLSearchParams({ chatId, id: m.id })}`}
                >
                  <Paperclip size={13} />
                  Download attachment
                </a>
              )}
              <small>
                {new Date(m.timestamp * 1000).toLocaleString()}
                {m.fromMe
                  ? m.ack >= 3
                    ? ' · Read'
                    : m.ack >= 2
                      ? ' · Delivered'
                      : m.ack === -1
                        ? ' · Failed'
                        : ' · Sent'
                  : ''}
              </small>
            </div>
          ))}
          {chatId && !messages.length && <p className="muted">No recent messages available.</p>}
        </div>
        <form
          className="whatsapp-compose"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || uncertain) return;
            setBusy(true);
            setProblem('');
            const key = crypto.randomUUID();
            setSendKey(key);
            try {
              completed(
                await api<WhatsAppResult>('/api/whatsapp/send', {
                  ...send('POST', {
                    key,
                    chatId,
                    phone: chatId ? '' : phone.replace(/[\s()+-]/g, ''),
                    text,
                    uploadIds: files.map((f) => f.id),
                  }),
                  signal: AbortSignal.timeout(150000),
                }),
              );
            } catch (e) {
              setUncertain(true);
              setProblem((e as Error).message + ' Check send status before resending.');
            } finally {
              setBusy(false);
            }
          }}
        >
          {!chatId && (
            <Field label="Recipient phone (with country code)" required>
              <input
                aria-label="Chat recipient phone"
                placeholder="919876543210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                disabled={busy || uncertain}
              />
            </Field>
          )}
          {problem && (
            <div className="error-box" role="alert">
              {problem}
            </div>
          )}
          {result?.status === 'SENT' && (
            <p className="inline-help" role="status">
              Sent successfully.
            </p>
          )}
          <Field label="WhatsApp message">
            <textarea
              aria-label="WhatsApp message"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={4000}
              disabled={busy || uncertain}
              placeholder="Write a message…"
            />
          </Field>
          {files.map((f) => (
            <div className="whatsapp-file" key={f.id}>
              <Paperclip size={13} />
              {f.name}
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                disabled={busy || uncertain}
                onClick={() => setFiles(files.filter((x) => x.id !== f.id))}
              >
                <X size={13} />
              </button>
            </div>
          ))}
          <div className="row-between">
            <label className="btn btn-outline btn-sm">
              <Paperclip size={14} />
              {uploading ? 'Uploading…' : 'Attach files'}
              <input
                type="file"
                className="sr-only"
                aria-label="Attach WhatsApp files"
                accept="application/pdf,image/png,image/jpeg,image/webp"
                multiple
                disabled={busy || uploading || uncertain}
                onChange={async (e) => {
                  const chosen = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (files.length + chosen.length > 10) {
                    toast.error('Attach up to 10 files.');
                    return;
                  }
                  setUploading(true);
                  try {
                    for (const file of chosen) {
                      const form = new FormData();
                      form.set('file', file);
                      const saved = await api<{ id: string; name: string }>('/api/uploads', {
                        method: 'POST',
                        body: form,
                      });
                      setFiles((f) => [...f, saved]);
                    }
                  } catch (e) {
                    toast.error((e as Error).message);
                  } finally {
                    setUploading(false);
                  }
                }}
              />
            </label>
            <Button disabled={busy || uploading || uncertain || (!text.trim() && !files.length)}>
              <Send size={14} />
              {busy ? 'Sending…' : 'Send'}
            </Button>
          </div>
          <p className="inline-help">
            PDF, PNG, JPEG or WebP · up to 10 MB per file, 25 MB combined.
          </p>
          {uncertain && (
            <div className="form-actions">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    completed(await api<WhatsAppResult>('/api/whatsapp/dispatch/' + sendKey));
                  } catch (e) {
                    setProblem(
                      (e as Error).message +
                        ' Verify the conversation before creating another message.',
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Check send status
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setUncertain(false);
                  setProblem('');
                  setText('');
                  setFiles([]);
                  setResult(null);
                }}
              >
                I checked the conversation — new message
              </Button>
            </div>
          )}
        </form>
      </div>
    </section>
  );
}
