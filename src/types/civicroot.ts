export type ComplaintCategory =
  | 'Water leakage'
  | 'Road damage'
  | 'Drainage overflow'
  | 'Waste collection'
  | 'Streetlight failure'
  | 'Water contamination'
  | 'Public infrastructure'
  | 'Other';

export type ComplaintSeverity = 'Critical' | 'High' | 'Medium' | 'Low';

export type ComplaintStatus =
  | 'Submitted'
  | 'Under Investigation'
  | 'Assigned'
  | 'In Progress'
  | 'Resolved'
  | 'Reopened';

export interface Complaint {
  id: string;
  title: string;
  description: string;
  category: ComplaintCategory;
  severity: ComplaintSeverity;
  status: ComplaintStatus;
  neighbourhood?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  reported_at: string;
  resolved_at?: string | null;
  image_url?: string | null;
  extracted_infrastructure?: string | null;
  keywords?: string[];
  is_recurring?: boolean;
  is_synthetic?: boolean;
  asset_id?: string | null;
  asset_name?: string | null;
  investigation_ids?: string[];
  distance_m?: number;
  resolution_notes?: string;
}

export interface ComplaintExtractResponse {
  main_issue: string;
  suggested_category: ComplaintCategory;
  infrastructure_type: string;
  detected_location?: string | null;
  detected_neighbourhood?: string | null;
  severity_indicators: string[];
  suggested_severity: ComplaintSeverity;
  mentioned_assets: string[];
  keywords: string[];
  candidate_asset_ids: string[];
  possible_related_complaints: Array<{
    id: string;
    title: string;
    category: string;
    neighbourhood?: string;
    status: string;
    match_reason: string;
  }>;
  extraction_method: string;
  limitations: string[];
}

export interface PublicAsset {
  id: string;
  name: string;
  asset_type: string;
  infrastructure_type: string;
  status: string;
  condition: string;
  installed_year?: number;
  last_inspected?: string;
  latitude?: number;
  longitude?: number;
  neighbourhood?: string;
  capacity_or_spec?: string;
  department?: Department | null;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  head_title?: string;
  sla_hours?: number;
}

export interface Contractor {
  id: string;
  name: string;
  specialty: string;
  license_code?: string;
  rating?: number;
  active_contracts?: number;
}

export interface RepairRecord {
  id: string;
  summary: string;
  repair_date: string;
  outcome: string;
  cost_inr?: number;
  notes?: string;
  contractor?: Contractor | null;
}

export interface WorkOrder {
  id: string;
  title: string;
  description: string;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  status: 'Open' | 'Assigned' | 'In Progress' | 'Completed' | 'Deferred';
  due_date: string;
  created_at: string;
  completed_at?: string | null;
  repair_notes?: string;
  completion_summary?: string;
  department_id?: string;
  contractor_id?: string | null;
  asset_id?: string | null;
  investigation_id?: string | null;
  investigation_title?: string | null;
  department?: Department | null;
  contractor?: Contractor | null;
  complaint_ids?: string[];
}

export interface PriorityBreakdownFactor {
  factor: string;
  score: number;
  max_score: number;
  detail: string;
}

export interface Recommendation {
  action: string;
  reason: string;
  supporting_evidence: string;
  related_complaints: string[];
  suggested_department: string;
  suggested_department_id?: string | null;
  priority: string;
  verification_required: string;
}

export interface InvestigationSummary {
  id: string;
  title: string;
  suspected_cause: string;
  status: string;
  confidence_score: number;
  confidence_level: string;
  confidence_explanation: string;
  priority_score: number;
  priority_level: string;
  priority_breakdown?: PriorityBreakdownFactor[];
  trigger_type?: string;
  primary_asset_id?: string | null;
  affected_neighbourhoods: string[];
  metrics: {
    related_complaints: number;
    affected_neighbourhoods: number;
    suspected_assets: number;
    previous_repairs: number;
    failed_repairs: number;
    recurring_incidents: number;
    departments_involved: number;
    work_orders: number;
  };
  evidence_summary?: Array<{ type: string; statement: string }>;
  missing_information?: string[];
  recommendations?: Recommendation[];
  created_at?: string;
  updated_at?: string;
  suspected_asset?: PublicAsset | null;
}

export interface InvestigationDetail extends InvestigationSummary {
  complaints: Complaint[];
  connected_assets: PublicAsset[];
  primary_asset?: PublicAsset | null;
  infrastructure?: {
    id: string;
    name: string;
    system_type: string;
    network_tier: string;
    description: string;
  } | null;
  repair_records: RepairRecord[];
  departments: Department[];
  work_orders: WorkOrder[];
}

export interface DashboardData {
  kpis: {
    total_complaints: number;
    open_complaints: number;
    resolved_complaints: number;
    active_investigations: number;
    suspected_recurring_issues: number;
    high_priority_risks: number;
    avg_resolution_hours: number;
  };
  trends: Array<{ date: string; total: number; open: number; resolved: number }>;
  by_category: Array<{ category: string; count: number }>;
  by_neighbourhood: Array<{
    neighbourhood: string;
    total: number;
    open: number;
    critical_or_high: number;
  }>;
  department_workload: Array<{
    id: string;
    department: string;
    code: string;
    open_work_orders: number;
    completed_work_orders: number;
    total_work_orders: number;
    sla_hours: number;
  }>;
  recent_investigations: InvestigationSummary[];
  critical_unresolved: Array<{
    id: string;
    title: string;
    category: string;
    severity: ComplaintSeverity;
    status: ComplaintStatus;
    neighbourhood: string;
    reported_at: string;
  }>;
  synthetic_notice: string;
}

export interface GraphNode {
  id: string;
  element_id: string;
  label: string;
  display_name: string;
  properties: Record<string, unknown>;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  properties: Record<string, unknown>;
}

export interface GraphPayload {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface MapData {
  complaints: Complaint[];
  neighbourhoods: Array<{
    id: string;
    name: string;
    zone: string;
    population_estimate?: number;
    center_lat: number;
    center_lng: number;
  }>;
  assets: PublicAsset[];
  clusters: Array<{
    id: string;
    center_lat: number;
    center_lng: number;
    count: number;
    neighbourhoods: string[];
    categories: string[];
    complaint_ids: string[];
    radius_m: number;
  }>;
  suspected_zones: Array<{
    investigation_id: string;
    title: string;
    priority_level: string;
    center_lat: number;
    center_lng: number;
    radius_m: number;
    asset_name: string;
    affected_neighbourhoods: string[];
  }>;
  synthetic_notice: string;
}

export interface HealthInfo {
  status: string;
  engine: string;
  db_path: string;
  persistent: boolean;
  disk_bytes: number;
  node_count: number;
  relationship_count: number;
}
