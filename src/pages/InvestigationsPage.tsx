import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ClipboardPlus,
  GitBranch,
  Info,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../services/api';
import type {
  Complaint,
  Department,
  InvestigationDetail,
  InvestigationSummary,
} from '../types/civicroot';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  SemanticLabel,
  ToastBanner,
} from '../components/ui/StateViews';

export function InvestigationsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('id'));
  const [detail, setDetail] = useState<InvestigationDetail | null>(null);

  const [complaintsList, setComplaintsList] = useState<Complaint[]>([]);
  const [neighbourhoods, setNeighbourhoods] = useState<Array<{ id: string; name: string }>>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  const [mode, setMode] = useState<'complaint' | 'neighbourhood' | 'group'>('complaint');
  const [seedComplaintId, setSeedComplaintId] = useState(searchParams.get('runComplaint') || '');
  const [seedNeighbourhood, setSeedNeighbourhood] = useState(searchParams.get('neighbourhood') || 'Madhapur');
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [radiusMeters, setRadiusMeters] = useState(650);

  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [creatingWoIndex, setCreatingWoIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [invRes, cmpRes, refRes] = await Promise.all([
        api.getInvestigations(),
        api.getComplaints({ page: 1, page_size: 80 }),
        api.getReferenceOptions(),
      ]);
      setInvestigations(invRes.items);
      setComplaintsList(cmpRes.items);
      setNeighbourhoods(refRes.neighbourhoods);
      setDepartments(refRes.departments);

      if (!seedComplaintId && cmpRes.items.length > 0) {
        setSeedComplaintId(cmpRes.items[0].id);
      }

      const paramId = searchParams.get('id');
      if (paramId) {
        setSelectedId(paramId);
      } else if (!selectedId && invRes.items.length > 0) {
        setSelectedId(invRes.items[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load investigations');
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const runCmp = searchParams.get('runComplaint');
    if (runCmp) {
      setMode('complaint');
      setSeedComplaintId(runCmp);
    }
  }, [searchParams]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await api.getInvestigationDetail(id);
      setDetail(res);
    } catch (err) {
      setDetail(null);
      setDetailError(err instanceof Error ? err.message : 'Failed to load investigation report');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const handleRunInvestigation = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setToast(null);
    try {
      const payload =
        mode === 'complaint'
          ? { complaint_id: seedComplaintId, radius_meters: radiusMeters }
          : mode === 'neighbourhood'
          ? { neighbourhood: seedNeighbourhood, radius_meters: radiusMeters }
          : { complaint_ids: selectedGroupIds, radius_meters: radiusMeters };

      const result = await api.runInvestigation(payload);
      setToast({
        type: 'success',
        message: `Relate investigation ${result.id} generated with ${result.metrics.related_complaints} linked complaints.`,
      });
      const invRes = await api.getInvestigations();
      setInvestigations(invRes.items);
      setSelectedId(result.id);
      setDetail(result);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Investigation failed',
      });
    } finally {
      setRunning(false);
    }
  };

  const handleCreateWorkOrderFromRec = async (idx: number) => {
    if (!detail || !detail.recommendations?.[idx]) return;
    const rec = detail.recommendations[idx];
    const deptId = rec.suggested_department_id || departments[0]?.id || 'DEPT-WATER';
    setCreatingWoIndex(idx);
    try {
      const wo = await api.createWorkOrder({
        title: rec.action.slice(0, 180),
        description: `${rec.reason} Verification required: ${rec.verification_required}`,
        priority: rec.priority === 'Critical' || rec.priority === 'High' || rec.priority === 'Medium' || rec.priority === 'Low' ? rec.priority : 'High',
        department_id: deptId,
        complaint_ids: rec.related_complaints.slice(0, 5),
        investigation_id: detail.id,
        asset_id: detail.primary_asset?.id || null,
        due_date: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
        repair_notes: `Generated from investigation ${detail.id}.`,
      });
      setToast({
        type: 'success',
        message: `Work order ${wo.id} created and linked to ${detail.id}.`,
      });
      const refreshed = await api.getInvestigationDetail(detail.id);
      setDetail(refreshed);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not create work order',
      });
    } finally {
      setCreatingWoIndex(null);
    }
  };

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error) return <ErrorState message={error} onRetry={loadAll} />;

  return (
    <div className="space-y-6">
      {toast && (
        <ToastBanner
          type={toast.type}
          message={toast.message}
          onDismiss={() => setToast(null)}
        />
      )}

      {/* Discovery Trigger Console */}
      <form
        onSubmit={handleRunInvestigation}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900">
              Complaint-to-Cause Discovery Engine
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Queries Relate for spatial proximity, shared assets, repair failures, and multi-hop relationships
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {(
              [
                { id: 'complaint', label: 'From Complaint' },
                { id: 'neighbourhood', label: 'By Neighbourhood' },
                { id: 'group', label: 'Complaint Group' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          {mode === 'complaint' && (
            <div className="md:col-span-6">
              <label htmlFor="inv-seed-cmp" className="block text-xs font-medium text-slate-600 mb-1">
                Seed Complaint
              </label>
              <select
                id="inv-seed-cmp"
                value={seedComplaintId}
                onChange={(e) => setSeedComplaintId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {complaintsList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id} — {c.title} ({c.neighbourhood || 'Unspecified'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'neighbourhood' && (
            <div className="md:col-span-6">
              <label htmlFor="inv-seed-nb" className="block text-xs font-medium text-slate-600 mb-1">
                Target Neighbourhood
              </label>
              <select
                id="inv-seed-nb"
                value={seedNeighbourhood}
                onChange={(e) => setSeedNeighbourhood(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {neighbourhoods.map((n) => (
                  <option key={n.id} value={n.name}>
                    {n.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'group' && (
            <div className="md:col-span-6">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Select Complaints ({selectedGroupIds.length} selected)
              </label>
              <div className="max-h-28 overflow-y-auto border border-slate-300 rounded-lg p-2 space-y-1 bg-slate-50">
                {complaintsList.slice(0, 20).map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedGroupIds.includes(c.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedGroupIds((prev) => [...prev, c.id]);
                        } else {
                          setSelectedGroupIds((prev) => prev.filter((id) => id !== c.id));
                        }
                      }}
                    />
                    <span className="font-mono text-slate-500">{c.id}</span>
                    <span className="truncate">{c.title}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="md:col-span-3">
            <label htmlFor="inv-radius" className="block text-xs font-medium text-slate-600 mb-1">
              Spatial Proximity Radius (meters)
            </label>
            <input
              id="inv-radius"
              type="number"
              min={100}
              max={5000}
              step={50}
              value={radiusMeters}
              onChange={(e) => setRadiusMeters(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={running || (mode === 'group' && selectedGroupIds.length === 0)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              {running ? 'Traversing Relate...' : 'Run Discovery'}
            </button>
          </div>
        </div>
      </form>

      {/* Main Split: Investigation List + Deep Investigation Report */}
      {investigations.length === 0 ? (
        <EmptyState
          title="No investigations recorded yet"
          description="Select a complaint or neighbourhood above to discover shared infrastructure causes."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Rail */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            <div className="px-4 py-3 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Active & Historical Investigations ({investigations.length})
              </h3>
            </div>
            {investigations.map((inv) => {
              const active = inv.id === selectedId;
              return (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => setSelectedId(inv.id)}
                  className={`w-full text-left p-4 transition-colors hover:bg-slate-50 ${
                    active ? 'bg-blue-50/60' : ''
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-500">{inv.id}</span>
                    <SemanticLabel value={inv.priority_level} />
                  </div>
                  <p className="text-sm font-semibold text-slate-900 mt-1">{inv.title}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-2">
                    <span className="font-mono tabular-nums">Score {inv.priority_score}/100</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{inv.metrics?.related_complaints || 0} complaints</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{inv.metrics?.affected_neighbourhoods || 0} areas</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Investigation Workbench */}
          <div className="lg:col-span-8 space-y-6">
            {detailLoading ? (
              <LoadingSkeleton rows={6} />
            ) : detailError || !detail ? (
              <ErrorState
                title="Unable to load investigation report"
                message={detailError || 'Investigation details unavailable.'}
                onRetry={selectedId ? () => loadDetail(selectedId) : undefined}
              />
            ) : (
              <>
                {/* Hypothesis Header Card */}
                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                        <span>{detail.id}</span>
                        <span aria-hidden="true">·</span>
                        <span>{detail.status}</span>
                        <span aria-hidden="true">·</span>
                        <span>Trigger: {detail.trigger_type}</span>
                      </div>
                      <h2 className="text-xl font-display font-bold text-slate-900 mt-1">
                        {detail.title}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/graph?investigation=${encodeURIComponent(detail.id)}`)}
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <GitBranch className="w-4 h-4" />
                      Explore in Graph
                    </button>
                  </div>

                  {/* Hypothesis Disclaimer */}
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                          Suspected Common Cause ({detail.confidence_level})
                        </p>
                        <p className="text-sm font-medium text-slate-900 mt-1">
                          {detail.suspected_cause}
                        </p>
                        <p className="text-xs text-slate-600 mt-2">
                          <span className="font-semibold">Epistemic Boundary:</span> Discovered graph correlations form an investigative hypothesis, not proof of causation. Physical inspection is required before capital intervention.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* 6 Calculated Graph Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {[
                      { label: 'Related Complaints', value: detail.metrics.related_complaints },
                      { label: 'Neighbourhoods', value: detail.metrics.affected_neighbourhoods },
                      { label: 'Suspected Assets', value: detail.metrics.suspected_assets },
                      { label: 'Prior Repairs', value: detail.metrics.previous_repairs },
                      { label: 'Recurring Issues', value: detail.metrics.recurring_incidents },
                      { label: 'Departments', value: detail.metrics.departments_involved },
                    ].map((m) => (
                      <div key={m.label} className="border border-slate-200 rounded-lg p-3">
                        <p className="text-[11px] text-slate-500">{m.label}</p>
                        <p className="text-xl font-display font-bold text-slate-900 mt-0.5 tabular-nums">
                          {m.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Evidence vs Missing Info */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="border border-slate-200 rounded-lg p-4 space-y-2.5">
                      <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                        Supporting Evidence (Fact vs. Inference)
                      </h3>
                      {(detail.evidence_summary || []).map((ev, i) => (
                        <div key={i} className="text-xs space-y-0.5">
                          <span className="font-semibold text-blue-800">{ev.type}: </span>
                          <span className="text-slate-700">{ev.statement}</span>
                        </div>
                      ))}
                    </div>

                    <div className="border border-amber-200 bg-amber-50/50 rounded-lg p-4 space-y-2">
                      <h3 className="text-xs font-semibold text-amber-900 uppercase tracking-wide flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Missing Information & Verification Required
                      </h3>
                      {(detail.missing_information || []).length === 0 ? (
                        <p className="text-xs text-slate-700">No major data gaps flagged.</p>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-amber-950 list-disc pl-4">
                          {(detail.missing_information || []).map((gap, i) => (
                            <li key={i}>{gap}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>

                {/* Transparent Priority & Confidence Breakdown */}
                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="text-base font-display font-semibold text-slate-900">
                        Transparent Priority & Confidence Explanation
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Triage score {detail.priority_score}/100 ({detail.priority_level}) · Heuristic alignment {detail.confidence_score}
                      </p>
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 flex items-start gap-2">
                    <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    <span>{detail.confidence_explanation}</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {(detail.priority_breakdown || []).map((factor) => {
                      const pct = Math.min(100, Math.round((factor.score / factor.max_score) * 100));
                      return (
                        <div key={factor.factor} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-slate-800">{factor.factor}</span>
                            <span className="font-mono tabular-nums text-slate-600">
                              {factor.score} / {factor.max_score}
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-700 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-slate-500">{factor.detail}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Resolution Recommendation Engine */}
                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                  <div>
                    <h3 className="text-base font-display font-semibold text-slate-900">
                      Resolution Recommendation Engine
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Actionable verification & remediation steps derived from Relate graph findings
                    </p>
                  </div>
                  <div className="space-y-3">
                    {(detail.recommendations || []).map((rec, idx) => (
                      <div
                        key={idx}
                        className="border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 text-xs">
                            <SemanticLabel value={rec.priority} />
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-600">{rec.suggested_department}</span>
                          </div>
                          <h4 className="text-sm font-semibold text-slate-900">{rec.action}</h4>
                          <p className="text-xs text-slate-700">{rec.reason}</p>
                          <p className="text-xs text-slate-500">
                            <span className="font-medium text-slate-700">Evidence:</span>{' '}
                            {rec.supporting_evidence}
                          </p>
                          <p className="text-xs text-teal-800">
                            <span className="font-medium">Verification Required:</span>{' '}
                            {rec.verification_required}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={creatingWoIndex === idx}
                          onClick={() => handleCreateWorkOrderFromRec(idx)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          <ClipboardPlus className="w-3.5 h-3.5" />
                          {creatingWoIndex === idx ? 'Creating...' : 'Create Work Order'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Repair Records & Related Complaints */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                    <h3 className="text-sm font-display font-semibold text-slate-900">
                      Previous Repair History ({detail.repair_records.length})
                    </h3>
                    {detail.repair_records.length === 0 ? (
                      <p className="text-xs text-slate-500">No prior repair records linked.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {detail.repair_records.map((r) => (
                          <div key={r.id} className="py-2.5 text-xs space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-slate-500">{r.id} · {r.repair_date}</span>
                              <SemanticLabel value={r.outcome} />
                            </div>
                            <p className="font-medium text-slate-900">{r.summary}</p>
                            <p className="text-slate-600">{r.notes}</p>
                            {r.contractor && (
                              <p className="text-slate-500">Contractor: {r.contractor.name}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                    <h3 className="text-sm font-display font-semibold text-slate-900">
                      Connected Complaints ({detail.complaints.length})
                    </h3>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {detail.complaints.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => navigate(`/complaints?selected=${encodeURIComponent(c.id)}`)}
                          className="w-full text-left py-2.5 hover:bg-slate-50 transition-colors"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono text-slate-500">{c.id}</span>
                            <SemanticLabel value={c.severity} />
                          </div>
                          <p className="text-xs font-medium text-slate-900 mt-0.5">{c.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {c.neighbourhood || 'Unspecified'} · {c.category} · {c.status}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
