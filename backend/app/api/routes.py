from typing import List, Optional
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import PlainTextResponse

from ..core.config import settings
from ..database.relate_adapter import adapter
from ..intelligence.extractor import extract_complaint_intelligence
from ..schemas.models import (
    ComplaintCreate,
    ComplaintExtractRequest,
    ComplaintUpdate,
    InvestigationRunRequest,
    WorkOrderCreate,
    WorkOrderUpdate,
)
from ..services import civic_service

router = APIRouter(prefix=settings.api_prefix)


@router.get("/health")
def health():
    info = adapter.health_check()
    if info.get("status") != "healthy":
        raise HTTPException(status_code=503, detail=info)
    return info


@router.get("/dashboard")
def dashboard():
    return civic_service.get_dashboard_summary(adapter)


@router.get("/complaints")
def list_complaints(
    search: Optional[str] = None,
    category: Optional[str] = None,
    status: Optional[str] = None,
    severity: Optional[str] = None,
    neighbourhood: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    return civic_service.list_complaints(
        adapter,
        search=search,
        category=category,
        status=status,
        severity=severity,
        neighbourhood=neighbourhood,
        page=page,
        page_size=page_size,
    )


@router.post("/complaints/extract")
def extract_complaint(payload: ComplaintExtractRequest):
    return extract_complaint_intelligence(
        adapter,
        description=payload.description,
        title=payload.title or "",
        neighbourhood_hint=payload.neighbourhood,
        address_hint=payload.address,
    )


@router.post("/complaints", status_code=201)
def create_complaint(payload: ComplaintCreate):
    return civic_service.create_complaint(adapter, payload)


@router.get("/complaints/{complaint_id}")
def get_complaint(complaint_id: str):
    detail = civic_service.get_complaint_detail(adapter, complaint_id)
    if not detail:
        raise HTTPException(status_code=404, detail=f"Complaint {complaint_id} not found")
    return detail


@router.patch("/complaints/{complaint_id}")
def update_complaint(complaint_id: str, payload: ComplaintUpdate):
    updated = civic_service.update_complaint(adapter, complaint_id, payload)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Complaint {complaint_id} not found")
    return updated


@router.get("/investigations")
def list_investigations():
    return {"items": civic_service.list_investigations(adapter)}


@router.post("/investigations/run", status_code=201)
def run_investigation(payload: InvestigationRunRequest):
    try:
        return civic_service.trigger_investigation(adapter, payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/investigations/{investigation_id}")
def get_investigation(investigation_id: str):
    detail = civic_service.get_investigation_detail(adapter, investigation_id)
    if not detail:
        raise HTTPException(status_code=404, detail=f"Investigation {investigation_id} not found")
    return detail


@router.get("/graph")
def get_graph(
    investigation_id: Optional[str] = None,
    rel_types: Optional[str] = None,
    limit: int = Query(150, ge=10, le=400),
):
    parsed_rels: Optional[List[str]] = (
        [r.strip() for r in rel_types.split(",") if r.strip()] if rel_types else None
    )
    return civic_service.get_graph_explorer_data(
        adapter, investigation_id=investigation_id, rel_types=parsed_rels, limit=limit
    )


@router.get("/graph/expand/{node_id}")
def expand_node(node_id: str):
    return civic_service.expand_graph_node(adapter, node_id)


@router.get("/graph/path")
def shortest_path(source: str, target: str):
    return adapter.get_shortest_path(source, target)


@router.get("/map")
def get_map(category: Optional[str] = None):
    return civic_service.get_map_intelligence(adapter, category=category)


@router.get("/work-orders")
def list_work_orders(status: Optional[str] = None):
    return {"items": civic_service.list_work_orders(adapter, status=status)}


@router.post("/work-orders", status_code=201)
def create_work_order(payload: WorkOrderCreate):
    return civic_service.create_work_order(adapter, payload)


@router.patch("/work-orders/{wo_id}")
def update_work_order(wo_id: str, payload: WorkOrderUpdate):
    updated = civic_service.update_work_order(adapter, wo_id, payload)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Work order {wo_id} not found")
    return updated


@router.get("/analytics")
def get_analytics():
    return civic_service.get_analytics_report(adapter)


@router.get("/analytics/export")
def export_analytics():
    csv_text = civic_service.export_analytics_csv(adapter)
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=civicroot-complaints-report.csv"},
    )


@router.get("/reference")
def reference_options():
    return civic_service.get_reference_options(adapter)


@router.post("/admin/reset-demo")
def reset_demo():
    from scripts.seed_data import seed_database

    result = seed_database(force_reset=True)
    return result
