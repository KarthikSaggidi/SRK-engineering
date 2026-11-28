'use client';
import Link from 'next/link';
import { monthNames } from '@/types/preferences';
import { useState } from 'react';
import { useResource } from '@/hooks/use-resource';
import { Loading, ErrorState, Empty, Badge } from '@/components/ui/common';
import { money, dateText, today } from '@/lib/format';
import { FileText, Wallet, ClipboardList, CarFront, Activity } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import type { dashboard } from '@/services/dashboard';
import { useUser } from '@/components/layout/shell';
type Data = Awaited<ReturnType<typeof dashboard>>;
const colors = ['#345573', '#63a28b', '#d7a367', '#b9c8d8'];
function range(preset: string, firstMonth = 3) {
  const current = new Date(today()),
    end = new Date(current),
    start = new Date(current);
  switch (preset) {
    case 'today':
      break;
    case 'yesterday':
      start.setUTCDate(start.getUTCDate() - 1);
      end.setUTCDate(end.getUTCDate() - 1);
      break;
    case 'week':
      start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
      break;
    case 'month':
      start.setUTCDate(1);
      break;
    case 'lastmonth':
      start.setUTCDate(1);
      start.setUTCMonth(start.getUTCMonth() - 1);
      end.setUTCDate(0);
      break;
    case 'fy':
      start.setUTCFullYear(start.getUTCFullYear() - (start.getUTCMonth() < firstMonth ? 1 : 0));
      start.setUTCMonth(firstMonth, 1);
      break;
    default:
      return { from: '', to: '' };
  }
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}
export function Dashboard() {
  const user = useUser(),
    [preset, setPreset] = useState('all'),
    [currency, setCurrency] = useState(''),
    [dates, setDates] = useState({ from: '', to: '' });
  const { data, error, loading, refresh } = useResource<Data>(
    `/api/dashboard?${new URLSearchParams({ ...dates, currency: currency.length === 3 ? currency : '' })}`,
  );
  const header = (
    <div className="page-heading">
      <div>
        <span className="eyebrow">BUSINESS OVERVIEW</span>
        <h1>Dashboard</h1>
        <p>A clear view of your documents and receivables.</p>
      </div>
      <div className="date-filter">
        <input
          aria-label="Reporting currency"
          placeholder="Currency"
          maxLength={3}
          style={{ width: 85 }}
          value={currency}
          onChange={(e) => setCurrency(e.target.value.toUpperCase())}
        />
        <select
          aria-label="Dashboard date range"
          value={preset}
          onChange={(e) => {
            setPreset(e.target.value);
            setDates(
              range(
                e.target.value,
                Math.max(0, monthNames.indexOf(user.preferences?.financialYear ?? 'April')),
              ),
            );
          }}
        >
          {[
            ['all', 'All time'],
            ['today', 'Today'],
            ['yesterday', 'Yesterday'],
            ['week', 'This week'],
            ['month', 'This month'],
            ['lastmonth', 'Last month'],
            ['fy', 'This financial year'],
            ['custom', 'Custom range'],
          ].map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {preset === 'custom' && (
          <>
            <input
              aria-label="From date"
              type="date"
              value={dates.from}
              onChange={(e) => setDates((s) => ({ ...s, from: e.target.value }))}
            />
            <input
              aria-label="To date"
              type="date"
              value={dates.to}
              onChange={(e) => setDates((s) => ({ ...s, to: e.target.value }))}
            />
          </>
        )}
      </div>
    </div>
  );
  if (loading)
    return (
      <>
        {header}
        <Loading />
      </>
    );
  if (error || !data)
    return (
      <>
        {header}
        <ErrorState message={error} retry={refresh} />
      </>
    );
  const s = data.summary;
  const chart = (title: string, subtitle: string, children: React.ReactNode) => (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
      </div>
      <div className="chart-wrap">{children}</div>
    </section>
  );
  const recent = (
    title: string,
    records: {
      id: string;
      number: string | null;
      customer?: { name: string };
      status: string;
      total?: unknown;
      amount?: unknown;
    }[],
    module: string,
  ) => (
    <section className="panel">
      <div className="panel-head">
        <h2>{title}</h2>
        <Link className="text-link" href={`/${module}`}>
          View all
        </Link>
      </div>
      {records.length ? (
        <div className="compact-list">
          {records.map((d) => (
            <Link key={d.id} href={module === 'payments' ? '/payments' : `/${module}/${d.id}`}>
              <div className="row-between">
                <strong>
                  {d.number ?? 'Unnumbered'} · {d.customer?.name}
                </strong>
                <Badge status={d.status} />
              </div>
              <small>
                {d.total !== undefined
                  ? money(String(d.total), data.currency)
                  : d.amount !== undefined
                    ? money(String(d.amount), data.currency)
                    : ''}
              </small>
            </Link>
          ))}
        </div>
      ) : (
        <Empty
          title="No records in this period"
          description="Your business activity will appear here."
        />
      )}
    </section>
  );
  return (
    <>
      {header}
      <div className="stats-grid">
        {[
          ['Revenue received', s.revenue, 'payments', true],
          ['Total invoiced', s.invoiced, 'invoices?status=ISSUED', true],
          ['Outstanding', s.outstanding, 'invoices?paymentStatus=OUTSTANDING', true],
          ['Overdue', s.overdue, 'invoices?paymentStatus=OVERDUE', true],
          ['Total invoices', s.invoices, 'invoices', false],
          ['Total quotations', s.quotations, 'quotations', false],
          ['Form 22 documents', s.form22, 'form22', false],
          ['Payments received', s.payments, 'payments', false],
        ].map(([label, value, module, currency]) => (
          <Link href={`/${module}`} className="stat-card" key={String(label)}>
            <div className="stat-top">
              {String(label)}
              <Wallet size={16} />
            </div>
            <div className="stat-value">
              {currency ? money(String(value), data.currency) : String(value)}
            </div>
            <div className="stat-note">Based on database records · {data.currency}</div>
          </Link>
        ))}
      </div>
      {user.permissions.includes('create') && (
        <div className="quick-actions">
          {[
            { label: 'Create invoice', href: 'invoices/new', Icon: FileText },
            { label: 'Create quotation', href: 'quotations/new', Icon: ClipboardList },
            { label: 'Create Form 22', href: 'form22/new', Icon: CarFront },
            ...(user.permissions.includes('payments')
              ? [{ label: 'Record payment', href: 'payments?new=true', Icon: Wallet }]
              : []),
          ].map(({ label, href, Icon }) => (
            <Link className="quick-action" href={`/${href}`} key={href}>
              <Icon size={18} />
              {label}
            </Link>
          ))}
        </div>
      )}
      <div className="dashboard-charts">
        {chart(
          'Monthly revenue',
          'Posted receipts, net of refunds',
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.trend}>
              <CartesianGrid vertical={false} stroke="#eef1f5" />
              <XAxis dataKey="month" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip />
              <Area
                isAnimationActive={false}
                type="monotone"
                dataKey="collected"
                stroke="#438775"
                fill="#eaf4f0"
              />
            </AreaChart>
          </ResponsiveContainer>,
        )}
        {chart(
          'Invoice payment status',
          'Issued invoices in the selected period',
          data.paymentStatus.some((p) => p.value) ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  isAnimationActive={false}
                  data={data.paymentStatus}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={55}
                  outerRadius={80}
                >
                  {data.paymentStatus.map((p, i) => (
                    <Cell key={p.name} fill={colors[i]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 10 }} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <Empty
              title="No issued invoices"
              description="Payment distribution appears after issuance."
            />
          ),
        )}
      </div>
      <div className="dashboard-charts">
        {chart(
          'Invoiced vs collected',
          'Monthly document totals and receipts',
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.trend}>
              <CartesianGrid vertical={false} stroke="#eef1f5" />
              <XAxis dataKey="month" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar
                isAnimationActive={false}
                dataKey="invoiced"
                fill="#345573"
                radius={[2, 2, 0, 0]}
              />
              <Bar
                isAnimationActive={false}
                dataKey="collected"
                fill="#91bba9"
                radius={[2, 2, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>,
        )}
        {chart(
          'Quotation conversion',
          'Converted quotations as a share of all quotations',
          <div className="empty" style={{ padding: 25, minHeight: 220 }}>
            <ClipboardList size={26} color="#8099ad" />
            <strong style={{ fontSize: 40, fontWeight: 500 }}>
              {data.conversion.total
                ? Math.round((data.conversion.converted / data.conversion.total) * 100)
                : 0}
              %
            </strong>
            <span className="muted">
              {data.conversion.converted} converted / {data.conversion.total} quotations
            </span>
          </div>,
        )}
      </div>
      <div className="dashboard-charts">
        {chart(
          'Document creation',
          'Invoices, quotations and vehicle documents',
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.trend}>
              <CartesianGrid vertical={false} stroke="#eef1f5" />
              <XAxis dataKey="month" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar isAnimationActive={false} dataKey="invoices" fill="#345573" />
              <Bar isAnimationActive={false} dataKey="quotations" fill="#91bba9" />
              <Bar isAnimationActive={false} dataKey="certificates" fill="#d7a367" />
            </BarChart>
          </ResponsiveContainer>,
        )}
        {chart(
          'Payment methods',
          'Net receipts by collection method',
          data.paymentMethods.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  isAnimationActive={false}
                  data={data.paymentMethods}
                  dataKey="value"
                  nameKey="name"
                  outerRadius={80}
                >
                  {data.paymentMethods.map((p, i) => (
                    <Cell key={p.name} fill={colors[i % colors.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 10 }} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <Empty title="No payments yet" />
          ),
        )}
      </div>
      <div className="dashboard-secondary">
        {recent('Recent invoices', data.recentInvoices, 'invoices')}
        {recent('Recent quotations', data.recentQuotations, 'quotations')}
        {recent('Recent Form 22', data.recentForm22, 'form22')}
        {recent('Recent payments', data.recentPayments, 'payments')}
        {recent('Outstanding invoices', data.outstanding, 'invoices')}
        {recent(
          'Overdue invoices',
          data.outstanding.filter((d) => d.paymentStatus === 'OVERDUE'),
          'invoices',
        )}
        {recent('Upcoming due dates', data.upcoming, 'invoices')}
        {recent('Expiring quotations', data.expiring, 'quotations')}
        <section className="panel">
          <div className="panel-head">
            <h2>Recent activity</h2>
          </div>
          {data.activity.length ? (
            data.activity.map((a) => (
              <div className="activity-item" key={a.id}>
                <div className="activity-dot">
                  <Activity size={13} />
                </div>
                <div>
                  <strong>{a.action.replaceAll('_', ' ').toLowerCase()}</strong>
                  <p>
                    {a.userName} · {dateText(a.createdAt)}
                  </p>
                </div>
              </div>
            ))
          ) : (
            <Empty title="No recent activity" />
          )}
        </section>
      </div>
    </>
  );
}
