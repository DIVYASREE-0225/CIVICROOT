from datetime import datetime, timezone
from typing import Any, Dict, List, Tuple


PRIORITY_WEIGHTS = {
    "complaint_volume_max": 25.0,
    "complaint_volume_per_item": 2.0,
    "neighbourhood_spread_max": 15.0,
    "neighbourhood_spread_per_item": 3.0,
    "severity_max": 20.0,
    "recurrence_max": 15.0,
    "recurrence_per_item": 2.5,
    "failed_repairs_max": 15.0,
    "failed_repairs_per_item": 5.0,
    "unresolved_and_safety_max": 10.0,
}

SEVERITY_VALUES = {
    "Critical": 20.0,
    "High": 15.0,
    "Medium": 9.0,
    "Low": 4.0,
}


def _parse_iso(dt_str: str | None) -> datetime | None:
    if not dt_str:
        return None
    try:
        cleaned = dt_str.replace("Z", "+00:00")
        parsed = datetime.fromisoformat(cleaned)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed
    except Exception:
        return None


def calculate_priority_score(
    complaints: List[Dict[str, Any]],
    affected_neighbourhoods: List[str],
    recurring_count: int,
    failed_repair_count: int,
    reference_now: datetime | None = None,
) -> Tuple[float, str, List[Dict[str, Any]]]:
    """
    Transparent, deterministic priority formula (0-100).
    Note: This operational triage score is NOT an engineering safety certification.
    """
    now = reference_now or datetime.now(timezone.utc)
    count = len(complaints)
    nb_count = len(affected_neighbourhoods)

    volume_pts = min(
        PRIORITY_WEIGHTS["complaint_volume_max"],
        count * PRIORITY_WEIGHTS["complaint_volume_per_item"],
    )
    spread_pts = min(
        PRIORITY_WEIGHTS["neighbourhood_spread_max"],
        nb_count * PRIORITY_WEIGHTS["neighbourhood_spread_per_item"],
    )

    if count > 0:
        sev_avg = sum(SEVERITY_VALUES.get(c.get("severity", "Medium"), 9.0) for c in complaints) / count
        critical_bonus = min(4.0, sum(1 for c in complaints if c.get("severity") == "Critical") * 1.0)
        severity_pts = min(PRIORITY_WEIGHTS["severity_max"], round(sev_avg + critical_bonus, 1))
    else:
        severity_pts = 0.0

    recurrence_pts = min(
        PRIORITY_WEIGHTS["recurrence_max"],
        recurring_count * PRIORITY_WEIGHTS["recurrence_per_item"],
    )
    failed_pts = min(
        PRIORITY_WEIGHTS["failed_repairs_max"],
        failed_repair_count * PRIORITY_WEIGHTS["failed_repairs_per_item"],
    )

    unresolved = [c for c in complaints if c.get("status") != "Resolved"]
    safety_categories = {"Water contamination", "Water leakage", "Road damage", "Drainage overflow"}
    safety_hits = sum(1 for c in unresolved if c.get("category") in safety_categories)
    oldest_days = 0.0
    for c in unresolved:
        dt = _parse_iso(c.get("reported_at"))
        if dt:
            days = max(0.0, (now - dt).total_seconds() / 86400.0)
            oldest_days = max(oldest_days, days)
    age_component = min(5.0, oldest_days / 6.0)
    safety_component = min(5.0, safety_hits * 0.8)
    unresolved_safety_pts = min(
        PRIORITY_WEIGHTS["unresolved_and_safety_max"],
        round(age_component + safety_component, 1),
    )

    total = round(
        min(
            100.0,
            volume_pts + spread_pts + severity_pts + recurrence_pts + failed_pts + unresolved_safety_pts,
        ),
        1,
    )

    if total >= 75:
        level = "Critical"
    elif total >= 55:
        level = "High"
    elif total >= 35:
        level = "Medium"
    else:
        level = "Low"

    breakdown = [
        {
            "factor": "Related Complaint Volume",
            "score": round(volume_pts, 1),
            "max_score": PRIORITY_WEIGHTS["complaint_volume_max"],
            "detail": f"{count} connected complaints (2.0 pts each, capped at 25)",
        },
        {
            "factor": "Geographic Neighbourhood Spread",
            "score": round(spread_pts, 1),
            "max_score": PRIORITY_WEIGHTS["neighbourhood_spread_max"],
            "detail": f"{nb_count} affected neighbourhoods (3.0 pts each, capped at 15)",
        },
        {
            "factor": "Reported Severity Profile",
            "score": round(severity_pts, 1),
            "max_score": PRIORITY_WEIGHTS["severity_max"],
            "detail": "Weighted average of Critical/High/Medium/Low complaint severities",
        },
        {
            "factor": "Recurrence & Reopened Incidents",
            "score": round(recurrence_pts, 1),
            "max_score": PRIORITY_WEIGHTS["recurrence_max"],
            "detail": f"{recurring_count} recurring or reopened complaints (2.5 pts each, capped at 15)",
        },
        {
            "factor": "Prior Unsuccessful Repairs",
            "score": round(failed_pts, 1),
            "max_score": PRIORITY_WEIGHTS["failed_repairs_max"],
            "detail": f"{failed_repair_count} failed or temporary patch repair records (5.0 pts each, capped at 15)",
        },
        {
            "factor": "Unresolved Age & Public Safety Exposure",
            "score": round(unresolved_safety_pts, 1),
            "max_score": PRIORITY_WEIGHTS["unresolved_and_safety_max"],
            "detail": f"{len(unresolved)} unresolved complaints; max age {round(oldest_days)} days",
        },
    ]
    return total, level, breakdown


def calculate_confidence_assessment(
    complaints: List[Dict[str, Any]],
    suspected_assets: List[Dict[str, Any]],
    failed_repair_count: int,
    missing_location_count: int,
    verified_inspection_exists: bool = False,
) -> Tuple[float, str, str]:
    """
    Transparent heuristic evidence-alignment score (0.10 to 0.95).
    Explicitly NOT a statistical probability of causation.
    """
    if verified_inspection_exists:
        return (
            0.92,
            "Confirmed by Field Verification",
            "A completed maintenance work order / field inspection directly confirmed the shared infrastructure fault.",
        )

    score = 0.20
    reasons = ["Base score 0.20 for initial multi-complaint grouping"]

    linked_to_asset = sum(1 for c in complaints if c.get("linked_asset_id"))
    if suspected_assets and linked_to_asset >= 2:
        add = min(0.28, linked_to_asset * 0.04)
        score += add
        reasons.append(f"+{add:.2f} because {linked_to_asset} complaints map to shared infrastructure assets")

    if failed_repair_count > 0:
        add = min(0.22, failed_repair_count * 0.07)
        score += add
        reasons.append(f"+{add:.2f} from {failed_repair_count} prior unsuccessful or temporary repair records")

    if len(complaints) >= 5:
        score += 0.12
        reasons.append(f"+0.12 for consistent cluster density ({len(complaints)} incidents)")
    elif len(complaints) >= 2:
        score += 0.06
        reasons.append(f"+0.06 for {len(complaints)} clustered incidents")

    if missing_location_count > 0:
        penalty = min(0.18, missing_location_count * 0.05)
        score -= penalty
        reasons.append(f"-{penalty:.2f} penalty due to {missing_location_count} complaint(s) lacking precise coordinates or asset links")

    score = round(max(0.12, min(0.86, score)), 2)

    if score >= 0.72:
        level = "Strong Hypothesis (Unverified)"
    elif score >= 0.48:
        level = "Moderate Hypothesis (Unverified)"
    else:
        level = "Preliminary Hypothesis (Insufficient Evidence)"

    explanation = (
        "Heuristic structural alignment score (not a statistical probability): "
        + "; ".join(reasons)
        + ". Field verification is still required to confirm physical causation."
    )
    return score, level, explanation
