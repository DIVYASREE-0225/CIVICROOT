import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Wrench, X } from 'lucide-react';
import { api } from '../services/api';
import type {
  Contractor,
  Department,
  InvestigationSummary,
  PublicAsset,
  WorkOrder,
} from '../types/civicroot';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  SemanticLabel,
  ToastBanner,
} from '../components/ui/StateViews';

const WO_STATUSES = ['All', 'Open', 'Assigned', 'In Progress', 'Completed', 'Deferred'];
const WO_PRIORITIES = ['Critical', 'High', 'Medium', 'Low'] as const;

export function WorkOrdersPage() {
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [contractors, setContractors] = useState<Contractor[]>([]);
  const [assets, setAssets] = useState<PublicAsset[]>([]);
  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<(typeof WO_PRIORITIES)[number]>('High');
  const [departmentId, setDepartmentId] = useState('DEPT-WATER');
  const [contractorId, setContractorId] = useState('');
  const [investigationId, setInvestigationId] = useState('');
  const [assetId, setAssetId] = useState('');
  const [complaintIdsText, setComplaintIdsText] = useState('');
  const [dueDate, setDueDate] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [repairNotes, setRepairNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Update Modal
  const [editingWo, setEditingWo] = useState<WorkOrder | null>(null);
  const [editStatus, setEditStatus] = useState('In Progress');
  const [editContractorId, setEditContractorId] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editCompletion, setEditCompletion] = useState('');
  const [editOutcome, setEditOutcome] = useState('Resolved');
  const [savingEdit, setSavingEdit] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [woRes, refRes, invRes] = await Promise.all([
        api.getWorkOrders(statusFilter),
        api.getReferenceOptions(),
        api.getInvestigations(),
      ]);
      setWorkOrders(woRes.items);
      setDepartments(refRes.departments);
      setContractors(refRes.contractors);
      setAssets(refRes.assets);
      setInvestigations(invRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load work orders');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3 || description.trim().length < 5) {
      setFormError('Please provide a valid title and description.');
      return;
    }
    setFormError('');
    setSubmitting(true);
    try {
      const cids = complaintIdsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const created = await api.createWorkOrder({
        title: title.trim(),
        description: description.trim(),
        priority,
        department_id: departmentId,
        contractor_id: contractorId || null,
        investigation_id: investigationId || null,
        asset_id: assetId || null,
        complaint_ids: cids,
        due_date: dueDate,
        repair_notes: repairNotes,
      });
      setToast({
        type: 'success',
        message: `Work order ${created.id} created and persisted in Relate.`,
      });
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setRepairNotes('');
      setComplaintIdsText('');
      await loadData();
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to create work order',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openEditor = (wo: WorkOrder) => {
    setEditingWo(wo);
    setEditStatus(wo.status);
    setEditContractorId(wo.contractor_id || wo.contractor?.id || '');
    setEditNotes(wo.repair_notes || '');
    setEditCompletion(wo.completion_summary || '');
    setEditOutcome('Resolved');
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWo) return;
    setSavingEdit(true);
    try {
      await api.updateWorkOrder(editingWo.id, {
        status: editStatus,
        contractor_id: editContractorId || null,
        repair_notes: editNotes,
        completion_summary: editCompletion,
        repair_outcome: editStatus === 'Completed' ? editOutcome : undefined,
      });
      setToast({
        type: 'success',
        message:
          editStatus === 'Completed'
            ? `Work order ${editingWo.id} completed and RepairRecord preserved in Relate history.`
            : `Work order ${editingWo.id} updated.`,
      });
      setEditingWo(null);
      await loadData();
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Update failed',
      });
    } finally {
      setSavingEdit(false);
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

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {WO_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Work Order
        </button>
      </div>

      {/* Table */}
      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : workOrders.length === 0 ? (
        <EmptyState
          title="No work orders match this filter"
          description="Create a new work order or clear the active status filter."
          actionLabel="Show All Work Orders"
          onAction={() => setStatusFilter('All')}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <th className="py-3 px-4 font-medium">Work Order</th>
                  <th className="py-3 px-4 font-medium">Department & Contractor</th>
                  <th className="py-3 px-4 font-medium">Priority</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Due Date</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workOrders.map((wo) => (
                  <tr key={wo.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 max-w-sm">
                      <span className="font-mono text-xs text-slate-500">{wo.id}</span>
                      <p className="font-medium text-slate-900 mt-0.5">{wo.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {wo.investigation_id ? `Investigation: ${wo.investigation_id}` : ''}
                        {wo.complaint_ids && wo.complaint_ids.length > 0
                          ? ` · ${wo.complaint_ids.length} linked complaint(s)`
                          : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      <p className="font-medium text-slate-900">
                        {wo.department?.name || wo.department_id || 'Unassigned'}
                      </p>
                      <p className="text-slate-500 mt-0.5">
                        {wo.contractor?.name || 'No contractor assigned'}
                      </p>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <SemanticLabel value={wo.priority} />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <SemanticLabel value={wo.status} />
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {wo.due_date}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditor(wo)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        Update
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Work Order Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-display font-semibold text-slate-900">
                Create Maintenance Work Order
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              {formError && <p className="text-xs text-red-600">{formError}</p>}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Title *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Pressure test & valve replacement on feeder main"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Scope & Engineering Instructions *
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Contractor (Optional)
                  </label>
                  <select
                    value={contractorId}
                    onChange={(e) => setContractorId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Unassigned</option>
                    {contractors.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as (typeof WO_PRIORITIES)[number])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {WO_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Link Investigation (Optional)
                  </label>
                  <select
                    value={investigationId}
                    onChange={(e) => setInvestigationId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">None</option>
                    {investigations.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.id} — {inv.title.slice(0, 35)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Target Asset (Optional)
                  </label>
                  <select
                    value={assetId}
                    onChange={(e) => setAssetId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">None</option>
                    {assets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Linked Complaint IDs (comma-separated, optional)
                </label>
                <input
                  type="text"
                  value={complaintIdsText}
                  onChange={(e) => setComplaintIdsText(e.target.value)}
                  placeholder="e.g., CMP-2026-001, CMP-2026-004"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
                >
                  {submitting ? 'Creating...' : 'Create Work Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Work Order Modal */}
      {editingWo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <p className="text-xs font-mono text-slate-500">{editingWo.id}</p>
                <h2 className="text-base font-display font-semibold text-slate-900">
                  {editingWo.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingWo(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdate} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {WO_STATUSES.filter((s) => s !== 'All').map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Contractor</label>
                  <select
                    value={editContractorId}
                    onChange={(e) => setEditContractorId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Unassigned</option>
                    {contractors.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Field Repair Notes
                </label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              {editStatus === 'Completed' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Repair Outcome (Saved to Asset History)
                    </label>
                    <select
                      value={editOutcome}
                      onChange={(e) => setEditOutcome(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Resolved">Resolved (Verified)</option>
                      <option value="Partial">Partial</option>
                      <option value="Temporary Patch">Temporary Patch</option>
                      <option value="Failed">Failed</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Completion Summary
                    </label>
                    <textarea
                      rows={2}
                      value={editCompletion}
                      onChange={(e) => setEditCompletion(e.target.value)}
                      placeholder="Document findings (include 'verified' if physical fault confirmed)..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </>
              )}
              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingWo(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
