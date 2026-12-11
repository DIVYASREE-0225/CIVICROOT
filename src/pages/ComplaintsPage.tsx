import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import type {
  Complaint,
  ComplaintCategory,
  ComplaintExtractResponse,
  ComplaintSeverity,
  ComplaintStatus,
  PublicAsset,
} from '../types/civicroot';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  SemanticLabel,
  ToastBanner,
} from '../components/ui/StateViews';

const CATEGORIES: ComplaintCategory[] = [
  'Water leakage',
  'Road damage',
  'Drainage overflow',
  'Waste collection',
  'Streetlight failure',
  'Water contamination',
  'Public infrastructure',
  'Other',
];

const SEVERITIES: ComplaintSeverity[] = ['Critical', 'High', 'Medium', 'Low'];
const STATUSES: ComplaintStatus[] = [
  'Submitted',
  'Under Investigation',
  'Assigned',
  'In Progress',
  'Resolved',
  'Reopened',
];

export function ComplaintsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [category, setCategory] = useState('All');
  const [status, setStatus] = useState('All');
  const [severity, setSeverity] = useState('All');
  const [neighbourhood, setNeighbourhood] = useState('All');

  const [neighbourhoodOptions, setNeighbourhoodOptions] = useState<
    Array<{ id: string; name: string; center_lat: number; center_lng: number }>
  >([]);
  const [assetOptions, setAssetOptions] = useState<PublicAsset[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Detail Drawer
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('selected'));
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof api.getComplaintDetail>> | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Create Modal + AI Extraction
  const [createOpen, setCreateOpen] = useState(searchParams.get('new') === '1');
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formCat, setFormCat] = useState<ComplaintCategory>('Water leakage');
  const [formSev, setFormSev] = useState<ComplaintSeverity>('Medium');
  const [formNb, setFormNb] = useState('Madhapur');
  const [formAddr, setFormAddr] = useState('');
  const [formLat, setFormLat] = useState('17.4418');
  const [formLng, setFormLng] = useState('78.3955');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [formAssetId, setFormAssetId] = useState('');
  const [formInfra, setFormInfra] = useState('');
  const [formKeywords, setFormKeywords] = useState<string[]>([]);
  const [formImageLabel, setFormImageLabel] = useState<string>('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [extracting, setExtracting] = useState(false);
  const [extraction, setExtraction] = useState<ComplaintExtractResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadReference = useCallback(async () => {
    try {
      const ref = await api.getReferenceOptions();
      setNeighbourhoodOptions(ref.neighbourhoods || []);
      setAssetOptions(ref.assets || []);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load neighbourhood and asset options',
      });
    }
  }, []);

  const loadComplaints = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getComplaints({
        search,
        category,
        status,
        severity,
        neighbourhood,
        page,
        page_size: 12,
      });
      setComplaints(res.items);
      setTotal(res.total);
      setTotalPages(res.total_pages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load complaints');
    } finally {
      setLoading(false);
    }
  }, [search, category, status, severity, neighbourhood, page]);

  useEffect(() => {
    loadReference();
  }, [loadReference]);

  useEffect(() => {
    loadComplaints();
  }, [loadComplaints]);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null && q !== search) {
      setSearch(q);
      setPage(1);
    }
    const sel = searchParams.get('selected');
    if (sel) setSelectedId(sel);
    if (searchParams.get('new') === '1') setCreateOpen(true);
  }, [searchParams]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await api.getComplaintDetail(id);
      setDetail(res);
    } catch (err) {
      setDetail(null);
      setDetailError(err instanceof Error ? err.message : 'Failed to load complaint details');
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

  const handleAnalyzeDescription = async () => {
    if (formDesc.trim().length < 5) {
      setFormErrors((prev) => ({
        ...prev,
        description: 'Enter at least 5 characters in description before analyzing.',
      }));
      return;
    }
    setExtracting(true);
    setFormErrors({});
    try {
      const ext = await api.extractComplaint({
        title: formTitle,
        description: formDesc,
        neighbourhood: formNb || undefined,
        address: formAddr || undefined,
      });
      setExtraction(ext);
      setFormCat(ext.suggested_category);
      setFormSev(ext.suggested_severity);
      setFormInfra(ext.infrastructure_type);
      setFormKeywords(ext.keywords);
      if (ext.detected_neighbourhood) {
        setFormNb(ext.detected_neighbourhood);
        const nbMatch = neighbourhoodOptions.find(
          (n) => n.name.toLowerCase() === ext.detected_neighbourhood?.toLowerCase()
        );
        if (nbMatch) {
          setFormLat(String(nbMatch.center_lat));
          setFormLng(String(nbMatch.center_lng));
        }
      }
      if (ext.detected_location && !formAddr) {
        setFormAddr(ext.detected_location);
      }
      if (ext.candidate_asset_ids.length > 0 && !formAssetId) {
        setFormAssetId(ext.candidate_asset_ids[0]);
      }
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Extraction failed',
      });
    } finally {
      setExtracting(false);
    }
  };

  const handleNeighbourhoodSelect = (nbName: string) => {
    setFormNb(nbName);
    const match = neighbourhoodOptions.find((n) => n.name === nbName);
    if (match) {
      setFormLat(String(match.center_lat));
      setFormLng(String(match.center_lng));
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (formTitle.trim().length < 3) errs.title = 'Title must be at least 3 characters.';
    if (formDesc.trim().length < 10) errs.description = 'Description must be at least 10 characters.';
    if (formLat && (Number.isNaN(Number(formLat)) || Number(formLat) < -90 || Number(formLat) > 90)) {
      errs.latitude = 'Latitude must be between -90 and 90.';
    }
    if (formLng && (Number.isNaN(Number(formLng)) || Number(formLng) < -180 || Number(formLng) > 180)) {
      errs.longitude = 'Longitude must be between -180 and 180.';
    }
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const created = await api.createComplaint({
        title: formTitle.trim(),
        description: formDesc.trim(),
        category: formCat,
        severity: formSev,
        neighbourhood: formNb.trim() || null,
        address: formAddr.trim() || null,
        latitude: formLat ? Number(formLat) : null,
        longitude: formLng ? Number(formLng) : null,
        reported_at: formDate ? new Date(formDate).toISOString() : undefined,
        image_url: formImageLabel || null,
        extracted_infrastructure: formInfra || null,
        keywords: formKeywords.length > 0 ? formKeywords : undefined,
        related_asset_id: formAssetId || null,
      });

      setToast({
        type: 'success',
        message: `Complaint ${created.complaint.id} saved to Relate graph database.`,
      });
      setCreateOpen(false);
      setFormTitle('');
      setFormDesc('');
      setFormAddr('');
      setFormAssetId('');
      setFormInfra('');
      setFormKeywords([]);
      setFormImageLabel('');
      setFormErrors({});
      setExtraction(null);
      setSearchParams({});
      await loadComplaints();
      setSelectedId(created.complaint.id);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to submit complaint',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (complaintId: string, newStatus: string) => {
    setUpdatingStatus(true);
    try {
      await api.updateComplaint(complaintId, { status: newStatus });
      const updatedDetail = await api.getComplaintDetail(complaintId);
      setDetail(updatedDetail);
      await loadComplaints();
      setToast({
        type: 'success',
        message: `Complaint ${complaintId} status updated to ${newStatus}.`,
      });
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Status update failed',
      });
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="space-y-5">
      {toast && (
        <ToastBanner
          type={toast.type}
          message={toast.message}
          onDismiss={() => setToast(null)}
        />
      )}

      {/* Filter & Action Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by ID, title, street, or description..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New Complaint
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by category"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
          >
            <option value="All">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by status"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
          >
            <option value="All">All Statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by severity"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
          >
            <option value="All">All Severities</option>
            {SEVERITIES.map((sv) => (
              <option key={sv} value={sv}>
                {sv}
              </option>
            ))}
          </select>

          <select
            value={neighbourhood}
            onChange={(e) => {
              setNeighbourhood(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by neighbourhood"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
          >
            <option value="All">All Neighbourhoods</option>
            {neighbourhoodOptions.map((n) => (
              <option key={n.id} value={n.name}>
                {n.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Complaints Table */}
      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadComplaints} />
      ) : complaints.length === 0 ? (
        <EmptyState
          title="No matching complaints found"
          description="Try clearing active filters or submit a new citizen complaint to store in Relate."
          actionLabel="Clear Filters"
          onAction={() => {
            setSearch('');
            setCategory('All');
            setStatus('All');
            setSeverity('All');
            setNeighbourhood('All');
          }}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <th className="py-3 px-4 font-medium">Complaint ID</th>
                  <th className="py-3 px-4 font-medium">Issue</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium">Neighbourhood</th>
                  <th className="py-3 px-4 font-medium">Severity</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Reported</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {complaints.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedId(c.id)}
                    className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                      selectedId === c.id ? 'bg-blue-50/50' : ''
                    }`}
                  >
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {c.id}
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <p className="font-medium text-slate-900 truncate">{c.title}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {c.asset_name ? `Asset: ${c.asset_name}` : c.address || 'Location pending'}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{c.category}</td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {c.neighbourhood || 'Unspecified'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <SemanticLabel value={c.severity} />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <SemanticLabel value={c.status} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-500 whitespace-nowrap">
                      {c.reported_at?.slice(0, 10)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span className="tabular-nums">
              Showing page {page} of {totalPages} ({total} total complaints)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Slide-Over Drawer */}
      {selectedId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35">
          <div className="bg-white w-full max-w-xl h-full overflow-y-auto border-l border-slate-200 p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <p className="text-xs font-mono text-slate-500">{selectedId}</p>
                <h2 className="text-lg font-display font-semibold text-slate-900 mt-1">
                  {detail?.complaint.title || 'Loading complaint...'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setSearchParams({});
                }}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
                aria-label="Close detail panel"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading ? (
              <LoadingSkeleton rows={4} />
            ) : detailError || !detail ? (
              <ErrorState
                title="Unable to load complaint details"
                message={detailError || 'Complaint record could not be loaded.'}
                onRetry={selectedId ? () => loadDetail(selectedId) : undefined}
              />
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                  <SemanticLabel value={detail.complaint.severity} />
                  <span aria-hidden="true">·</span>
                  <span>{detail.complaint.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{detail.complaint.neighbourhood || 'Unspecified neighbourhood'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{detail.complaint.reported_at?.slice(0, 16).replace('T', ' ')}</span>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                    Description
                  </h3>
                  <p className="text-sm text-slate-800 mt-1.5 leading-relaxed">
                    {detail.complaint.description}
                  </p>
                </div>

                {detail.limitations.length > 0 && (
                  <div className="border border-amber-200 bg-amber-50/70 rounded-lg p-3 text-xs text-amber-900 space-y-1">
                    <p className="font-semibold">Data Completeness Notice</p>
                    {detail.limitations.map((lim, i) => (
                      <p key={i}>{lim}</p>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-100 pt-4">
                  <div>
                    <label
                      htmlFor="detail-status-select"
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      Update Status
                    </label>
                    <select
                      id="detail-status-select"
                      disabled={updatingStatus}
                      value={detail.complaint.status}
                      onChange={(e) => handleStatusChange(detail.complaint.id, e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => {
                        navigate(`/investigations?runComplaint=${encodeURIComponent(detail.complaint.id)}`);
                      }}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Run Root-Cause Discovery
                    </button>
                  </div>
                </div>

                {/* Connected Asset */}
                <div className="border-t border-slate-100 pt-4">
                  <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                    Connected Infrastructure Asset (Relate)
                  </h3>
                  {detail.asset ? (
                    <div className="mt-2 border border-slate-200 rounded-lg p-3.5 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900">{detail.asset.name}</span>
                        <span className="font-mono text-xs text-slate-500">{detail.asset.id}</span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        {detail.asset.infrastructure_type} · Condition: {detail.asset.condition} ·{' '}
                        {detail.department?.name || 'Department unlinked'}
                      </p>
                      {detail.asset_repair_history.length > 0 && (
                        <p className="text-xs text-amber-800 mt-2">
                          {detail.asset_repair_history.length} prior repair record(s) linked to this asset.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 mt-1.5">
                      No public asset directly linked in Relate yet.
                    </p>
                  )}
                </div>

                {/* Nearby Complaints */}
                <div className="border-t border-slate-100 pt-4">
                  <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                    Nearby Complaints (Relate Spatial Distance)
                  </h3>
                  {detail.nearby_complaints.length === 0 ? (
                    <p className="text-xs text-slate-500 mt-1.5">
                      No nearby complaints found within spatial threshold.
                    </p>
                  ) : (
                    <div className="mt-2 divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {detail.nearby_complaints.map((nb) => (
                        <button
                          key={nb.id}
                          type="button"
                          onClick={() => setSelectedId(nb.id)}
                          className="w-full text-left px-3 py-2.5 hover:bg-slate-50 transition-colors"
                        >
                          <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                            <span>{nb.id}</span>
                            <span>{nb.distance_m}m away</span>
                          </div>
                          <p className="text-sm font-medium text-slate-900 mt-0.5">{nb.title}</p>
                          <p className="text-xs text-slate-500">
                            {nb.category} · {nb.status}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* New Complaint + AI Extraction Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-display font-semibold text-slate-900">
                  Submit Municipal Complaint
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  AI Complaint Intelligence extracts infrastructure signals before persisting to Relate
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCreateOpen(false);
                  setSearchParams({});
                }}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
                aria-label="Close submission modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitComplaint} className="mt-5 space-y-5">
              <div>
                <label htmlFor="cmp-title" className="block text-sm font-medium text-slate-800 mb-1">
                  Complaint Title *
                </label>
                <input
                  id="cmp-title"
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g., Continuous water leakage near main road in Green Park"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {formErrors.title && (
                  <p className="text-xs text-red-600 mt-1">{formErrors.title}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="cmp-desc" className="block text-sm font-medium text-slate-800">
                    Issue Description *
                  </label>
                  <button
                    type="button"
                    onClick={handleAnalyzeDescription}
                    disabled={extracting}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {extracting ? 'Extracting...' : 'Extract Intelligence'}
                  </button>
                </div>
                <textarea
                  id="cmp-desc"
                  rows={3}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="Describe what is happening, duration, nearby landmarks, or recurring symptoms..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {formErrors.description && (
                  <p className="text-xs text-red-600 mt-1">{formErrors.description}</p>
                )}
              </div>

              {/* AI Extraction Preview Box */}
              {extraction && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                      <Cpu className="w-4 h-4 text-teal-700" />
                      Extracted Intelligence (Editable Below)
                    </span>
                    <span className="text-slate-500">{extraction.extraction_method}</span>
                  </div>
                  <p className="text-slate-700">
                    <span className="font-medium">Main Issue:</span> {extraction.main_issue}
                  </p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
                    <span>
                      <span className="font-medium">Infrastructure:</span>{' '}
                      {extraction.infrastructure_type}
                    </span>
                    <span>
                      <span className="font-medium">Keywords:</span>{' '}
                      {extraction.keywords.join(', ') || 'None'}
                    </span>
                  </div>
                  {extraction.severity_indicators.length > 0 && (
                    <p className="text-slate-700">
                      <span className="font-medium">Severity Cues:</span>{' '}
                      {extraction.severity_indicators.join(' · ')}
                    </p>
                  )}
                  {extraction.possible_related_complaints.length > 0 && (
                    <div className="pt-1 border-t border-slate-200">
                      <p className="font-medium text-slate-800">
                        Possible Related Complaints in Relate ({extraction.possible_related_complaints.length}):
                      </p>
                      <ul className="mt-1 space-y-0.5 text-slate-600">
                        {extraction.possible_related_complaints.slice(0, 3).map((rc) => (
                          <li key={rc.id}>
                            <span className="font-mono">{rc.id}</span> — {rc.title} ({rc.match_reason})
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {extraction.limitations.length > 0 && (
                    <p className="text-amber-800 pt-1">{extraction.limitations.join(' ')}</p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cmp-cat" className="block text-sm font-medium text-slate-800 mb-1">
                    Category
                  </label>
                  <select
                    id="cmp-cat"
                    value={formCat}
                    onChange={(e) => setFormCat(e.target.value as ComplaintCategory)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="cmp-sev" className="block text-sm font-medium text-slate-800 mb-1">
                    Severity
                  </label>
                  <select
                    id="cmp-sev"
                    value={formSev}
                    onChange={(e) => setFormSev(e.target.value as ComplaintSeverity)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {SEVERITIES.map((sv) => (
                      <option key={sv} value={sv}>
                        {sv}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="cmp-nb" className="block text-sm font-medium text-slate-800 mb-1">
                    Neighbourhood
                  </label>
                  <input
                    id="cmp-nb"
                    list="nb-suggestions"
                    value={formNb}
                    onChange={(e) => handleNeighbourhoodSelect(e.target.value)}
                    placeholder="Select or type neighbourhood"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <datalist id="nb-suggestions">
                    {neighbourhoodOptions.map((n) => (
                      <option key={n.id} value={n.name} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label htmlFor="cmp-addr" className="block text-sm font-medium text-slate-800 mb-1">
                    Street / Address Landmark
                  </label>
                  <input
                    id="cmp-addr"
                    type="text"
                    value={formAddr}
                    onChange={(e) => setFormAddr(e.target.value)}
                    placeholder="e.g., Madhapur Main Rd near Metro Pillar"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label htmlFor="cmp-lat" className="block text-sm font-medium text-slate-800 mb-1">
                    Latitude
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="cmp-lat"
                      type="text"
                      value={formLat}
                      onChange={(e) => setFormLat(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  {formErrors.latitude && (
                    <p className="text-xs text-red-600 mt-1">{formErrors.latitude}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="cmp-lng" className="block text-sm font-medium text-slate-800 mb-1">
                    Longitude
                  </label>
                  <input
                    id="cmp-lng"
                    type="text"
                    value={formLng}
                    onChange={(e) => setFormLng(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                  {formErrors.longitude && (
                    <p className="text-xs text-red-600 mt-1">{formErrors.longitude}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="cmp-dt" className="block text-sm font-medium text-slate-800 mb-1">
                    Date & Time
                  </label>
                  <input
                    id="cmp-dt"
                    type="datetime-local"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label htmlFor="cmp-asset" className="block text-sm font-medium text-slate-800 mb-1">
                    Suspected Asset (Optional)
                  </label>
                  <select
                    id="cmp-asset"
                    value={formAssetId}
                    onChange={(e) => setFormAssetId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Auto-match by proximity / none</option>
                    {assetOptions.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.neighbourhood})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="cmp-img" className="block text-sm font-medium text-slate-800 mb-1">
                  Optional Image Evidence
                </label>
                <input
                  id="cmp-img"
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    setFormImageLabel(file ? `attached:${file.name}` : '');
                  }}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setCreateOpen(false);
                    setSearchParams({});
                  }}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
                >
                  {submitting ? 'Saving to Relate...' : 'Submit Complaint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
