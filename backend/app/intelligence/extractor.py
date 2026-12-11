import re
from typing import Any, Dict, List, Optional
from ..database.relate_adapter import RelateAdapter
from ..schemas.models import ComplaintCategory, ComplaintSeverity

NEIGHBOURHOOD_ALIASES = {
    "banjara hills": "Banjara Hills",
    "jubilee hills": "Jubilee Hills",
    "madhapur": "Madhapur",
    "kukatpally": "Kukatpally",
    "gachibowli": "Gachibowli",
    "secunderabad": "Secunderabad East",
    "secunderabad east": "Secunderabad East",
    "green park": "Green Park",
    "hitech city": "Madhapur",
}

CATEGORY_RULES = [
    (
        ComplaintCategory.WATER_CONTAMINATION,
        "Potable Water Distribution Line",
        ["contaminated", "murky", "foul smell", "dirty water", "sewage mixed", "turbid", "discolored water", "yellow water", "odor in tap"],
    ),
    (
        ComplaintCategory.WATER_LEAKAGE,
        "Underground Water Pipeline",
        ["water leak", "leaking", "leakage", "burst pipe", "pipeline", "water main", "seepage", "oozing water", "valve leak", "pressure drop", "low pressure"],
    ),
    (
        ComplaintCategory.DRAINAGE_OVERFLOW,
        "Stormwater & Sewer Drainage Network",
        ["drain", "drainage", "manhole", "sewer", "overflow", "waterlogging", "flooding", "culvert", "stagnant", "clogged", "gutter"],
    ),
    (
        ComplaintCategory.ROAD_DAMAGE,
        "Road Carriageway & Sub-Base",
        ["pothole", "road damage", "crater", "asphalt", "caved in", "subsidence", "sinking road", "road crack", "broken road", "shoulder erosion"],
    ),
    (
        ComplaintCategory.STREETLIGHT_FAILURE,
        "Street Lighting & Electrical Feeder",
        ["streetlight", "street light", "lamp post", "pole light", "dark street", "flickering light", "feeder pillar", "led pole"],
    ),
    (
        ComplaintCategory.WASTE_COLLECTION,
        "Solid Waste Collection Route",
        ["garbage", "waste", "trash", "bin overflow", "dumping", "uncollected", "sanitation", "compactor"],
    ),
    (
        ComplaintCategory.PUBLIC_INFRASTRUCTURE,
        "Civic Public Facility",
        ["footpath", "sidewalk", "bus shelter", "park", "railing", "bridge", "public toilet", "transformer"],
    ),
]

CRITICAL_TERMS = ["burst", "collapse", "caved in", "sewage mixed", "contaminated", "flooding", "electric shock", "emergency", "hospital", "school"]
HIGH_TERMS = ["continuously", "three days", "days", "severe", "major", "overflowing", "deep pothole", "repeatedly", "broken", "pressure drop"]
LOW_TERMS = ["minor", "flickering", "small", "cosmetic", "delayed"]

ASSET_KEYWORD_HINTS = {
    "pipeline": "Water Pipeline",
    "water main": "Trunk Water Main",
    "valve": "Distribution Valve",
    "culvert": "Box Culvert",
    "manhole": "Sewer Manhole",
    "drain": "Stormwater Drain",
    "sub-base": "Road Sub-Base",
    "feeder": "Streetlight Feeder",
    "transformer": "Distribution Transformer",
}


def extract_complaint_intelligence(
    adapter: RelateAdapter,
    description: str,
    title: str = "",
    neighbourhood_hint: Optional[str] = None,
    address_hint: Optional[str] = None,
) -> Dict[str, Any]:
    text = f"{title} {description} {address_hint or ''}".lower()

    # 1. Category & infrastructure detection
    best_cat = ComplaintCategory.OTHER
    best_infra = "General Municipal Infrastructure"
    matched_keywords: List[str] = []
    best_hits = 0

    for cat, infra, terms in CATEGORY_RULES:
        hits = [t for t in terms if t in text]
        if len(hits) > best_hits:
            best_hits = len(hits)
            best_cat = cat
            best_infra = infra
            matched_keywords = hits
        elif len(hits) > 0 and best_hits > 0:
            matched_keywords.extend(hits)

    # Deduplicate keywords and enrich with canonical infrastructure terms
    seen_kw = set()
    keywords = []
    for kw in matched_keywords:
        if kw not in seen_kw:
            seen_kw.add(kw)
            keywords.append(kw)

    if best_cat == ComplaintCategory.WATER_LEAKAGE:
        for canonical in ("leakage", "pipeline"):
            if canonical not in seen_kw:
                seen_kw.add(canonical)
                keywords.append(canonical)
    elif best_cat == ComplaintCategory.DRAINAGE_OVERFLOW:
        for canonical in ("drainage", "overflow"):
            if canonical not in seen_kw:
                seen_kw.add(canonical)
                keywords.append(canonical)
    elif best_cat == ComplaintCategory.ROAD_DAMAGE:
        for canonical in ("pothole", "road surface"):
            if canonical not in seen_kw:
                seen_kw.add(canonical)
                keywords.append(canonical)

    # Extract additional domain nouns
    for extra in ["main road", "junction", "cross", "lane", "sector", "phase", "tank", "pump"]:
        if extra in text and extra not in seen_kw:
            seen_kw.add(extra)
            keywords.append(extra)

    # 2. Neighbourhood detection
    detected_nb = neighbourhood_hint.strip() if neighbourhood_hint else None
    if not detected_nb:
        for alias, canonical in NEIGHBOURHOOD_ALIASES.items():
            if alias in text:
                detected_nb = canonical
                break

    # 3. Location snippet detection
    detected_location = address_hint.strip() if address_hint else None
    if not detected_location:
        loc_match = re.search(
            r"(?:near|at|along|in|opposite)\s+([A-Za-z0-9\s\-]{4,45})",
            f"{title} {description}",
            flags=re.IGNORECASE,
        )
        if loc_match:
            detected_location = loc_match.group(1).strip(" .,")

    # 4. Severity indicators
    severity_indicators: List[str] = []
    suggested_severity = ComplaintSeverity.MEDIUM
    crit_hits = [t for t in CRITICAL_TERMS if t in text]
    high_hits = [t for t in HIGH_TERMS if t in text]
    low_hits = [t for t in LOW_TERMS if t in text]

    if crit_hits:
        suggested_severity = ComplaintSeverity.CRITICAL
        severity_indicators.extend([f"Critical risk indicator: '{t}'" for t in crit_hits[:3]])
    elif high_hits:
        suggested_severity = ComplaintSeverity.HIGH
        severity_indicators.extend([f"Escalated urgency indicator: '{t}'" for t in high_hits[:3]])
    elif low_hits:
        suggested_severity = ComplaintSeverity.LOW
        severity_indicators.extend([f"Low urgency indicator: '{t}'" for t in low_hits[:2]])
    else:
        severity_indicators.append("Standard service disruption profile")

    # 5. Mentioned assets
    mentioned_assets = [label for term, label in ASSET_KEYWORD_HINTS.items() if term in text]

    # 6. Query Relate for candidate assets and potentially related complaints
    candidate_assets: List[Dict[str, Any]] = []
    try:
        asset_rows = adapter.execute(
            """
            MATCH (a:PublicAsset)
            WHERE ($nb IS NULL OR toLower(a.neighbourhood) = toLower($nb))
            RETURN a
            LIMIT 25
            """,
            {"nb": detected_nb},
        )
        for r in asset_rows:
            a = r["a"]
            infra_t = (a.get("infrastructure_type") or "").lower()
            cat_val = best_cat.value.lower()
            score = 0
            if "water" in cat_val and "water" in infra_t:
                score += 3
            if "drain" in cat_val and "drain" in infra_t:
                score += 3
            if "road" in cat_val and "road" in infra_t:
                score += 3
            if "streetlight" in cat_val and "light" in infra_t:
                score += 3
            if detected_nb and (a.get("neighbourhood") or "").lower() == detected_nb.lower():
                score += 2
            if score >= 2:
                candidate_assets.append((score, a))
        candidate_assets.sort(key=lambda x: x[0], reverse=True)
    except Exception:
        candidate_assets = []

    candidate_asset_ids = [a["id"] for _, a in candidate_assets[:3]]

    possible_related: List[Dict[str, Any]] = []
    try:
        rel_rows = adapter.execute(
            """
            MATCH (c:Complaint)
            WHERE (c.category = $cat OR ($nb IS NOT NULL AND toLower(c.neighbourhood) = toLower($nb)))
            RETURN c
            ORDER BY c.reported_at DESC
            LIMIT 10
            """,
            {"cat": best_cat.value, "nb": detected_nb},
        )
        for r in rel_rows:
            c = r["c"]
            reason_parts = []
            if c.get("category") == best_cat.value:
                reason_parts.append(f"Same category ({best_cat.value})")
            if detected_nb and (c.get("neighbourhood") or "").lower() == detected_nb.lower():
                reason_parts.append(f"Same neighbourhood ({detected_nb})")
            if len(reason_parts) > 0:
                possible_related.append(
                    {
                        "id": c["id"],
                        "title": c["title"],
                        "category": c["category"],
                        "neighbourhood": c.get("neighbourhood"),
                        "status": c.get("status"),
                        "match_reason": " · ".join(reason_parts),
                    }
                )
    except Exception:
        possible_related = []

    limitations: List[str] = []
    if not detected_nb:
        limitations.append("Neighbourhood could not be identified from text; spatial linkage requires manual selection.")
    if not detected_location:
        limitations.append("Specific street landmark or coordinates were not detected in description.")
    if not candidate_asset_ids:
        limitations.append("No matching public infrastructure asset found in Relate for this location/category.")

    main_issue = f"{best_cat.value} affecting {best_infra.lower()}"
    if detected_nb:
        main_issue += f" in {detected_nb}"

    return {
        "main_issue": main_issue,
        "suggested_category": best_cat,
        "infrastructure_type": best_infra,
        "detected_location": detected_location,
        "detected_neighbourhood": detected_nb,
        "severity_indicators": severity_indicators,
        "suggested_severity": suggested_severity,
        "mentioned_assets": mentioned_assets,
        "keywords": keywords[:8],
        "candidate_asset_ids": candidate_asset_ids,
        "possible_related_complaints": possible_related[:5],
        "extraction_method": "Deterministic Rule + Relate Graph Context Engine",
        "limitations": limitations,
    }
