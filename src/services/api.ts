import type {
  Complaint,
  ComplaintExtractResponse,
  Contractor,
  DashboardData,
  Department,
  GraphPayload,
  HealthInfo,
  InvestigationDetail,
  InvestigationSummary,
  MapData,
  PublicAsset,
  WorkOrder,
} from '../types/civicroot';

export type ApiErrorCategory = 'auth' | 'validation' | 'not_found' | 'network' | 'server';

export class ApiError extends Error {
  status: number;
  detail: string;
  category: ApiErrorCategory;

  constructor(status: number, detail: string, category: ApiErrorCategory) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
    this.category = category;
  }
}

export function getErrorMessage(err: unknown, fallback = 'An unexpected error occurred.'): string {
  if (err instanceof ApiError) {
    return err.detail;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

function classifyStatus(status: number): ApiErrorCategory {
  if (status === 401 || status === 403) return 'auth';
  if (status === 400 || status === 422) return 'validation';
  if (status === 404) return 'not_found';
  return 'server';
}

function formatErrorPayload(status: number, body: unknown): string {
  const category = classifyStatus(status);
  let extracted = '';

  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    if (Array.isArray(record.detail)) {
      extracted = record.detail
        .map((item) => {
          if (item && typeof item === 'object') {
            const errItem = item as { loc?: unknown[]; msg?: string };
            const field = Array.isArray(errItem.loc)
              ? errItem.loc.filter((part) => part !== 'body').join('.')
              : '';
            return field && errItem.msg ? `${field}: ${errItem.msg}` : errItem.msg || '';
          }
          return typeof item === 'string' ? item : '';
        })
        .filter(Boolean)
        .join('; ');
    } else if (typeof record.detail === 'string') {
      extracted = record.detail;
    } else if (typeof record.error === 'string') {
      extracted = record.error;
    } else if (typeof record.message === 'string') {
      extracted = record.message;
    }
  }

  if (category === 'auth') {
    return extracted
      ? `Authorization rejected (${status}): ${extracted}`
      : `Authorization rejected (${status}).`;
  }
  if (category === 'validation') {
    return extracted
      ? `Validation error: ${extracted}`
      : `Invalid request parameters (${status}).`;
  }
  if (category === 'not_found') {
    return extracted || `Requested record was not found (${status}).`;
  }
  if (status === 503) {
    return extracted || 'CIVICROOT backend service is starting or temporarily unavailable (503). Please retry.';
  }
  if (extracted && !extracted.includes('Traceback')) {
    return `Server error (${status}): ${extracted}`;
  }
  return `Server error (${status}): Unable to complete request. Please try again.`;
}

async function rawFetch(url: string, options?: RequestInit, expectJson = false): Promise<Response> {
  const method = (options?.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          'Content-Type': 'application/json',
          ...(options?.headers || {}),
        },
        ...options,
      });
    } catch {
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      throw new ApiError(
        0,
        'Network error: unable to reach the CIVICROOT server. Check your connection and retry.',
        'network'
      );
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();

    if (!res.ok) {
      let body: unknown = null;
      const rawText = await res.text().catch(() => '');
      const trimmed = rawText.trimStart();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          body = JSON.parse(rawText);
        } catch {
          body = null;
        }
      } else if (trimmed.startsWith('<') || contentType.includes('text/html')) {
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }
        throw new ApiError(
          res.status,
          'The CIVICROOT backend service is starting up. Please wait a moment and retry.',
          'server'
        );
      }

      if (attempt < maxAttempts && (res.status === 502 || res.status === 503 || res.status === 504)) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      throw new ApiError(res.status, formatErrorPayload(res.status, body), classifyStatus(res.status));
    }

    if (expectJson && contentType.includes('text/html')) {
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      throw new ApiError(
        503,
        'The CIVICROOT server returned a startup page while initializing. Please wait a moment and retry.',
        'server'
      );
    }

    return res;
  }

  throw new ApiError(503, 'Unable to complete request. Please retry.', 'server');
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await rawFetch(url, options, true);
  const text = await res.text();
  if (text.trimStart().startsWith('<')) {
    throw new ApiError(
      503,
      'The CIVICROOT server is still initializing and returned HTML instead of JSON. Please retry.',
      'server'
    );
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(
      500,
      'Server returned a malformed JSON response. Please retry.',
      'server'
    );
  }
}

export const api = {
  getHealth: () => request<HealthInfo>('/api/v1/health'),
  getAiStatus: () =>
    request<{ optional_llm_configured: boolean; engine: string }>('/api/v1/ai/status'),
  enhanceComplaintWithAi: (title: string, description: string) =>
    request<{
      enhanced: boolean;
      data?: {
        summary?: string;
        infrastructure_type?: string;
        keywords?: string[];
        severity_rationale?: string;
      };
      reason?: string;
    }>('/api/v1/ai/enhance-complaint', {
      method: 'POST',
      body: JSON.stringify({ title, description }),
    }),

  getDashboard: () => request<DashboardData>('/api/v1/dashboard'),

  getComplaints: (params: {
    search?: string;
    category?: string;
    status?: string;
    severity?: string;
    neighbourhood?: string;
    page?: number;
    page_size?: number;
  }) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== 'All') {
        qs.set(k, String(v));
      }
    });
    return request<{
      items: Complaint[];
      total: number;
      page: number;
      page_size: number;
      total_pages: number;
    }>(`/api/v1/complaints?${qs.toString()}`);
  },

  extractComplaint: (payload: {
    title?: string;
    description: string;
    neighbourhood?: string;
    address?: string;
  }) =>
    request<ComplaintExtractResponse>('/api/v1/complaints/extract', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createComplaint: (payload: Record<string, unknown>) =>
    request<{ complaint: Complaint }>('/api/v1/complaints', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getComplaintDetail: (id: string) =>
    request<{
      complaint: Complaint;
      location?: Record<string, unknown> | null;
      neighbourhood?: Record<string, unknown> | null;
      asset?: PublicAsset | null;
      department?: Department | null;
      infrastructure?: Record<string, unknown> | null;
      nearby_complaints: Complaint[];
      investigations: InvestigationSummary[];
      work_orders: WorkOrder[];
      asset_repair_history: Array<Record<string, unknown>>;
      limitations: string[];
    }>(`/api/v1/complaints/${encodeURIComponent(id)}`),

  updateComplaint: (
    id: string,
    payload: { status?: string; severity?: string; notes?: string; related_asset_id?: string }
  ) =>
    request<{ complaint: Complaint }>(`/api/v1/complaints/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getInvestigations: () =>
    request<{ items: InvestigationSummary[] }>('/api/v1/investigations'),

  getInvestigationDetail: (id: string) =>
    request<InvestigationDetail>(`/api/v1/investigations/${encodeURIComponent(id)}`),

  runInvestigation: (payload: {
    complaint_id?: string;
    neighbourhood?: string;
    complaint_ids?: string[];
    radius_meters?: number;
    title?: string;
  }) =>
    request<InvestigationDetail>('/api/v1/investigations/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getGraph: (params: { investigation_id?: string; rel_types?: string[]; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params.investigation_id) qs.set('investigation_id', params.investigation_id);
    if (params.rel_types && params.rel_types.length > 0) {
      qs.set('rel_types', params.rel_types.join(','));
    }
    if (params.limit) qs.set('limit', String(params.limit));
    return request<GraphPayload>(`/api/v1/graph?${qs.toString()}`);
  },

  expandGraphNode: (nodeId: string) =>
    request<GraphPayload>(`/api/v1/graph/expand/${encodeURIComponent(nodeId)}`),

  getShortestPath: (source: string, target: string) =>
    request<GraphPayload & { length: number }>(
      `/api/v1/graph/path?source=${encodeURIComponent(source)}&target=${encodeURIComponent(target)}`
    ),

  getMapData: (category?: string) => {
    const qs = category && category !== 'All' ? `?category=${encodeURIComponent(category)}` : '';
    return request<MapData>(`/api/v1/map${qs}`);
  },

  getWorkOrders: (status?: string) => {
    const qs = status && status !== 'All' ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ items: WorkOrder[] }>(`/api/v1/work-orders${qs}`);
  },

  createWorkOrder: (payload: Record<string, unknown>) =>
    request<WorkOrder>('/api/v1/work-orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWorkOrder: (id: string, payload: Record<string, unknown>) =>
    request<WorkOrder>(`/api/v1/work-orders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getAnalytics: () =>
    request<{
      summary: DashboardData['kpis'];
      category_report: DashboardData['by_category'];
      neighbourhood_report: DashboardData['by_neighbourhood'];
      department_performance: DashboardData['department_workload'];
      repair_outcomes: Array<{ outcome: string; count: number }>;
      recurring_asset_analysis: Array<{
        asset_id: string;
        asset_name: string;
        infra_type: string;
        complaint_count: number;
        repair_count: number;
      }>;
      investigation_report: Array<{
        id: string;
        title: string;
        priority_score: number;
        priority_level: string;
        confidence_score: number;
        status: string;
        related_complaints: number;
        affected_neighbourhoods: number;
      }>;
    }>('/api/v1/analytics'),

  getReferenceOptions: () =>
    request<{
      neighbourhoods: Array<{ id: string; name: string; zone: string; center_lat: number; center_lng: number }>;
      departments: Department[];
      contractors: Contractor[];
      assets: PublicAsset[];
    }>('/api/v1/reference'),

  downloadAnalyticsCsv: async () => {
    const res = await rawFetch('/api/v1/analytics/export', {
      headers: { Accept: 'text/csv' },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'civicroot-complaints-report.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  resetDemoData: () =>
    request<{ seeded: boolean; complaints: number }>('/api/v1/admin/reset-demo', {
      method: 'POST',
    }),
};
