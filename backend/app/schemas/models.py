from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class ComplaintCategory(str, Enum):
    WATER_LEAKAGE = "Water leakage"
    ROAD_DAMAGE = "Road damage"
    DRAINAGE_OVERFLOW = "Drainage overflow"
    WASTE_COLLECTION = "Waste collection"
    STREETLIGHT_FAILURE = "Streetlight failure"
    WATER_CONTAMINATION = "Water contamination"
    PUBLIC_INFRASTRUCTURE = "Public infrastructure"
    OTHER = "Other"


class ComplaintSeverity(str, Enum):
    CRITICAL = "Critical"
    HIGH = "High"
    MEDIUM = "Medium"
    LOW = "Low"


class ComplaintStatus(str, Enum):
    SUBMITTED = "Submitted"
    UNDER_INVESTIGATION = "Under Investigation"
    ASSIGNED = "Assigned"
    IN_PROGRESS = "In Progress"
    RESOLVED = "Resolved"
    REOPENED = "Reopened"


class WorkOrderPriority(str, Enum):
    CRITICAL = "Critical"
    HIGH = "High"
    MEDIUM = "Medium"
    LOW = "Low"


class WorkOrderStatus(str, Enum):
    OPEN = "Open"
    ASSIGNED = "Assigned"
    IN_PROGRESS = "In Progress"
    COMPLETED = "Completed"
    DEFERRED = "Deferred"


class ComplaintExtractRequest(BaseModel):
    title: Optional[str] = ""
    description: str = Field(..., min_length=5, max_length=4000)
    neighbourhood: Optional[str] = None
    address: Optional[str] = None


class ComplaintExtractResponse(BaseModel):
    main_issue: str
    suggested_category: ComplaintCategory
    infrastructure_type: str
    detected_location: Optional[str] = None
    detected_neighbourhood: Optional[str] = None
    severity_indicators: List[str]
    suggested_severity: ComplaintSeverity
    mentioned_assets: List[str]
    keywords: List[str]
    candidate_asset_ids: List[str]
    possible_related_complaints: List[Dict[str, Any]]
    extraction_method: str
    limitations: List[str]


class ComplaintCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=10, max_length=4000)
    category: ComplaintCategory
    severity: ComplaintSeverity
    neighbourhood: Optional[str] = Field(default=None, max_length=120)
    address: Optional[str] = Field(default=None, max_length=250)
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    reported_at: Optional[str] = None
    image_url: Optional[str] = Field(default=None, max_length=1000)
    extracted_infrastructure: Optional[str] = None
    keywords: Optional[List[str]] = None
    related_asset_id: Optional[str] = None


class ComplaintUpdate(BaseModel):
    status: Optional[ComplaintStatus] = None
    severity: Optional[ComplaintSeverity] = None
    notes: Optional[str] = None
    related_asset_id: Optional[str] = None


class InvestigationRunRequest(BaseModel):
    complaint_id: Optional[str] = None
    neighbourhood: Optional[str] = None
    complaint_ids: Optional[List[str]] = None
    radius_meters: Optional[float] = Field(default=None, ge=50, le=5000)
    title: Optional[str] = None


class WorkOrderCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=5, max_length=3000)
    priority: WorkOrderPriority
    department_id: str
    contractor_id: Optional[str] = None
    complaint_ids: List[str] = Field(default_factory=list)
    investigation_id: Optional[str] = None
    asset_id: Optional[str] = None
    due_date: str
    repair_notes: Optional[str] = ""


class WorkOrderUpdate(BaseModel):
    status: Optional[WorkOrderStatus] = None
    priority: Optional[WorkOrderPriority] = None
    contractor_id: Optional[str] = None
    department_id: Optional[str] = None
    due_date: Optional[str] = None
    repair_notes: Optional[str] = None
    completion_summary: Optional[str] = None
    repair_outcome: Optional[str] = None
