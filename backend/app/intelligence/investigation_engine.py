import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from ..core.config import settings
from ..core.logging import logger
from ..database.relate_adapter import RelateAdapter
from .scoring import calculate_confidence_assessment, calculate_priority_score


def _infer_hypothesis_label(
    primary_asset: Optional[Dict[str, Any]],
    complaints: List[Dict[str, Any]],
    failed_repairs: List[Dict[str, Any]],
) -> Dict[str, Any]:
    categories = {}
    for c in complaints:
        cat = c.get("category", "Other")
        categories[cat] = categories.get(cat, 0) + 1
    top_cat = max(categories, key=categories.get) if categories else "Infrastructure Issue"

    if primary_asset:
        asset_name = primary_asset.get("name", primary_asset["id"])
        infra_type = primary_asset.get("infrastructure_type", "Infrastructure Asset")
        installed_year = primary_asset.get("installed_year")
        condition = primary_asset.get("condition", "Unknown")

        if "water" in infra_type.lower() or "pipe" in asset_name.lower():
            cause = f"Possible aging/damaged underground water main ({asset_name}) causing cross-neighbourhood leakage, pressure drops, and road sub-base saturation"
            if failed_repairs:
                cause += f" following {len(failed_repairs)} unsuccessful or temporary patch repairs"
        elif "road" in infra_type.lower() or "arterial" in asset_name.lower():
            cause = f"Possible sub-base structural fatigue along {asset_name} compounded by repeated surface patching without sub-surface drainage stabilization"
        elif "drain" in infra_type.lower() or "culvert" in asset_name.lower():
            cause = f"Possible hydraulic bottleneck or structural obstruction in {asset_name} triggering recurring stormwater/sewage backflow"
        else:
            cause = f"Possible shared fault on {asset_name} ({infra_type}, condition: {condition})"
            if installed_year:
                cause += f" installed in {installed_year}"

        return {
            "suspected_cause": cause,
            "title": f"Investigation: {asset_name} ({top_cat} Cluster)",
        }

    # Honest fallback when no shared asset exists in graph
    nb_set = sorted({c.get("neighbourhood") for c in complaints if c.get("neighbourhood")})
    nb_label = ", ".join(nb_set[:3]) if nb_set else "Unassigned Area"
    return {
        "suspected_cause": (
            f"Unconfirmed spatial cluster of {len(complaints)} {top_cat.lower()} complaints "
            f"across {nb_label}. No single shared public asset is currently confirmed in Relate."
        ),
        "title": f"Investigation: {top_cat} Cluster — {nb_label}",
    }


def _build_recommendations(
    primary_asset: Optional[Dict[str, Any]],
    complaints: List[Dict[str, Any]],
    repairs: List[Dict[str, Any]],
    departments: List[Dict[str, Any]],
    work_orders: List[Dict[str, Any]],
    priority_level: str,
) -> List[Dict[str, Any]]:
    recs: List[Dict[str, Any]] = []
    dept_name = departments[0]["name"] if departments else "Municipal Engineering Coordination Cell"
    dept_id = departments[0]["id"] if departments else None
    complaint_ids = [c["id"] for c in complaints[:12]]
    failed_repairs = [r for r in repairs if r.get("outcome") in ("Failed", "Temporary Patch", "Partial")]

    if primary_asset:
        infra = (primary_asset.get("infrastructure_type") or "").lower()
        asset_name = primary_asset.get("name")
        if "water" in infra:
            recs.append(
                {
                    "action": f"Conduct acoustic leak detection & pressure step-test on {asset_name}",
                    "reason": f"{len(complaints)} linked complaints report leakage, seepage, or adjacent road subsidence near this corridor.",
                    "supporting_evidence": f"Asset {primary_asset['id']} ({primary_asset.get('condition')} condition, installed {primary_asset.get('installed_year')}) linked to {len(complaints)} incidents.",
                    "related_complaints": complaint_ids,
                    "suggested_department": dept_name,
                    "suggested_department_id": dept_id,
                    "priority": priority_level,
                    "verification_required": "Physical valve isolation pressure log & acoustic sensor readout before excavation.",
                }
            )
            if any(c.get("category") == "Water contamination" for c in complaints):
                recs.append(
                    {
                        "action": "Collect potable water quality & turbidity samples across affected feeder junctions",
                        "reason": "Water contamination complaints co-occur along the same pipeline corridor, indicating possible negative-pressure cross-infiltration.",
                        "supporting_evidence": "Co-located water leakage and contamination reports in Relate graph.",
                        "related_complaints": [c["id"] for c in complaints if c.get("category") == "Water contamination"],
                        "suggested_department": "Public Health & Water Quality Lab",
                        "suggested_department_id": dept_id,
                        "priority": "Critical",
                        "verification_required": "Chlorine residual, E. coli, and turbidity laboratory test report.",
                    }
                )
        elif "road" in infra:
            recs.append(
                {
                    "action": f"Perform core-cut sub-base & moisture ingress inspection along {asset_name}",
                    "reason": "Surface patching has repeatedly failed, suggesting sub-grade saturation or utility trench settlement.",
                    "supporting_evidence": f"{len(failed_repairs)} prior Temporary Patch / Failed repairs recorded on {primary_asset['id']}.",
                    "related_complaints": complaint_ids,
                    "suggested_department": dept_name,
                    "suggested_department_id": dept_id,
                    "priority": priority_level,
                    "verification_required": "Core density test and subsurface moisture check before resurfacing.",
                }
            )
        elif "drain" in infra:
            recs.append(
                {
                    "action": f"Run CCTV / sonar flow inspection inside {asset_name} culvert chambers",
                    "reason": "Recurring overflow spans multiple adjacent streets despite surface drain clearing.",
                    "supporting_evidence": f"{len(complaints)} drainage overflow incidents clustered within radius of {asset_name}.",
                    "related_complaints": complaint_ids,
                    "suggested_department": dept_name,
                    "suggested_department_id": dept_id,
                    "priority": priority_level,
                    "verification_required": "CCTV blockage survey and cross-section flow capacity audit.",
                }
            )
        else:
            recs.append(
                {
                    "action": f"Schedule physical field engineering inspection of {asset_name}",
                    "reason": "Multiple complaints point to this shared civic asset.",
                    "supporting_evidence": f"{len(complaints)} linked complaints.",
                    "related_complaints": complaint_ids,
                    "suggested_department": dept_name,
                    "suggested_department_id": dept_id,
                    "priority": priority_level,
                    "verification_required": "On-site asset condition verification form.",
                }
            )

    if failed_repairs:
        contractors = sorted({r["contractor"]["name"] for r in failed_repairs if r.get("contractor")})
        recs.append(
            {
                "action": "Audit prior repair quality & contractor warranty compliance",
                "reason": f"{len(failed_repairs)} previous repair attempt(s) resulted in Failed or Temporary Patch outcomes without eliminating complaints.",
                "supporting_evidence": f"Repair records: {', '.join(r['id'] for r in failed_repairs[:5])}" + (f" (Contractors: {', '.join(contractors)})" if contractors else ""),
                "related_complaints": complaint_ids,
                "suggested_department": "Municipal Quality Assurance & Audit Cell",
                "suggested_department_id": dept_id,
                "priority": "High",
                "verification_required": "Review completion certificates, material test logs, and defect liability terms.",
            }
        )

    open_wos = [w for w in work_orders if w.get("status") not in ("Completed",)]
    if open_wos:
        recs.append(
            {
                "action": f"Consolidate and review {len(open_wos)} open/in-progress work order(s) under unified root-cause scope",
                "reason": "Fragmented ticket-by-ticket repairs risk duplicating excavation if the underlying asset issue is shared.",
                "supporting_evidence": f"Open work orders: {', '.join(w['id'] for w in open_wos[:5])}",
                "related_complaints": complaint_ids,
                "suggested_department": dept_name,
                "suggested_department_id": dept_id,
                "priority": "Medium",
                "verification_required": "Department coordinator sign-off on consolidated repair plan.",
            }
        )

    if not primary_asset:
        recs.append(
            {
                "action": "Perform GIS asset mapping & field survey to identify uncatalogued underground infrastructure",
                "reason": "Clustered complaints do not match a catalogued asset in Relate.",
                "supporting_evidence": f"{len(complaints)} spatially grouped complaints without confirmed shared asset linkage.",
                "related_complaints": complaint_ids,
                "suggested_department": dept_name,
                "suggested_department_id": dept_id,
                "priority": priority_level,
                "verification_required": "GPS survey and municipal GIS asset registry update.",
            }
        )

    return recs


def run_investigation(
    adapter: RelateAdapter,
    complaint_id: Optional[str] = None,
    neighbourhood: Optional[str] = None,
    complaint_ids: Optional[List[str]] = None,
    radius_meters: Optional[float] = None,
    custom_title: Optional[str] = None,
    persist: bool = True,
    fixed_investigation_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Executes multi-hop Relate graph traversal to discover connected complaints,
    shared infrastructure assets, repair histories, departments, contractors,
    and work orders, then produces an explainable root-cause investigation.
    """
    radius = radius_meters or settings.nearby_radius_meters
    seed_complaints: List[Dict[str, Any]] = []

    if complaint_ids:
        rows = adapter.execute(
            "MATCH (c:Complaint) WHERE c.id IN $ids RETURN c",
            {"ids": complaint_ids},
        )
        seed_complaints = [r["c"] for r in rows]
        trigger_type = "Selected Complaint Group"
    elif complaint_id:
        rows = adapter.execute(
            "MATCH (c:Complaint {id: $cid}) RETURN c",
            {"cid": complaint_id},
        )
        seed_complaints = [r["c"] for r in rows]
        trigger_type = f"Complaint {complaint_id}"
    elif neighbourhood:
        rows = adapter.execute(
            "MATCH (c:Complaint) WHERE toLower(c.neighbourhood) = toLower($nb) RETURN c",
            {"nb": neighbourhood},
        )
        seed_complaints = [r["c"] for r in rows]
        trigger_type = f"Neighbourhood: {neighbourhood}"
    else:
        raise ValueError("Provide complaint_id, neighbourhood, or complaint_ids to run an investigation.")

    if not seed_complaints:
        raise LookupError("No matching complaints found in Relate for the specified investigation target.")

    # Step 1: Collect directly linked assets from seed complaints via Relate
    seed_ids = [c["id"] for c in seed_complaints]
    asset_links = adapter.execute(
        """
        MATCH (c:Complaint)-[r:RELATED_TO]->(a:PublicAsset)
        WHERE c.id IN $ids
        RETURN c.id AS cid, a, r
        """,
        {"ids": seed_ids},
    )
    asset_score_map: Dict[str, int] = {}
    asset_objs: Dict[str, Dict[str, Any]] = {}
    complaint_to_asset: Dict[str, str] = {}
    for row in asset_links:
        aid = row["a"]["id"]
        asset_objs[aid] = row["a"]
        asset_score_map[aid] = asset_score_map.get(aid, 0) + 3
        complaint_to_asset[row["cid"]] = aid

    # Step 2: Find nearby complaints & nearby assets using Relate spatial point.distance()
    discovered_complaints: Dict[str, Dict[str, Any]] = {c["id"]: dict(c) for c in seed_complaints}
    for sc in seed_complaints:
        if sc.get("latitude") is not None and sc.get("longitude") is not None:
            nearby = adapter.find_nearby_complaints(
                sc["latitude"], sc["longitude"], radius, exclude_id=sc["id"]
            )
            for nb_comp in nearby:
                # Group nearby complaints that share category or infrastructure affinity
                if nb_comp["id"] not in discovered_complaints:
                    same_cat = nb_comp.get("category") == sc.get("category")
                    water_road_affinity = {sc.get("category"), nb_comp.get("category")}.issubset(
                        {"Water leakage", "Water contamination", "Road damage"}
                    )
                    if same_cat or water_road_affinity:
                        discovered_complaints[nb_comp["id"]] = nb_comp

            nearby_assets = adapter.find_nearby_assets(sc["latitude"], sc["longitude"], radius_meters=max(radius, 800.0))
            for na in nearby_assets:
                aid = na["id"]
                asset_objs[aid] = na
                asset_score_map[aid] = asset_score_map.get(aid, 0) + 1

    # Step 3: Expand through any shared asset in Relate to catch cross-neighbourhood complaints!
    primary_asset_id: Optional[str] = None
    if asset_score_map:
        primary_asset_id = max(asset_score_map, key=asset_score_map.get)
        ecosystem = adapter.get_asset_ecosystem(primary_asset_id)
        for ac in ecosystem["complaints"]:
            if ac["id"] not in discovered_complaints:
                discovered_complaints[ac["id"]] = ac
            complaint_to_asset[ac["id"]] = primary_asset_id
    else:
        ecosystem = {"asset": None, "infrastructure": None, "repairs": [], "departments": [], "work_orders": []}

    # Also ensure every discovered complaint's direct asset link is noted
    all_cids = list(discovered_complaints.keys())
    all_asset_links = adapter.execute(
        """
        MATCH (c:Complaint)-[:RELATED_TO]->(a:PublicAsset)
        WHERE c.id IN $ids
        RETURN c.id AS cid, a
        """,
        {"ids": all_cids},
    )
    for row in all_asset_links:
        complaint_to_asset[row["cid"]] = row["a"]["id"]
        asset_objs[row["a"]["id"]] = row["a"]

    complaints_list = list(discovered_complaints.values())
    for c in complaints_list:
        c["linked_asset_id"] = complaint_to_asset.get(c["id"])

    complaints_list.sort(key=lambda x: x.get("reported_at", ""), reverse=True)

    # Step 4: Examine connected infrastructure, repairs, contractors, departments, work orders
    connected_assets = list(asset_objs.values())
    primary_asset = asset_objs.get(primary_asset_id) if primary_asset_id else None
    repairs = ecosystem.get("repairs", [])
    departments = ecosystem.get("departments", [])
    work_orders = ecosystem.get("work_orders", [])

    # Fetch any work orders linked directly to the discovered complaints
    if not work_orders and all_cids:
        wo_rows = adapter.execute(
            """
            MATCH (w:WorkOrder)-[:RELATES_TO]->(c:Complaint)
            WHERE c.id IN $ids
            OPTIONAL MATCH (d:Department)-[:ASSIGNED]->(w)
            OPTIONAL MATCH (k:Contractor)-[:CONTRACTED_FOR]->(w)
            RETURN DISTINCT w, d, k
            """,
            {"ids": all_cids},
        )
        work_orders = [{**r["w"], "department": r.get("d"), "contractor": r.get("k")} for r in wo_rows]

    if not departments and all_cids:
        dept_rows = adapter.execute(
            """
            MATCH (c:Complaint)-[:RELATED_TO]->(a:PublicAsset)-[:MAINTAINED_BY]->(d:Department)
            WHERE c.id IN $ids
            RETURN DISTINCT d
            """,
            {"ids": all_cids},
        )
        departments = [r["d"] for r in dept_rows if r.get("d")]

    # Add departments from work orders too
    seen_dept_ids = {d["id"] for d in departments if d}
    for w in work_orders:
        d = w.get("department")
        if d and d.get("id") and d["id"] not in seen_dept_ids:
            seen_dept_ids.add(d["id"])
            departments.append(d)

    affected_neighbourhoods = sorted(
        {c["neighbourhood"] for c in complaints_list if c.get("neighbourhood")}
    )

    recurring_complaints = [
        c
        for c in complaints_list
        if c.get("status") == "Reopened"
        or c.get("is_recurring") is True
        or "recurring" in (c.get("description") or "").lower()
        or "repeated" in (c.get("description") or "").lower()
        or "again" in (c.get("description") or "").lower()
    ]
    # If >= 3 complaints share the exact same asset or neighbourhood+category, count recurrence
    recurring_count = max(len(recurring_complaints), max(0, len(complaints_list) - 2) if primary_asset else 0)

    failed_repairs = [
        r for r in repairs if r.get("outcome") in ("Failed", "Temporary Patch", "Partial")
    ]
    missing_location_count = sum(
        1 for c in complaints_list if c.get("latitude") is None or c.get("longitude") is None
    )
    missing_asset_count = sum(1 for c in complaints_list if not c.get("linked_asset_id"))

    verified_inspection = any(
        w.get("status") == "Completed" and "verified" in (w.get("completion_summary") or "").lower()
        for w in work_orders
    )

    priority_score, priority_level, priority_breakdown = calculate_priority_score(
        complaints=complaints_list,
        affected_neighbourhoods=affected_neighbourhoods,
        recurring_count=recurring_count,
        failed_repair_count=len(failed_repairs),
    )

    confidence_score, confidence_level, confidence_explanation = calculate_confidence_assessment(
        complaints=complaints_list,
        suspected_assets=[primary_asset] if primary_asset else [],
        failed_repair_count=len(failed_repairs),
        missing_location_count=missing_location_count,
        verified_inspection_exists=verified_inspection,
    )

    hypothesis_meta = _infer_hypothesis_label(primary_asset, complaints_list, failed_repairs)
    inv_title = custom_title or hypothesis_meta["title"]

    missing_info: List[str] = []
    if not verified_inspection:
        missing_info.append("Physical field inspection / diagnostic sensor reading has not yet confirmed the underground fault.")
    if missing_location_count > 0:
        missing_info.append(f"{missing_location_count} complaint(s) lack exact GPS coordinates; spatial distance could not be verified for those records.")
    if missing_asset_count > 0:
        missing_info.append(f"{missing_asset_count} complaint(s) are not yet directly linked to a catalogued public asset.")
    if not repairs and primary_asset:
        missing_info.append(f"No historical repair records found on {primary_asset['name']} to evaluate prior intervention outcomes.")

    evidence_summary = [
        {
            "type": "Confirmed Graph Fact",
            "statement": f"{len(complaints_list)} complaints across {len(affected_neighbourhoods)} neighbourhood(s) ({', '.join(affected_neighbourhoods) or 'Unspecified'}) are connected in Relate.",
        },
    ]
    if primary_asset:
        evidence_summary.append(
            {
                "type": "Inferred Asset Linkage",
                "statement": f"Asset {primary_asset['name']} ({primary_asset['id']}, {primary_asset.get('infrastructure_type')}) is linked to {sum(1 for c in complaints_list if c.get('linked_asset_id') == primary_asset['id'])} of these complaints.",
            }
        )
    if failed_repairs:
        evidence_summary.append(
            {
                "type": "Confirmed Maintenance History",
                "statement": f"{len(failed_repairs)} prior repair record(s) on the suspected asset ended as 'Failed' or 'Temporary Patch'.",
            }
        )
    if departments:
        evidence_summary.append(
            {
                "type": "Departmental Overlap",
                "statement": f"{len(departments)} municipal department(s) ({', '.join(d['name'] for d in departments)}) are responsible for the connected assets/work orders.",
            }
        )

    recommendations = _build_recommendations(
        primary_asset=primary_asset,
        complaints=complaints_list,
        repairs=repairs,
        departments=departments,
        work_orders=work_orders,
        priority_level=priority_level,
    )

    now_iso = datetime.now(timezone.utc).isoformat()
    inv_id = fixed_investigation_id or f"INV-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:4].upper()}"

    inv_record = {
        "id": inv_id,
        "title": inv_title,
        "suspected_cause": hypothesis_meta["suspected_cause"],
        "status": "Verified" if verified_inspection else "Active",
        "confidence_score": confidence_score,
        "confidence_level": confidence_level,
        "confidence_explanation": confidence_explanation,
        "priority_score": priority_score,
        "priority_level": priority_level,
        "priority_breakdown": priority_breakdown,
        "trigger_type": trigger_type,
        "primary_asset_id": primary_asset["id"] if primary_asset else None,
        "affected_neighbourhoods": affected_neighbourhoods,
        "metrics": {
            "related_complaints": len(complaints_list),
            "affected_neighbourhoods": len(affected_neighbourhoods),
            "suspected_assets": 1 if primary_asset else 0,
            "previous_repairs": len(repairs),
            "failed_repairs": len(failed_repairs),
            "recurring_incidents": recurring_count,
            "departments_involved": len(departments),
            "work_orders": len(work_orders),
        },
        "evidence_summary": evidence_summary,
        "missing_information": missing_info,
        "recommendations": recommendations,
        "created_at": now_iso,
        "updated_at": now_iso,
        "is_synthetic": True,
    }

    if persist:
        adapter.execute(
            """
            MERGE (inv:Investigation {id: $id})
            SET inv.title = $title,
                inv.suspected_cause = $suspected_cause,
                inv.status = $status,
                inv.confidence_score = $confidence_score,
                inv.confidence_level = $confidence_level,
                inv.confidence_explanation = $confidence_explanation,
                inv.priority_score = $priority_score,
                inv.priority_level = $priority_level,
                inv.priority_breakdown = $priority_breakdown,
                inv.trigger_type = $trigger_type,
                inv.primary_asset_id = $primary_asset_id,
                inv.affected_neighbourhoods = $affected_neighbourhoods,
                inv.metrics = $metrics,
                inv.evidence_summary = $evidence_summary,
                inv.missing_information = $missing_information,
                inv.recommendations = $recommendations,
                inv.created_at = COALESCE(inv.created_at, $created_at),
                inv.updated_at = $updated_at,
                inv.is_synthetic = true
            """,
            {
                "id": inv_id,
                "title": inv_record["title"],
                "suspected_cause": inv_record["suspected_cause"],
                "status": inv_record["status"],
                "confidence_score": confidence_score,
                "confidence_level": confidence_level,
                "confidence_explanation": confidence_explanation,
                "priority_score": priority_score,
                "priority_level": priority_level,
                "priority_breakdown": json.dumps(priority_breakdown),
                "trigger_type": trigger_type,
                "primary_asset_id": inv_record["primary_asset_id"],
                "affected_neighbourhoods": json.dumps(affected_neighbourhoods),
                "metrics": json.dumps(inv_record["metrics"]),
                "evidence_summary": json.dumps(evidence_summary),
                "missing_information": json.dumps(missing_info),
                "recommendations": json.dumps(recommendations),
                "created_at": now_iso,
                "updated_at": now_iso,
            },
            write=True,
        )

        # Link Investigation -> INCLUDES -> Complaint
        for cid in all_cids:
            adapter.execute(
                """
                MATCH (inv:Investigation {id: $inv_id}), (c:Complaint {id: $cid})
                MERGE (inv)-[:INCLUDES]->(c)
                """,
                {"inv_id": inv_id, "cid": cid},
                write=True,
            )

        # Link Investigation -> SUSPECTS -> PublicAsset
        if primary_asset:
            adapter.execute(
                """
                MATCH (inv:Investigation {id: $inv_id}), (a:PublicAsset {id: $aid})
                MERGE (inv)-[s:SUSPECTS]->(a)
                SET s.reason = $reason, s.confidence = $conf
                """,
                {
                    "inv_id": inv_id,
                    "aid": primary_asset["id"],
                    "reason": hypothesis_meta["suspected_cause"],
                    "conf": confidence_score,
                },
                write=True,
            )
        logger.info("Persisted investigation %s with %d complaints", inv_id, len(complaints_list))

    # Return hydrated response
    inv_record["complaints"] = complaints_list
    inv_record["connected_assets"] = connected_assets
    inv_record["primary_asset"] = primary_asset
    inv_record["infrastructure"] = ecosystem.get("infrastructure")
    inv_record["repair_records"] = repairs
    inv_record["departments"] = departments
    inv_record["work_orders"] = work_orders
    return inv_record
