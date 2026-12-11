import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { api } from '../services/api';
import { ErrorState, LoadingSkeleton, SemanticLabel, ToastBanner } from '../components/ui/StateViews';

export function AnalyticsPage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getAnalytics>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAnalytics();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleExportCsv = async () => {
    setExporting(true);
    setToast(null);
    try {
      await api.downloadAnalyticsCsv();
      setToast({
        type: 'success',
        message: 'CSV report downloaded from Relate analytics endpoint.',
      });
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to export CSV report',
      });
    } finally {
      setExporting(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error || !data) {
    return <ErrorState message={error || 'Analytics unavailable.'} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      {toast && (
        <ToastBanner
          type={toast.type}
          message={toast.message}
          onDismiss={() => setToast(null)}
        />
      )}

      {/* Header & Export */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-semibold text-slate-900">
            Municipal Performance & Root-Cause Analytics
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            All tables and metrics are computed directly from Relate graph records
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={exporting}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          <Download className="w-4 h-4" />
          {exporting ? 'Exporting...' : 'Export CSV'}
        </button>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-display font-semibold text-slate-900 mb-3">
            Repair Record Outcomes
          </h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data.repair_outcomes} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="outcome" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" name="Repairs" fill="#0d9488" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-display font-semibold text-slate-900 mb-3">
            Department Work-Order Throughput
          </h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data.department_performance} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="open_work_orders" name="Open WOs" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="completed_work_orders" name="Completed WOs" fill="#16a34a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recurring Asset Hotspots */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h3 className="text-sm font-display font-semibold text-slate-900">
          Recurring Asset Failure Analysis (Relate Multi-Hop Aggregation)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 font-medium">Asset ID</th>
                <th className="py-2 font-medium">Public Asset Name</th>
                <th className="py-2 font-medium">Infrastructure Type</th>
                <th className="py-2 font-medium text-right">Linked Complaints</th>
                <th className="py-2 font-medium text-right">Repair Attempts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.recurring_asset_analysis.map((row) => (
                <tr key={row.asset_id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-mono text-xs text-slate-500">{row.asset_id}</td>
                  <td className="py-2.5 font-medium text-slate-900">{row.asset_name}</td>
                  <td className="py-2.5 text-slate-600">{row.infra_type}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {row.complaint_count}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {row.repair_count}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Investigation Portfolio Report */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h3 className="text-sm font-display font-semibold text-slate-900">
          Investigation Summary Report
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 font-medium">ID</th>
                <th className="py-2 font-medium">Investigation Title</th>
                <th className="py-2 font-medium">Priority</th>
                <th className="py-2 font-medium text-right">Priority Score</th>
                <th className="py-2 font-medium text-right">Heuristic Alignment</th>
                <th className="py-2 font-medium text-right">Complaints</th>
                <th className="py-2 font-medium text-right">Areas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.investigation_report.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-mono text-xs text-slate-500">{inv.id}</td>
                  <td className="py-2.5 font-medium text-slate-900">{inv.title}</td>
                  <td className="py-2.5">
                    <SemanticLabel value={inv.priority_level} />
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{inv.priority_score}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{inv.confidence_score}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{inv.related_complaints}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums">{inv.affected_neighbourhoods}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
