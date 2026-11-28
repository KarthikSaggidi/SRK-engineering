'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useState, useEffect, useRef, createContext, useContext } from 'react';
import {
  Files,
  LayoutDashboard,
  FileText,
  ClipboardList,
  CarFront,
  Wallet,
  Settings,
  PanelLeft,
  Search,
  Bell,
  ChevronRight,
  LogOut,
  Check,
  Menu,
  MessageCircle,
  type LucideIcon,
} from 'lucide-react';
import { api, send } from '@/lib/client';
import { Button } from '@/components/ui/button';
import type { Preferences } from '@/types/preferences';
import { dateText, configureFormatting } from '@/lib/format';
export interface ClientUser {
  id: string;
  name: string;
  email: string;
  role: string;
  permissions: string[];
  preferences?: Preferences;
}
const Context = createContext<ClientUser>({
  id: '',
  name: '',
  email: '',
  role: 'VIEWER',
  permissions: [],
});
export const useUser = () => useContext(Context);
const nav: { label: string; href: string; Icon: LucideIcon; permission?: string }[] = [
  { label: 'Dashboard', href: '/dashboard', Icon: LayoutDashboard },
  { label: 'Invoices', href: '/invoices', Icon: FileText },
  { label: 'Quotations', href: '/quotations', Icon: ClipboardList },
  { label: 'Form 22', href: '/form22', Icon: CarFront },
  { label: 'Payments', href: '/payments', Icon: Wallet },
  { label: 'WhatsApp', href: '/whatsapp', Icon: MessageCircle, permission: 'whatsapp' },
  { label: 'Settings', href: '/settings', Icon: Settings },
];
type SearchResult = { id: string; label: string; group: string; href: string };
type Notice = { id: string; title: string; href: string; read: boolean; createdAt: string };
export function Shell({
  preferences: initialPreferences,
  user,
  children,
}: {
  user: ClientUser;
  preferences: Preferences;
  children: React.ReactNode;
}) {
  const [preferences, setPreferences] = useState(initialPreferences);
  useEffect(() => {
    configureFormatting(preferences);
    document.title = preferences.appName;
  }, [preferences]);
  useEffect(() => {
    const listener = (event: Event) => setPreferences((event as CustomEvent<Preferences>).detail);
    window.addEventListener('srk-preferences', listener);
    return () => window.removeEventListener('srk-preferences', listener);
  }, []);
  const pathname = usePathname(),
    [collapsed, setCollapsed] = useState(false),
    [mobile, setMobile] = useState(false),
    [query, setQuery] = useState(''),
    [results, setResults] = useState<SearchResult[]>([]),
    [searching, setSearching] = useState(false),
    [selected, setSelected] = useState(0),
    [notices, setNotices] = useState<{ records: Notice[]; unread: number }>({
      records: [],
      unread: 0,
    });
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    if (query.length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      setSearching(true);
      api<SearchResult[]>(`/api/search?q=${encodeURIComponent(query)}`, { signal: ctrl.signal })
        .then((v) => {
          setResults(v);
          setSelected(0);
        })
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);
  useEffect(() => {
    const load = () =>
      api<typeof notices>('/api/notifications')
        .then(setNotices)
        .catch(() => {});
    void load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === 'Escape') setQuery('');
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);
  const activeModule = nav.find((n) => pathname.startsWith(n.href));
  return (
    <Context.Provider value={{ ...user, preferences }}>
      <div className={`app-shell ${collapsed ? 'is-collapsed' : ''}`}>
        <button
          className={`mobile-backdrop ${mobile ? 'visible' : ''}`}
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
        <aside className={`sidebar ${mobile ? 'is-open' : ''}`}>
          <Link href="/dashboard" className="brand">
            <div className="brand-mark">
              <Files size={23} />
            </div>
            <strong>
              SRK<span>{preferences.appName}</span>
            </strong>
          </Link>
          <div className="workspace-label">WORKSPACE</div>
          <nav>
            {nav
              .filter((item) => !item.permission || user.permissions.includes(item.permission))
              .map(({ label, href, Icon }) => (
                <Link
                  title={label}
                  key={href}
                  href={href}
                  onClick={() => setMobile(false)}
                  className={`nav-item ${pathname.startsWith(href) ? 'active' : ''}`}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                  {pathname.startsWith(href) && <i />}
                </Link>
              ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="workspace-status">
              <ShieldIcon />
              <div>
                <strong>Organized. Accurate. Secure.</strong>
                <p>Your business workspace</p>
              </div>
            </div>
            <details className="profile-menu">
              <summary>
                <div className="avatar">
                  {user.name
                    .split(' ')
                    .map((n) => n[0])
                    .join('')
                    .slice(0, 2)}
                </div>
                <div className="profile-name">
                  <strong>{user.name}</strong>
                  <span>{user.role.replaceAll('_', ' ').toLowerCase()}</span>
                </div>
                <Menu size={15} />
              </summary>
              <div className="profile-popover">
                <Link href="/settings/profile">My profile & password</Link>
                <button onClick={() => signOut({ callbackUrl: '/login' })}>
                  <LogOut size={14} /> Sign out
                </button>
              </div>
            </details>
          </div>
        </aside>
        <div className="app-main">
          <header className="topbar">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Toggle sidebar"
              onClick={() => {
                if (window.innerWidth < 900) setMobile(!mobile);
                else setCollapsed(!collapsed);
              }}
            >
              <PanelLeft size={19} />
            </Button>
            <div className="breadcrumbs">
              <span>Workspace</span>
              <ChevronRight size={13} />
              <strong>{activeModule?.label ?? 'Dashboard'}</strong>
              {pathname.split('/').length > 2 && (
                <>
                  <ChevronRight size={13} />
                  <span>
                    {pathname.endsWith('/new')
                      ? 'New document'
                      : activeModule?.label === 'Settings'
                        ? pathname.split('/').pop()?.replaceAll('-', ' ')
                        : 'Document'}
                  </span>
                </>
              )}
            </div>
            <div className="header-actions">
              <div className="global-search">
                <Search size={16} />
                <input
                  ref={searchRef}
                  aria-label="Search workspace"
                  placeholder="Search anything…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSelected((s) => Math.min(s + 1, results.length - 1));
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSelected((s) => Math.max(0, s - 1));
                    }
                    if (e.key === 'Enter' && results[selected]) {
                      window.location.assign(results[selected].href);
                    }
                  }}
                />
                <kbd>⌘ K</kbd>
                {query.length >= 2 && (
                  <div className="search-results">
                    {searching ? (
                      <p>Searching…</p>
                    ) : results.length ? (
                      results.map((r, i) => (
                        <Link
                          className={i === selected ? 'selected' : ''}
                          key={r.id}
                          href={r.href}
                          onClick={() => setQuery('')}
                        >
                          <span className="eyebrow">{r.group}</span>
                          <strong>{r.label}</strong>
                        </Link>
                      ))
                    ) : (
                      <p>No matching records</p>
                    )}
                  </div>
                )}
              </div>
              {user.permissions.includes('whatsapp') && (
                <Link
                  href="/whatsapp"
                  className="btn btn-ghost btn-icon"
                  aria-label="WhatsApp chats"
                  title="WhatsApp chats"
                >
                  <MessageCircle size={19} />
                </Link>
              )}
              <details className="notifications">
                <summary className="icon-summary" aria-label="Notifications">
                  <Bell size={19} />
                  {notices.unread > 0 && <b>{notices.unread}</b>}
                </summary>
                <div className="notification-panel">
                  <div className="row-between">
                    <strong>Notifications</strong>
                    <button
                      className="text-link"
                      onClick={async () => {
                        await api('/api/notifications', send('PATCH', {}));
                        setNotices((n) => ({
                          unread: 0,
                          records: n.records.map((r) => ({ ...r, read: true })),
                        }));
                      }}
                    >
                      <Check size={14} /> Mark all read
                    </button>
                  </div>
                  {notices.records.length ? (
                    notices.records.map((n) => (
                      <Link
                        href={n.href}
                        key={n.id}
                        onClick={async () => {
                          await api(`/api/notifications/${n.id}`, send('PATCH', {}));
                          setNotices((s) => ({
                            ...s,
                            unread: Math.max(0, s.unread - (n.read ? 0 : 1)),
                            records: s.records.map((r) =>
                              r.id === n.id ? { ...r, read: true } : r,
                            ),
                          }));
                        }}
                      >
                        <strong>
                          {!n.read && '• '}
                          {n.title}
                        </strong>
                        <small>{dateText(n.createdAt)}</small>
                      </Link>
                    ))
                  ) : (
                    <p className="muted">You’re all caught up.</p>
                  )}
                </div>
              </details>
              <details className="top-profile">
                <summary className="avatar" aria-label="Profile menu">
                  {user.name[0]}
                </summary>
                <div className="profile-popover">
                  <Link href="/settings/profile">My profile</Link>
                  <button onClick={() => signOut({ callbackUrl: '/login' })}>Sign out</button>
                </div>
              </details>
            </div>
          </header>
          <main className="page-content">{children}</main>
          <footer className="app-footer">
            <span>SRK Document Desk</span>
            <span>All dates displayed in {preferences.timezone}</span>
          </footer>
        </div>
      </div>
    </Context.Provider>
  );
}
function ShieldIcon() {
  return (
    <div className="status-square">
      <Check size={15} />
    </div>
  );
}
