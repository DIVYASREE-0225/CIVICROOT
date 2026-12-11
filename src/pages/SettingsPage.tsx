import React, { useCallback, useEffect, useState } from 'react';
import { Database, RotateCcw } from 'lucide-react';
import { api } from '../services/api';
import type { HealthInfo } from '../types/civicroot';
import {
  ConfirmDialog,
  ErrorState,
  LoadingSkeleton,
  ToastBanner,
} from '../components/ui/StateViews';

export function SettingsPage() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [aiStatus, setAiStatus] = useState<{ optional_llm_configured: boolean; engine: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, ai] = await Promise.all([api.getHealth(), api.getAiStatus()]);
      setHealth(h);
      setAiStatus(ai);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch diagnostics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleResetDemo = async () => {
    setConfirmOpen(false);
    setResetting(true);
    try {
      const res = await api.resetDemoData();
      setToast({
        type: 'success',
        message: `Demo dataset reset cleanly (${res.complaints} synthetic complaints and 3 core investigations restored).`,
      });
      await load();
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Reset failed',
      });
    } finally {
      setResetting(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error || !health) return <ErrorState message={error || 'Health unavailable'} onRetry={load} />;

  return (
    <div className="space-y-6 max-w-4xl">
      {toast && (
        <ToastBanner
          type={toast.type}
          message={toast.message}
          onDismiss={() => setToast(null)}
        />
      )}

      {/* Relate Database Diagnostics */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Database className="w-5 h-5 text-blue-700" />
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900">
              Persistent Graph Database (Neo4j Relate)
            </h2>
            <p className="text-xs text-slate-500">
              Embedded disk-backed Cypher graph store
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm pt-2 border-t border-slate-100">
          <div>
            <dt className="text-xs text-slate-500">Engine</dt>
            <dd className="font-mono text-slate-900 mt-0.5">{health.engine}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Storage Path</dt>
            <dd className="font-mono text-xs text-slate-900 mt-0.5 break-all">{health.db_path}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Graph Volume</dt>
            <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
              {health.node_count} nodes · {health.relationship_count} relationships
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Store Size on Disk</dt>
            <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
              {(health.disk_bytes / 1024).toFixed(1)} KB ({health.persistent ? 'Persistent' : 'Memory'})
            </dd>
          </div>
        </dl>
      </div>

      {/* AI & Scoring Configuration */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <h2 className="text-base font-display font-semibold text-slate-900">
          Investigation Intelligence & Priority Formula
        </h2>
        <p className="text-xs text-slate-600">
          Active Extraction Engine: <span className="font-medium text-slate-900">{aiStatus?.engine}</span>
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 font-medium">Priority Scoring Factor</th>
                <th className="py-2 font-medium text-right">Max Weight</th>
                <th className="py-2 font-medium pl-4">Rule</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              <tr>
                <td className="py-2 font-medium">Related Complaint Volume</td>
                <td className="py-2 text-right font-mono">25 pts</td>
                <td className="py-2 pl-4">2.0 pts per connected complaint</td>
              </tr>
              <tr>
                <td className="py-2 font-medium">Neighbourhood Spread</td>
                <td className="py-2 text-right font-mono">15 pts</td>
                <td className="py-2 pl-4">3.0 pts per affected neighbourhood</td>
              </tr>
              <tr>
                <td className="py-2 font-medium">Severity Profile</td>
                <td className="py-2 text-right font-mono">20 pts</td>
                <td className="py-2 pl-4">Weighted Critical (20) / High (15) / Medium (9) / Low (4)</td>
              </tr>
              <tr>
                <td className="py-2 font-medium">Recurrence & Reopened Incidents</td>
                <td className="py-2 text-right font-mono">15 pts</td>
                <td className="py-2 pl-4">2.5 pts per recurring or reopened complaint</td>
              </tr>
              <tr>
                <td className="py-2 font-medium">Prior Unsuccessful Repairs</td>
                <td className="py-2 text-right font-mono">15 pts</td>
                <td className="py-2 pl-4">5.0 pts per Failed / Temporary Patch repair record</td>
              </tr>
              <tr>
                <td className="py-2 font-medium">Unresolved Age & Public Safety</td>
                <td className="py-2 text-right font-mono">10 pts</td>
                <td className="py-2 pl-4">Open ticket duration + water/road safety exposure</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Demo Data Maintenance */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-display font-semibold text-slate-900">
            Demo Dataset Management
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Restores the Relate store to the baseline 54 synthetic complaints, 12 assets, 14 repair records, 12 work orders, and 3 root-cause investigations.
          </p>
        </div>
        <button
          type="button"
          disabled={resetting}
          onClick={() => setConfirmOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-4 h-4" />
          {resetting ? 'Resetting...' : 'Reset Demo Dataset'}
        </button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Reset Relate graph database?"
        message="This will remove any newly submitted complaints, custom investigations, and work orders, restoring the baseline synthetic demo dataset."
        confirmLabel="Reset Demo Data"
        destructive={true}
        onConfirm={handleResetDemo}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
