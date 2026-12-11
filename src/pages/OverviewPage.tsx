import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Plus, ShieldCheck } from 'lucide-react';
import { api } from '../services/api';
import type { DashboardData } from '../types/civicroot';
import { ErrorState, LoadingSkeleton, SemanticLabel } from '../components/ui/StateViews';

export function OverviewPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error || !data) {
    return (
      <ErrorState
        title="Dashboard unavailable"
        message={error || 'No dashboard metrics returned.'}
        onRetry={load}
      />
    );
  }

  const { kpis } = data;
  const kpiCards = [
    { label: 'Total Complaints', value: kpis.total_complaints, sub: 'Stored in Relate graph' },
    { label: 'Open Complaints', value: kpis.open_complaints, sub: 'Awaiting resolution' },
    { label: 'Resolved Complaints', value: kpis.resolved_complaints, sub: 'Closed field tickets' },
    { label: 'Active Investigations', value: kpis.active_investigations, sub: 'Multi-hop root-cause' },
    { label: 'Suspected Recurring', value: kpis.suspected_recurring_issues, sub: 'Reopened or repeat faults' },
    { label: 'High-Priority Risks', value: kpis.high_priority_risks, sub: 'Critical / High score' },
    { label: 'Avg Resolution Time', value: `${kpis.avg_resolution_hours}h`, sub: 'Completed tickets' },
  ];

  return (
    <div className="space-y-6">
      {/* Context Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <p className="text-xs sm:text-sm text-slate-600">{data.synthetic_notice}</p>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/complaints?new=1')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Submit Complaint
          </button>
          <button
            type="button"
            onClick={() => navigate('/investigations')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
            Run Investigation
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <section aria-label="Key civic performance indicators" className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        {kpiCards.map((item) => (
          <div key={item.label} className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs font-medium text-slate-500 truncate">{item.label}</p>
            <p className="text-2xl font-display font-bold text-slate-900 mt-1 tabular-nums">
              {item.value}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 truncate">{item.sub}</p>
          </div>
        ))}
      </section>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-display font-semibold text-slate-900">
                Complaint Intake Trend
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Daily reported vs. open and resolved complaints from Relate
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart data={data.trends} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                <Tooltip />
                <Area type="monotone" dataKey="total" name="Total Reported" stroke="#1d4ed8" fill="#dbeafe" strokeWidth={2} />
                <Area type="monotone" dataKey="resolved" name="Resolved" stroke="#0d9488" fill="#ccfbf1" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">
              Complaints by Category
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Distribution across municipal infrastructure domains
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={data.by_category}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 24, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={130}
                  tick={{ fontSize: 11, fill: '#334155' }}
                />
                <Tooltip />
                <Bar dataKey="count" name="Complaints" fill="#1e3a5f" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Neighbourhood & Department Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">
              Neighbourhood Issue Distribution
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Total complaints vs. unresolved & high-severity incidents
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data.by_neighbourhood} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="neighbourhood" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="total" name="Total" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="open" name="Open" fill="#0d9488" radius={[4, 4, 0, 0]} />
                <Bar dataKey="critical_or_high" name="Critical / High" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4">
            <h2 className="text-base font-display font-semibold text-slate-900">
              Department Workload & SLA
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Assigned work orders from Relate maintenance graph
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                  <th className="py-2 font-medium">Department</th>
                  <th className="py-2 font-medium text-right">Open WOs</th>
                  <th className="py-2 font-medium text-right">Completed</th>
                  <th className="py-2 font-medium text-right">Target SLA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.department_workload.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-slate-900">{d.department}</p>
                      <p className="text-xs text-slate-500 font-mono">{d.code}</p>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-900 font-medium">
                      {d.open_work_orders}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-emerald-700">
                      {d.completed_work_orders}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600">
                      {d.sla_hours}h
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Recent Investigations & Critical Unresolved Issues */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-display font-semibold text-slate-900">
                Recent Root-Cause Investigations
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hypotheses discovered via multi-hop Relate graph traversal
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/investigations')}
              className="text-xs font-medium text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 whitespace-nowrap"
            >
              View all
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {data.recent_investigations.map((inv) => (
              <div
                key={inv.id}
                onClick={() => navigate(`/investigations?id=${encodeURIComponent(inv.id)}`)}
                className="py-3.5 cursor-pointer hover:bg-slate-50 -mx-2 px-2 rounded transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-slate-500">{inv.id}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono tabular-nums text-slate-700">
                      Priority {inv.priority_score}/100
                    </span>
                    <SemanticLabel value={inv.priority_level} />
                  </div>
                </div>
                <h3 className="text-sm font-semibold text-slate-900 mt-1">{inv.title}</h3>
                <p className="text-xs text-slate-600 mt-1 line-clamp-2">{inv.suspected_cause}</p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-2">
                  <span className="tabular-nums">{inv.metrics?.related_complaints || 0} complaints</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{inv.metrics?.affected_neighbourhoods || 0} neighbourhoods</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{inv.metrics?.failed_repairs || 0} prior failed repairs</span>
                  <span aria-hidden="true">·</span>
                  <span>{inv.confidence_level}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-display font-semibold text-slate-900">
                Critical Unresolved Issues
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Open high-severity tickets requiring immediate triage
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/complaints')}
              className="text-xs font-medium text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 whitespace-nowrap"
            >
              Manage
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {data.critical_unresolved.map((c) => (
              <div
                key={c.id}
                onClick={() => navigate(`/complaints?selected=${encodeURIComponent(c.id)}`)}
                className="py-3 cursor-pointer hover:bg-slate-50 -mx-2 px-2 rounded transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-slate-500">{c.id}</span>
                  <SemanticLabel value={c.severity} />
                </div>
                <p className="text-sm font-medium text-slate-900 mt-1 line-clamp-1">{c.title}</p>
                <div className="flex items-center gap-2 text-xs text-slate-500 mt-1">
                  <span>{c.neighbourhood}</span>
                  <span aria-hidden="true">·</span>
                  <span>{c.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{c.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
