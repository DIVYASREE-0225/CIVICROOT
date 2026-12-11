import csv
import io
import json
import uuid
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from ..core.config import settings
from ..core.logging import logger
from ..database.relate_adapter import RelateAdapter, haversine_meters
from ..intelligence.extractor import extract_complaint_intelligence
from ..intelligence.investigation_engine import run_investigation
from ..schemas.models import (
    ComplaintCreate,
    ComplaintStatus,
    ComplaintUpdate,
    InvestigationRunRequest,
    WorkOrderCreate,
    WorkOrderStatus,
    WorkOrderUpdate,
)


def _parse_iso(dt_str: Optional[str]) -> Optional[datetime]:
    if not dt_str:
        return None
    try:
        cleaned = dt_str.replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def get_dashboard_summary(adapter: RelateAdapter) -> Dict[str, Any]:
    complaints = [
        r["c"] for r in adapter.execute("MATCH (c:Complaint) RETURN c ORDER BY c.reported_at DESC")
    ]
    investigations = [
        r["inv"]
        for r in adapter.execute(
            "MATCH (inv:Investigation) RETURN inv ORDER BY inv.priority_score DESC"
        )
    ]
    work_orders = adapter.execute(
        """
        MATCH (w:WorkOrder)
        OPTIONAL MATCH (d:Department)-[:ASSIGNED]->(w)
        RETURN w, d
        """
    )

    total_complaints = len(complaints)
    resolved_complaints = sum(1 for c in complaints if c.get("status") == "Resolved")
    open_complaints = total_complaints - resolved_complaints
    active_investigations = sum(
        1 for inv in investigations if inv.get("status") in ("Active", "Monitoring")
    )
    suspected_recurring = sum(
        1
        for c in complaints
        if c.get("is_recurring") is True or c.get("status") == "Reopened"
    )
    high_priority_risks = sum(
        1 for inv in investigations if inv.get("priority_level") in ("Critical", "High")
    )

    # Average resolution time in hours
    durations_hours = []
    for c in complaints:
        if c.get("status") == "Resolved" and c.get("reported_at") and c.get("resolved_at"):
            start = _parse_iso(c["reported_at"])
            end = _parse_iso(c["resolved_at"])
            if start and end and end >= start:
                durations_hours.append((end - start).total_seconds() / 3600.0)
    avg_resolution_hours = (
        round(sum(durations_hours) / len(durations_hours), 1) if durations_hours else 0.0
    )

    # Complaint trends over time (by date bucket)
    trend_buckets: Dict[str, Dict[str, Any]] = {}
    for c in complaints:
        dt = _parse_iso(c.get("reported_at"))
        key = dt.strftime("%Y-%m-%d") if dt else "Unknown"
        if key not in trend_buckets:
            trend_buckets[key] = {"date": key, "total": 0, "open": 0, "resolved": 0}
        trend_buckets[key]["total"] += 1
        if c.get("status") == "Resolved":
            trend_buckets[key]["resolved"] += 1
        else:
            trend_buckets[key]["open"] += 1
    trends = sorted(trend_buckets.values(), key=lambda x: x["date"])

    # By category
    cat_counts: Dict[str, int] = defaultdict(int)
    for c in complaints:
        cat_counts[c.get("category", "Other")] += 1
    by_category = [
        {"category": k, "count": v}
        for k, v in sorted(cat_counts.items(), key=lambda x: x[1], reverse=True)
    ]

    # By neighbourhood
    nb_counts: Dict[str, Dict[str, Any]] = {}
    for c in complaints:
        nb = c.get("neighbourhood") or "Unspecified"
        if nb not in nb_counts:
            nb_counts[nb] = {"neighbourhood": nb, "total": 0, "open": 0, "critical_or_high": 0}
        nb_counts[nb]["total"] += 1
        if c.get("status") != "Resolved":
            nb_counts[nb]["open"] += 1
        if c.get("severity") in ("Critical", "High"):
            nb_counts[nb]["critical_or_high"] += 1
    by_neighbourhood = sorted(nb_counts.values(), key=lambda x: x["total"], reverse=True)

    # Department workload (assets maintained + work orders)
    dept_rows = adapter.execute(
        """
        MATCH (d:Department)
        OPTIONAL MATCH (d)-[:ASSIGNED]->(w:WorkOrder)
        RETURN d, collect(w) AS wos
        """
    )
    department_workload = []
    for row in dept_rows:
        d = row["d"]
        wos = [w for w in (row.get("wos") or []) if w]
        open_wo = sum(1 for w in wos if w.get("status") != "Completed")
        completed_wo = sum(1 for w in wos if w.get("status") == "Completed")
        department_workload.append(
            {
                "id": d["id"],
                "department": d["name"],
                "code": d.get("code"),
                "open_work_orders": open_wo,
                "completed_work_orders": completed_wo,
                "total_work_orders": len(wos),
                "sla_hours": d.get("sla_hours", 24),
            }
        )
    department_workload.sort(key=lambda x: x["open_work_orders"], reverse=True)

    # Critical unresolved issues
    critical_unresolved = [
        {
            "id": c["id"],
            "title": c["title"],
            "category": c["category"],
            "severity": c["severity"],
            "status": c["status"],
            "neighbourhood": c.get("neighbourhood") or "Unspecified",
            "reported_at": c.get("reported_at"),
        }
        for c in complaints
        if c.get("status") != "Resolved" and c.get("severity") in ("Critical", "High")
    ][:8]

    recent_investigations = [
        {
            "id": inv["id"],
            "title": inv["title"],
            "suspected_cause": inv["suspected_cause"],
            "priority_score": inv["priority_score"],
            "priority_level": inv["priority_level"],
            "confidence_score": inv["confidence_score"],
            "confidence_level": inv["confidence_level"],
            "status": inv["status"],
            "metrics": inv.get("metrics", {}),
            "affected_neighbourhoods": inv.get("affected_neighbourhoods", []),
            "updated_at": inv.get("updated_at"),
        }
        for inv in investigations[:6]
    ]

    return {
        "kpis": {
            "total_complaints": total_complaints,
            "open_complaints": open_complaints,
            "resolved_complaints": resolved_complaints,
            "active_investigations": active_investigations,
            "suspected_recurring_issues": suspected_recurring,
            "high_priority_risks": high_priority_risks,
            "avg_resolution_hours": avg_resolution_hours,
        },
        "trends": trends,
        "by_category": by_category,
        "by_neighbourhood": by_neighbourhood,
        "department_workload": department_workload,
        "recent_investigations": recent_investigations,
        "critical_unresolved": critical_unresolved,
        "synthetic_notice": "All records shown are clearly labeled synthetic Hyderabad-inspired civic demonstration data stored persistently in Relate.",
    }


def list_complaints(
    adapter: RelateAdapter,
    search: Optional[str] = None,
    category: Optional[str] = None,
    status: Optional[str] = None,
    severity: Optional[str] = None,
    neighbourhood: Optional[str] = None,
    page: int = 1,
    page_size: int = 20,
) -> Dict[str, Any]:
    rows = adapter.execute(
        """
        MATCH (c:Complaint)
        OPTIONAL MATCH (c)-[:RELATED_TO]->(a:PublicAsset)
        OPTIONAL MATCH (inv:Investigation)-[:INCLUDES]->(c)
        RETURN c, a.id AS asset_id, a.name AS asset_name, collect(DISTINCT inv.id) AS investigation_ids
        ORDER BY c.reported_at DESC
        """
    )
    filtered = []
    seen_cids = set()
    q = search.strip().lower() if search else None
    for row in rows:
        c = row["c"]
        cid = c.get("id")
        if cid in seen_cids:
            continue
        seen_cids.add(cid)
        c["asset_id"] = row.get("asset_id")
        c["asset_name"] = row.get("asset_name")
        c["investigation_ids"] = [x for x in (row.get("investigation_ids") or []) if x]

        if category and category != "All" and c.get("category") != category:
            continue
        if status and status != "All" and c.get("status") != status:
            continue
        if severity and severity != "All" and c.get("severity") != severity:
            continue
        if neighbourhood and neighbourhood != "All" and (c.get("neighbourhood") or "Unspecified") != neighbourhood:
            continue
        if q:
            haystack = " ".join(
                [
                    str(c.get("id", "")),
                    str(c.get("title", "")),
                    str(c.get("description", "")),
                    str(c.get("neighbourhood", "")),
                    str(c.get("address", "")),
                    str(c.get("category", "")),
                ]
            ).lower()
            if q not in haystack:
                continue
        filtered.append(c)

    total = len(filtered)
    start = (page - 1) * page_size
    end = start + page_size
    return {
        "items": filtered[start:end],
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, (total + page_size - 1) // page_size),
    }


def get_complaint_detail(adapter: RelateAdapter, complaint_id: str) -> Optional[Dict[str, Any]]:
    ctx = adapter.get_complaint_multi_hop_context(complaint_id)
    if not ctx:
        return None
    comp = ctx["complaint"]
    nearby = adapter.find_nearby_complaints(
        comp.get("latitude"),
        comp.get("longitude"),
        settings.nearby_radius_meters,
        exclude_id=complaint_id,
    )
    invs = [
        r["inv"]
        for r in adapter.execute(
            "MATCH (inv:Investigation)-[:INCLUDES]->(c:Complaint {id: $cid}) RETURN DISTINCT inv",
            {"cid": complaint_id},
        )
    ]
    seen_wo_ids = set()
    wos = []
    for r in adapter.execute(
        """
        MATCH (w:WorkOrder)-[:RELATES_TO]->(c:Complaint {id: $cid})
        OPTIONAL MATCH (d:Department)-[:ASSIGNED]->(w)
        OPTIONAL MATCH (k:Contractor)-[:CONTRACTED_FOR]->(w)
        RETURN w, d, k
        """,
        {"cid": complaint_id},
    ):
        wid = r["w"].get("id")
        if wid in seen_wo_ids:
            continue
        seen_wo_ids.add(wid)
        wos.append({**r["w"], "department": r.get("d"), "contractor": r.get("k")})

    repairs = []
    if ctx.get("direct_asset"):
        aid = ctx["direct_asset"]["id"]
        seen_rep_ids = set()
        for r in adapter.execute(
            """
            MATCH (rep:RepairRecord)-[:ADDRESSES]->(a:PublicAsset {id: $aid})
            OPTIONAL MATCH (k:Contractor)-[:PERFORMED]->(rep)
            RETURN rep, k ORDER BY rep.repair_date DESC
            """,
            {"aid": aid},
        ):
            rid = r["rep"].get("id")
            if rid in seen_rep_ids:
                continue
            seen_rep_ids.add(rid)
            repairs.append({**r["rep"], "contractor": r.get("k")})

    limitations = []
    if comp.get("latitude") is None or comp.get("longitude") is None:
        limitations.append("Coordinates missing: spatial proximity matching is disabled for this complaint.")
    if not ctx.get("direct_asset"):
        limitations.append("No linked public asset recorded yet; relationship remains unverified.")

    return {
        "complaint": comp,
        "location": ctx.get("location"),
        "neighbourhood": ctx.get("neighbourhood"),
        "asset": ctx.get("direct_asset"),
        "department": ctx.get("department"),
        "infrastructure": ctx.get("infrastructure"),
        "nearby_complaints": nearby[:8],
        "investigations": invs,
        "work_orders": wos,
        "asset_repair_history": repairs,
        "limitations": limitations,
    }


def create_complaint(adapter: RelateAdapter, payload: ComplaintCreate) -> Dict[str, Any]:
    now_iso = payload.reported_at or datetime.now(timezone.utc).isoformat()
    cid = f"CMP-2026-{uuid.uuid4().hex[:5].upper()}"
    extraction = extract_complaint_intelligence(
        adapter,
        description=payload.description,
        title=payload.title,
        neighbourhood_hint=payload.neighbourhood,
        address_hint=payload.address,
    )

    keywords = payload.keywords if payload.keywords is not None else extraction["keywords"]
    infra = payload.extracted_infrastructure or extraction["infrastructure_type"]
    nb = payload.neighbourhood or extraction["detected_neighbourhood"]
    addr = payload.address or extraction["detected_location"] or "Location details pending"

    # Determine candidate asset link if provided or unambiguously matched nearby
    asset_id = payload.related_asset_id
    match_rationale = "User-selected asset linkage"
    if not asset_id and payload.latitude is not None and payload.longitude is not None:
        nearby_assets = adapter.find_nearby_assets(payload.latitude, payload.longitude, radius_meters=550.0)
        for na in nearby_assets:
            cat_l = payload.category.value.lower()
            infra_l = (na.get("infrastructure_type") or "").lower()
            if (
                ("water" in cat_l and "water" in infra_l)
                or ("road" in cat_l and "road" in infra_l)
                or ("drain" in cat_l and "drain" in infra_l)
                or ("streetlight" in cat_l and "light" in infra_l)
            ):
                asset_id = na["id"]
                match_rationale = f"Spatial proximity ({na['distance_m']}m) & infrastructure category match"
                break

    adapter.execute(
        """
        CREATE (c:Complaint {
            id: $id,
            title: $title,
            description: $description,
            category: $category,
            severity: $severity,
            status: $status,
            neighbourhood: $neighbourhood,
            address: $address,
            latitude: $latitude,
            longitude: $longitude,
            reported_at: $reported_at,
            resolved_at: null,
            image_url: $image_url,
            extracted_infrastructure: $infra,
            keywords: $keywords,
            is_recurring: false,
            is_synthetic: false
        })
        """,
        {
            "id": cid,
            "title": payload.title.strip(),
            "description": payload.description.strip(),
            "category": payload.category.value,
            "severity": payload.severity.value,
            "status": ComplaintStatus.SUBMITTED.value,
            "neighbourhood": nb,
            "address": addr,
            "latitude": payload.latitude,
            "longitude": payload.longitude,
            "reported_at": now_iso,
            "image_url": payload.image_url,
            "infra": infra,
            "keywords": json.dumps(keywords),
        },
        write=True,
    )

    loc_id = f"LOC-{cid}"
    adapter.execute(
        """
        MATCH (c:Complaint {id: $cid})
        MERGE (l:Location {id: $loc_id})
        SET l.name = $addr, l.address = $addr,
            l.neighbourhood = $nb, l.latitude = $lat, l.longitude = $lng
        MERGE (c)-[:OCCURRED_AT]->(l)
        """,
        {
            "cid": cid,
            "loc_id": loc_id,
            "addr": addr,
            "nb": nb,
            "lat": payload.latitude,
            "lng": payload.longitude,
        },
        write=True,
    )

    if nb:
        adapter.execute(
            """
            MATCH (l:Location {id: $loc_id})
            MERGE (n:Neighbourhood {name: $nb})
            ON CREATE SET n.id = $nb_id, n.zone = 'Municipal Zone', n.is_synthetic = false
            MERGE (l)-[:BELONGS_TO]->(n)
            """,
            {"loc_id": loc_id, "nb": nb, "nb_id": f"NB-{uuid.uuid4().hex[:4].upper()}"},
            write=True,
        )

    if asset_id:
        adapter.execute(
            """
            MATCH (c:Complaint {id: $cid}), (a:PublicAsset {id: $aid})
            MERGE (c)-[r:RELATED_TO]->(a)
            SET r.match_type = 'Inferred Spatial/Category Match',
                r.confidence = 0.72,
                r.rationale = $rationale
            """,
            {"cid": cid, "aid": asset_id, "rationale": match_rationale},
            write=True,
        )

    logger.info("Created complaint %s in Relate (asset=%s)", cid, asset_id)
    detail = get_complaint_detail(adapter, cid)
    return detail


def update_complaint(
    adapter: RelateAdapter, complaint_id: str, payload: ComplaintUpdate
) -> Optional[Dict[str, Any]]:
    existing = adapter.execute(
        "MATCH (c:Complaint {id: $cid}) RETURN c", {"cid": complaint_id}
    )
    if not existing:
        return None

    updates = []
    params: Dict[str, Any] = {"cid": complaint_id}
    if payload.status is not None:
        updates.append("c.status = $status")
        params["status"] = payload.status.value
        if payload.status == ComplaintStatus.RESOLVED:
            updates.append("c.resolved_at = $resolved_at")
            params["resolved_at"] = datetime.now(timezone.utc).isoformat()
        elif payload.status == ComplaintStatus.REOPENED:
            updates.append("c.is_recurring = true")
            updates.append("c.resolved_at = null")
    if payload.severity is not None:
        updates.append("c.severity = $severity")
        params["severity"] = payload.severity.value
    if payload.notes is not None:
        updates.append("c.resolution_notes = $notes")
        params["notes"] = payload.notes

    if updates:
        query = f"MATCH (c:Complaint {{id: $cid}}) SET {', '.join(updates)} RETURN c"
        adapter.execute(query, params, write=True)

    if payload.related_asset_id:
        adapter.execute(
            """
            MATCH (c:Complaint {id: $cid})
            OPTIONAL MATCH (c)-[old:RELATED_TO]->(:PublicAsset)
            DELETE old
            WITH c
            MATCH (a:PublicAsset {id: $aid})
            MERGE (c)-[r:RELATED_TO]->(a)
            SET r.match_type = 'Manual Engineering Link', r.confidence = 0.95
            """,
            {"cid": complaint_id, "aid": payload.related_asset_id},
            write=True,
        )

    return get_complaint_detail(adapter, complaint_id)


def list_investigations(adapter: RelateAdapter) -> List[Dict[str, Any]]:
    rows = adapter.execute(
        """
        MATCH (inv:Investigation)
        OPTIONAL MATCH (inv)-[:SUSPECTS]->(a:PublicAsset)
        RETURN inv, a
        ORDER BY inv.priority_score DESC
        """
    )
    items = []
    seen_invs = set()
    for r in rows:
        inv = r["inv"]
        inv_id = inv.get("id")
        if inv_id in seen_invs:
            continue
        seen_invs.add(inv_id)
        inv["suspected_asset"] = r.get("a")
        items.append(inv)
    return items


def get_investigation_detail(adapter: RelateAdapter, inv_id: str) -> Optional[Dict[str, Any]]:
    rows = adapter.execute(
        "MATCH (inv:Investigation {id: $id}) RETURN inv", {"id": inv_id}
    )
    if not rows:
        return None
    inv = rows[0]["inv"]

    complaints = [
        r["c"]
        for r in adapter.execute(
            "MATCH (inv:Investigation {id: $id})-[:INCLUDES]->(c:Complaint) RETURN DISTINCT c ORDER BY c.reported_at DESC",
            {"id": inv_id},
        )
    ]
    suspects = [
        r["a"]
        for r in adapter.execute(
            "MATCH (inv:Investigation {id: $id})-[:SUSPECTS]->(a:PublicAsset) RETURN DISTINCT a",
            {"id": inv_id},
        )
    ]
    primary_asset = suspects[0] if suspects else None
    repairs = []
    departments = []
    infrastructure = None
    if primary_asset:
        eco = adapter.get_asset_ecosystem(primary_asset["id"])
        repairs = eco["repairs"]
        departments = eco["departments"]
        infrastructure = eco["infrastructure"]

    seen_inv_wo_ids = set()
    work_orders = []
    for r in adapter.execute(
        """
        MATCH (w:WorkOrder)-[:LINKED_TO]->(inv:Investigation {id: $id})
        OPTIONAL MATCH (d:Department)-[:ASSIGNED]->(w)
        OPTIONAL MATCH (k:Contractor)-[:CONTRACTED_FOR]->(w)
        RETURN w, d, k ORDER BY w.created_at DESC
        """,
        {"id": inv_id},
    ):
        wid = r["w"].get("id")
        if wid in seen_inv_wo_ids:
            continue
        seen_inv_wo_ids.add(wid)
        work_orders.append({**r["w"], "department": r.get("d"), "contractor": r.get("k")})

    return {
        **inv,
        "complaints": complaints,
        "connected_assets": suspects,
        "primary_asset": primary_asset,
        "infrastructure": infrastructure,
        "repair_records": repairs,
        "departments": departments,
        "work_orders": work_orders,
    }


def trigger_investigation(
    adapter: RelateAdapter, req: InvestigationRunRequest
) -> Dict[str, Any]:
    return run_investigation(
        adapter=adapter,
        complaint_id=req.complaint_id,
        neighbourhood=req.neighbourhood,
        complaint_ids=req.complaint_ids,
        radius_meters=req.radius_meters,
        custom_title=req.title,
        persist=True,
    )


def get_graph_explorer_data(
    adapter: RelateAdapter,
    investigation_id: Optional[str] = None,
    rel_types: Optional[List[str]] = None,
    limit: int = 120,
) -> Dict[str, Any]:
    if investigation_id and investigation_id != "ALL":
        graph = adapter.execute_graph(
            """
            MATCH (inv:Investigation {id: $inv_id})-[r1:INCLUDES|SUSPECTS]->(m)
            OPTIONAL MATCH (m)-[r2:OCCURRED_AT|RELATED_TO|MAINTAINED_BY|PART_OF|LOCATED_IN]-(n)
            OPTIONAL MATCH (rep:RepairRecord)-[r3:ADDRESSES]->(m)
            OPTIONAL MATCH (k:Contractor)-[r4:PERFORMED]->(rep)
            OPTIONAL MATCH (w:WorkOrder)-[r5:LINKED_TO|RELATES_TO]->(inv)
            OPTIONAL MATCH (d:Department)-[r6:ASSIGNED]->(w)
            RETURN inv, r1, m, r2, n, rep, r3, k, r4, w, r5, d, r6
            LIMIT $limit
            """,
            {"inv_id": investigation_id, "limit": limit},
        )
    else:
        graph = adapter.execute_graph(
            """
            MATCH (a)-[r]->(b)
            RETURN a, r, b
            LIMIT $limit
            """,
            {"limit": limit},
        )

    if rel_types:
        allowed = set(rel_types)
        filtered_edges = [e for e in graph["edges"] if e["type"] in allowed]
        connected_ids = set()
        for e in filtered_edges:
            connected_ids.add(e["source"])
            connected_ids.add(e["target"])
        filtered_nodes = [n for n in graph["nodes"] if n["id"] in connected_ids]
        return {"nodes": filtered_nodes, "edges": filtered_edges}

    return graph


def expand_graph_node(adapter: RelateAdapter, node_id: str) -> Dict[str, Any]:
    return adapter.execute_graph(
        """
        MATCH (n {id: $nid})-[r]-(m)
        RETURN n, r, m
        LIMIT 40
        """,
        {"nid": node_id},
    )


def get_map_intelligence(
    adapter: RelateAdapter,
    category: Optional[str] = None,
) -> Dict[str, Any]:
    complaints_rows = adapter.execute(
        """
        MATCH (c:Complaint)
        WHERE c.latitude IS NOT NULL AND c.longitude IS NOT NULL
        OPTIONAL MATCH (c)-[:RELATED_TO]->(a:PublicAsset)
        RETURN c, a.id AS asset_id, a.name AS asset_name
        ORDER BY c.reported_at DESC
        """
    )
    complaints = []
    seen_map_cids = set()
    for r in complaints_rows:
        c = r["c"]
        cid = c.get("id")
        if cid in seen_map_cids:
            continue
        seen_map_cids.add(cid)
        if category and category != "All" and c.get("category") != category:
            continue
        c["asset_id"] = r.get("asset_id")
        c["asset_name"] = r.get("asset_name")
        complaints.append(c)

    neighbourhoods = [
        r["n"] for r in adapter.execute("MATCH (n:Neighbourhood) RETURN n")
    ]
    asset_rows = adapter.execute(
        "MATCH (a:PublicAsset) OPTIONAL MATCH (a)-[:MAINTAINED_BY]->(d:Department) RETURN a, d ORDER BY a.id ASC"
    )
    assets_by_id: Dict[str, Dict[str, Any]] = {}
    for r in asset_rows:
        a = r["a"]
        aid = a.get("id")
        dept = r.get("d")
        if aid not in assets_by_id:
            a["department"] = dept
            a["departments"] = [dept] if dept else []
            assets_by_id[aid] = a
        elif dept:
            existing_dept_ids = {d.get("id") for d in assets_by_id[aid].get("departments", []) if d}
            if dept.get("id") not in existing_dept_ids:
                assets_by_id[aid]["departments"].append(dept)
    assets = list(assets_by_id.values())

    # Spatial clustering of complaints within 600m
    visited = set()
    clusters = []
    for i, c1 in enumerate(complaints):
        if c1["id"] in visited:
            continue
        group = [c1]
        visited.add(c1["id"])
        for j, c2 in enumerate(complaints):
            if i == j or c2["id"] in visited:
                continue
            dist = haversine_meters(c1["latitude"], c1["longitude"], c2["latitude"], c2["longitude"])
            if dist <= 650.0:
                group.append(c2)
                visited.add(c2["id"])
        if len(group) >= 2:
            avg_lat = sum(g["latitude"] for g in group) / len(group)
            avg_lng = sum(g["longitude"] for g in group) / len(group)
            cats = sorted({g["category"] for g in group})
            clusters.append(
                {
                    "id": f"CLU-{len(clusters)+1}",
                    "center_lat": round(avg_lat, 5),
                    "center_lng": round(avg_lng, 5),
                    "count": len(group),
                    "neighbourhoods": sorted({g.get("neighbourhood") or "Unspecified" for g in group}),
                    "categories": cats,
                    "complaint_ids": [g["id"] for g in group],
                    "radius_m": 650,
                }
            )

    # Suspected affected zones from active investigations
    investigations = list_investigations(adapter)
    suspected_zones = []
    for inv in investigations:
        asset = inv.get("suspected_asset")
        if asset and asset.get("latitude") is not None and asset.get("longitude") is not None:
            suspected_zones.append(
                {
                    "investigation_id": inv["id"],
                    "title": inv["title"],
                    "priority_level": inv["priority_level"],
                    "center_lat": asset["latitude"],
                    "center_lng": asset["longitude"],
                    "radius_m": 1600,
                    "asset_name": asset["name"],
                    "affected_neighbourhoods": inv.get("affected_neighbourhoods", []),
                }
            )

    return {
        "complaints": complaints,
        "neighbourhoods": neighbourhoods,
        "assets": assets,
        "clusters": clusters,
        "suspected_zones": suspected_zones,
        "synthetic_notice": "Map coordinates represent synthetic Hyderabad-inspired civic locations for demonstration.",
    }


def list_work_orders(
    adapter: RelateAdapter, status: Optional[str] = None
) -> List[Dict[str, Any]]:
    rows = adapter.execute(
        """
        MATCH (w:WorkOrder)
        OPTIONAL MATCH (d:Department)-[:ASSIGNED]->(w)
        OPTIONAL MATCH (k:Contractor)-[:CONTRACTED_FOR]->(w)
        OPTIONAL MATCH (w)-[:RELATES_TO]->(c:Complaint)
        OPTIONAL MATCH (w)-[:LINKED_TO]->(inv:Investigation)
        RETURN w, d, k, collect(DISTINCT c.id) AS complaint_ids, inv.id AS inv_id, inv.title AS inv_title
        ORDER BY w.created_at DESC
        """
    )
    items = []
    seen_wos = set()
    for r in rows:
        w = r["w"]
        wid = w.get("id")
        if wid in seen_wos:
            continue
        seen_wos.add(wid)
        if status and status != "All" and w.get("status") != status:
            continue
        w["department"] = r.get("d")
        w["contractor"] = r.get("k")
        w["complaint_ids"] = [x for x in (r.get("complaint_ids") or []) if x]
        w["investigation_id"] = r.get("inv_id") or w.get("investigation_id")
        w["investigation_title"] = r.get("inv_title")
        items.append(w)
    return items


def create_work_order(adapter: RelateAdapter, payload: WorkOrderCreate) -> Dict[str, Any]:
    wid = f"WO-2026-{uuid.uuid4().hex[:4].upper()}"
    now_iso = datetime.now(timezone.utc).isoformat()
    status = WorkOrderStatus.ASSIGNED.value if payload.contractor_id else WorkOrderStatus.OPEN.value

    adapter.execute(
        """
        CREATE (w:WorkOrder {
            id: $id,
            title: $title,
            description: $description,
            priority: $priority,
            status: $status,
            due_date: $due_date,
            created_at: $created_at,
            completed_at: null,
            repair_notes: $repair_notes,
            completion_summary: '',
            department_id: $department_id,
            contractor_id: $contractor_id,
            asset_id: $asset_id,
            investigation_id: $investigation_id,
            is_synthetic: false
        })
        """,
        {
            "id": wid,
            "title": payload.title.strip(),
            "description": payload.description.strip(),
            "priority": payload.priority.value,
            "status": status,
            "due_date": payload.due_date,
            "created_at": now_iso,
            "repair_notes": payload.repair_notes or "",
            "department_id": payload.department_id,
            "contractor_id": payload.contractor_id,
            "asset_id": payload.asset_id,
            "investigation_id": payload.investigation_id,
        },
        write=True,
    )

    adapter.execute(
        """
        MATCH (w:WorkOrder {id: $wid}), (d:Department {id: $did})
        MERGE (d)-[:ASSIGNED]->(w)
        """,
        {"wid": wid, "did": payload.department_id},
        write=True,
    )
    if payload.contractor_id:
        adapter.execute(
            """
            MATCH (w:WorkOrder {id: $wid}), (k:Contractor {id: $kid})
            MERGE (k)-[:CONTRACTED_FOR]->(w)
            """,
            {"wid": wid, "kid": payload.contractor_id},
            write=True,
        )
    if payload.investigation_id:
        adapter.execute(
            """
            MATCH (w:WorkOrder {id: $wid}), (inv:Investigation {id: $inv_id})
            MERGE (w)-[:LINKED_TO]->(inv)
            """,
            {"wid": wid, "inv_id": payload.investigation_id},
            write=True,
        )
    for cid in payload.complaint_ids:
        adapter.execute(
            """
            MATCH (w:WorkOrder {id: $wid}), (c:Complaint {id: $cid})
            MERGE (w)-[:RELATES_TO]->(c)
            """,
            {"wid": wid, "cid": cid},
            write=True,
        )

    wos = list_work_orders(adapter)
    return next((w for w in wos if w["id"] == wid), {})


def update_work_order(
    adapter: RelateAdapter, wo_id: str, payload: WorkOrderUpdate
) -> Optional[Dict[str, Any]]:
    rows = adapter.execute("MATCH (w:WorkOrder {id: $id}) RETURN w", {"id": wo_id})
    if not rows:
        return None
    existing = rows[0]["w"]

    updates = []
    params: Dict[str, Any] = {"id": wo_id}
    if payload.status is not None:
        updates.append("w.status = $status")
        params["status"] = payload.status.value
        if payload.status == WorkOrderStatus.COMPLETED:
            updates.append("w.completed_at = $completed_at")
            params["completed_at"] = datetime.now(timezone.utc).isoformat()
    if payload.priority is not None:
        updates.append("w.priority = $priority")
        params["priority"] = payload.priority.value
    if payload.due_date is not None:
        updates.append("w.due_date = $due_date")
        params["due_date"] = payload.due_date
    if payload.repair_notes is not None:
        updates.append("w.repair_notes = $repair_notes")
        params["repair_notes"] = payload.repair_notes
    if payload.completion_summary is not None:
        updates.append("w.completion_summary = $completion_summary")
        params["completion_summary"] = payload.completion_summary
    if payload.contractor_id is not None:
        updates.append("w.contractor_id = $contractor_id")
        params["contractor_id"] = payload.contractor_id

    if updates:
        adapter.execute(
            f"MATCH (w:WorkOrder {{id: $id}}) SET {', '.join(updates)}",
            params,
            write=True,
        )

    if payload.contractor_id:
        adapter.execute(
            """
            MATCH (w:WorkOrder {id: $wid})
            OPTIONAL MATCH (:Contractor)-[old:CONTRACTED_FOR]->(w)
            DELETE old
            WITH w
            MATCH (k:Contractor {id: $kid})
            MERGE (k)-[:CONTRACTED_FOR]->(w)
            """,
            {"wid": wo_id, "kid": payload.contractor_id},
            write=True,
        )

    # Preserve history: when a work order is completed and linked to an asset, create a RepairRecord
    if payload.status == WorkOrderStatus.COMPLETED and existing.get("asset_id"):
        rep_id = f"REP-{uuid.uuid4().hex[:5].upper()}"
        outcome = payload.repair_outcome or "Resolved"
        summary = payload.completion_summary or existing.get("title", "Work order completed")
        adapter.execute(
            """
            CREATE (r:RepairRecord {
                id: $rid,
                summary: $summary,
                repair_date: $rdate,
                outcome: $outcome,
                cost_inr: 85000,
                notes: $notes,
                is_synthetic: false
            })
            WITH r
            MATCH (a:PublicAsset {id: $aid})
            MERGE (r)-[:ADDRESSES]->(a)
            """,
            {
                "rid": rep_id,
                "summary": summary,
                "rdate": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
                "outcome": outcome,
                "notes": payload.repair_notes or existing.get("repair_notes", ""),
                "aid": existing["asset_id"],
            },
            write=True,
        )
        contractor_id = payload.contractor_id or existing.get("contractor_id")
        if contractor_id:
            adapter.execute(
                """
                MATCH (k:Contractor {id: $kid}), (r:RepairRecord {id: $rid})
                MERGE (k)-[:PERFORMED]->(r)
                """,
                {"kid": contractor_id, "rid": rep_id},
                write=True,
            )

    wos = list_work_orders(adapter)
    return next((w for w in wos if w["id"] == wo_id), None)


def get_analytics_report(adapter: RelateAdapter) -> Dict[str, Any]:
    summary = get_dashboard_summary(adapter)
    repairs = [
        {**r["rep"], "asset": r.get("a"), "contractor": r.get("k")}
        for r in adapter.execute(
            """
            MATCH (rep:RepairRecord)
            OPTIONAL MATCH (rep)-[:ADDRESSES]->(a:PublicAsset)
            OPTIONAL MATCH (k:Contractor)-[:PERFORMED]->(rep)
            RETURN rep, a, k ORDER BY rep.repair_date DESC
            """
        )
    ]
    outcome_counts: Dict[str, int] = defaultdict(int)
    for r in repairs:
        outcome_counts[r.get("outcome", "Unknown")] += 1

    investigations = list_investigations(adapter)

    # Recurring patterns per asset
    asset_recurrence = adapter.execute(
        """
        MATCH (a:PublicAsset)<-[:RELATED_TO]-(c:Complaint)
        OPTIONAL MATCH (rep:RepairRecord)-[:ADDRESSES]->(a)
        RETURN a.id AS asset_id, a.name AS asset_name, a.infrastructure_type AS infra_type,
               count(DISTINCT c) AS complaint_count,
               count(DISTINCT rep) AS repair_count
        ORDER BY complaint_count DESC
        """
    )

    return {
        "summary": summary["kpis"],
        "category_report": summary["by_category"],
        "neighbourhood_report": summary["by_neighbourhood"],
        "department_performance": summary["department_workload"],
        "repair_outcomes": [
            {"outcome": k, "count": v} for k, v in outcome_counts.items()
        ],
        "recurring_asset_analysis": asset_recurrence,
        "investigation_report": [
            {
                "id": inv["id"],
                "title": inv["title"],
                "priority_score": inv["priority_score"],
                "priority_level": inv["priority_level"],
                "confidence_score": inv["confidence_score"],
                "status": inv["status"],
                "related_complaints": inv.get("metrics", {}).get("related_complaints", 0),
                "affected_neighbourhoods": len(inv.get("affected_neighbourhoods", [])),
            }
            for inv in investigations
        ],
    }


def export_analytics_csv(adapter: RelateAdapter) -> str:
    rows = adapter.execute(
        """
        MATCH (c:Complaint)
        OPTIONAL MATCH (c)-[:RELATED_TO]->(a:PublicAsset)
        RETURN c, a.id AS asset_id, a.name AS asset_name
        ORDER BY c.reported_at DESC
        """
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "complaint_id",
            "title",
            "category",
            "severity",
            "status",
            "neighbourhood",
            "address",
            "latitude",
            "longitude",
            "reported_at",
            "resolved_at",
            "linked_asset_id",
            "linked_asset_name",
            "is_recurring",
        ]
    )
    seen_csv_cids = set()
    for r in rows:
        c = r["c"]
        cid = c.get("id")
        if cid in seen_csv_cids:
            continue
        seen_csv_cids.add(cid)
        writer.writerow(
            [
                c.get("id", ""),
                c.get("title", ""),
                c.get("category", ""),
                c.get("severity", ""),
                c.get("status", ""),
                c.get("neighbourhood", ""),
                c.get("address", ""),
                c.get("latitude", ""),
                c.get("longitude", ""),
                c.get("reported_at", ""),
                c.get("resolved_at", ""),
                r.get("asset_id", ""),
                r.get("asset_name", ""),
                c.get("is_recurring", False),
            ]
        )
    return buf.getvalue()


def get_reference_options(adapter: RelateAdapter) -> Dict[str, Any]:
    return {
        "neighbourhoods": [
            r["n"] for r in adapter.execute("MATCH (n:Neighbourhood) RETURN n ORDER BY n.name ASC")
        ],
        "departments": [
            r["d"] for r in adapter.execute("MATCH (d:Department) RETURN d ORDER BY d.name ASC")
        ],
        "contractors": [
            r["k"] for r in adapter.execute("MATCH (k:Contractor) RETURN k ORDER BY k.name ASC")
        ],
        "assets": [
            r["a"] for r in adapter.execute("MATCH (a:PublicAsset) RETURN a ORDER BY a.name ASC")
        ],
    }
