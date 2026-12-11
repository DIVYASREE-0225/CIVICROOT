import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.logging import logger
from app.database.relate_adapter import adapter
from app.intelligence.investigation_engine import run_investigation


NEIGHBOURHOODS = [
    {"id": "NB-MAD", "name": "Madhapur", "zone": "West Zone (Synthetic)", "population_estimate": 148000, "center_lat": 17.4483, "center_lng": 78.3915},
    {"id": "NB-JUB", "name": "Jubilee Hills", "zone": "Central-West Zone (Synthetic)", "population_estimate": 112000, "center_lat": 17.4319, "center_lng": 78.4094},
    {"id": "NB-BAN", "name": "Banjara Hills", "zone": "Central Zone (Synthetic)", "population_estimate": 126000, "center_lat": 17.4156, "center_lng": 78.4347},
    {"id": "NB-GAC", "name": "Gachibowli", "zone": "West Tech Corridor (Synthetic)", "population_estimate": 134000, "center_lat": 17.4401, "center_lng": 78.3489},
    {"id": "NB-KUK", "name": "Kukatpally", "zone": "North-West Zone (Synthetic)", "population_estimate": 195000, "center_lat": 17.4849, "center_lng": 78.4138},
    {"id": "NB-SEC", "name": "Secunderabad East", "zone": "North-East Zone (Synthetic)", "population_estimate": 162000, "center_lat": 17.4399, "center_lng": 78.4983},
]

DEPARTMENTS = [
    {"id": "DEPT-WATER", "name": "Hyderabad Water & Sewerage Board (Synthetic)", "code": "HWSB", "head_title": "Chief Water Distribution Engineer", "sla_hours": 24},
    {"id": "DEPT-ROADS", "name": "Roads & Pavements Division", "code": "RPD", "head_title": "Executive Engineer (Roads)", "sla_hours": 48},
    {"id": "DEPT-DRAIN", "name": "Stormwater & Culvert Directorate", "code": "SCD", "head_title": "Superintending Engineer (Drainage)", "sla_hours": 24},
    {"id": "DEPT-LIGHT", "name": "Urban Street Lighting Wing", "code": "USLW", "head_title": "Electrical Maintenance Officer", "sla_hours": 36},
    {"id": "DEPT-WASTE", "name": "Solid Waste & Sanitation Cell", "code": "SWSC", "head_title": "Chief Sanitation Officer", "sla_hours": 18},
]

CONTRACTORS = [
    {"id": "CON-101", "name": "Deccan Hydro Works Pvt Ltd", "specialty": "Trunk Water Mains & Valves", "license_code": "MUNI-HYD-W204", "rating": 3.4, "active_contracts": 4},
    {"id": "CON-102", "name": "Telangana Civic Infra Co", "specialty": "Pipe Rehabilitation & Trenching", "license_code": "MUNI-HYD-W318", "rating": 3.8, "active_contracts": 3},
    {"id": "CON-103", "name": "Deccan Roadways & Asphalt Ltd", "specialty": "Arterial Resurfacing & Patching", "license_code": "MUNI-HYD-R112", "rating": 3.1, "active_contracts": 5},
    {"id": "CON-104", "name": "Nizam Stormwater Engineering", "specialty": "Box Culverts & Desilting", "license_code": "MUNI-HYD-D089", "rating": 3.9, "active_contracts": 2},
    {"id": "CON-105", "name": "Metro Grid Luminaires", "specialty": "LED Streetlights & Feeders", "license_code": "MUNI-HYD-E401", "rating": 4.5, "active_contracts": 2},
]

INFRASTRUCTURES = [
    {"id": "INF-WATER-WEST", "name": "Western Corridor Potable Water Network", "system_type": "Water Distribution", "network_tier": "Primary Trunk", "description": "Pressurized trunk & feeder lines serving West/Central Hyderabad synthetic zones."},
    {"id": "INF-ROAD-NW", "name": "North-West Arterial Roadway Grid", "system_type": "Roadway Network", "network_tier": "Arterial Corridor", "description": "High-volume commuter corridors connecting Madhapur and Kukatpally."},
    {"id": "INF-DRAIN-NE", "name": "Central-North Stormwater Trunk System", "system_type": "Stormwater Drainage", "network_tier": "Trunk Box Culvert", "description": "Inter-neighbourhood stormwater drainage channels and box culverts."},
    {"id": "INF-ELEC-01", "name": "Urban Streetlight & Waste Logistics Grid", "system_type": "Civic Utilities", "network_tier": "Secondary Distribution", "description": "Feeder pillars, LED corridors, and solid waste collection transfer nodes."},
]

ASSETS = [
    # Scenario 1 primary suspected asset: trunk pipeline spanning West/Central corridor
    {"id": "AST-PIPE-101", "name": "450mm Cast-Iron Feeder Main (West-Central Trunk)", "asset_type": "Water Pipeline", "infrastructure_type": "Water Pipeline", "status": "Degraded", "condition": "Poor", "installed_year": 1998, "last_inspected": "2026-08-14", "latitude": 17.4385, "longitude": 78.3990, "neighbourhood": "Madhapur", "location_name": "Madhapur-Jubilee Junction Valve Chamber", "department_id": "DEPT-WATER", "infra_id": "INF-WATER-WEST", "capacity_or_spec": "450mm CI / 4.2 bar nominal"},
    {"id": "AST-PIPE-102", "name": "200mm Distribution Spur Line — Banjara Rd 12", "asset_type": "Water Pipeline", "infrastructure_type": "Water Pipeline", "status": "Operational", "condition": "Fair", "installed_year": 2011, "last_inspected": "2026-09-20", "latitude": 17.4162, "longitude": 78.4335, "neighbourhood": "Banjara Hills", "location_name": "Banjara Hills Road 12 Pump Valve", "department_id": "DEPT-WATER", "infra_id": "INF-WATER-WEST", "capacity_or_spec": "200mm DI"},
    {"id": "AST-PIPE-103", "name": "Gachibowli Elevated Reservoir Booster Valve", "asset_type": "Water Valve", "infrastructure_type": "Water Pipeline", "status": "Warning", "condition": "Fair", "installed_year": 2009, "last_inspected": "2026-07-02", "latitude": 17.4412, "longitude": 78.3510, "neighbourhood": "Gachibowli", "location_name": "Gachibowli Stadium Booster Station", "department_id": "DEPT-WATER", "infra_id": "INF-WATER-WEST", "capacity_or_spec": "300mm Sluice Valve"},
    # Scenario 2 primary suspected asset: arterial road sub-base
    {"id": "AST-ROAD-204", "name": "Madhapur–Kukatpally Link Arterial Carriageway", "asset_type": "Arterial Road", "infrastructure_type": "Road Carriageway", "status": "Degraded", "condition": "Poor", "installed_year": 2006, "last_inspected": "2026-10-01", "latitude": 17.4660, "longitude": 78.4025, "neighbourhood": "Kukatpally", "location_name": "Hitech–Kukatpally Flyover Approach", "department_id": "DEPT-ROADS", "infra_id": "INF-ROAD-NW", "capacity_or_spec": "4-lane bituminous / granular sub-base"},
    {"id": "AST-ROAD-205", "name": "Jubilee Hills Checkpost Outer Ring Link", "asset_type": "Urban Road", "infrastructure_type": "Road Carriageway", "status": "Operational", "condition": "Good", "installed_year": 2019, "last_inspected": "2026-10-12", "latitude": 17.4295, "longitude": 78.4125, "neighbourhood": "Jubilee Hills", "location_name": "Jubilee Checkpost Circle", "department_id": "DEPT-ROADS", "infra_id": "INF-ROAD-NW", "capacity_or_spec": "4-lane concrete overlay"},
    # Scenario 3 primary suspected asset: stormwater culvert
    {"id": "AST-DRAIN-302", "name": "Kukatpally–Secunderabad East Trunk Box Culvert", "asset_type": "Box Culvert", "infrastructure_type": "Stormwater Drainage", "status": "Critical", "condition": "Poor", "installed_year": 2002, "last_inspected": "2026-09-05", "latitude": 17.4620, "longitude": 78.4495, "neighbourhood": "Secunderabad East", "location_name": "Balanagar–Secunderabad East Nala Junction", "department_id": "DEPT-DRAIN", "infra_id": "INF-DRAIN-NE", "capacity_or_spec": "3.2m x 2.4m RCC Box Culvert"},
    {"id": "AST-DRAIN-303", "name": "Banjara Valley Intercepting Storm Drain", "asset_type": "Storm Drain", "infrastructure_type": "Stormwater Drainage", "status": "Operational", "condition": "Fair", "installed_year": 2014, "last_inspected": "2026-09-28", "latitude": 17.4198, "longitude": 78.4388, "neighbourhood": "Banjara Hills", "location_name": "Road 10 Slope Drain", "department_id": "DEPT-DRAIN", "infra_id": "INF-DRAIN-NE", "capacity_or_spec": "1.2m Open-Cover Drain"},
    {"id": "AST-DRAIN-304", "name": "Gachibowli Financial District Retention Channel", "asset_type": "Storm Drain", "infrastructure_type": "Stormwater Drainage", "status": "Operational", "condition": "Good", "installed_year": 2020, "last_inspected": "2026-11-01", "latitude": 17.4355, "longitude": 78.3442, "neighbourhood": "Gachibowli", "location_name": "ISB Road Retention Trench", "department_id": "DEPT-DRAIN", "infra_id": "INF-DRAIN-NE", "capacity_or_spec": "1.8m Lined Channel"},
    # Lighting & sanitation assets
    {"id": "AST-LIGHT-401", "name": "Madhapur Cyber Towers Feeder Pillar FP-14", "asset_type": "Feeder Pillar", "infrastructure_type": "Street Lighting", "status": "Warning", "condition": "Fair", "installed_year": 2015, "last_inspected": "2026-10-19", "latitude": 17.4504, "longitude": 78.3812, "neighbourhood": "Madhapur", "location_name": "Cyber Towers Signal North", "department_id": "DEPT-LIGHT", "infra_id": "INF-ELEC-01", "capacity_or_spec": "415V 3-Phase Smart Timer"},
    {"id": "AST-LIGHT-402", "name": "Secunderabad East Clock Tower Lighting Circuit", "asset_type": "Feeder Pillar", "infrastructure_type": "Street Lighting", "status": "Operational", "condition": "Good", "installed_year": 2021, "last_inspected": "2026-10-25", "latitude": 17.4418, "longitude": 78.4965, "neighbourhood": "Secunderabad East", "location_name": "Clock Tower Avenue", "department_id": "DEPT-LIGHT", "infra_id": "INF-ELEC-01", "capacity_or_spec": "LED Smart Feeder"},
    {"id": "AST-WASTE-501", "name": "Kukatpally Housing Board Transfer Point", "asset_type": "Waste Transfer", "infrastructure_type": "Solid Waste Facility", "status": "Warning", "condition": "Fair", "installed_year": 2017, "last_inspected": "2026-11-05", "latitude": 17.4875, "longitude": 78.4102, "neighbourhood": "Kukatpally", "location_name": "KPHB Phase 3 Compactor Bay", "department_id": "DEPT-WASTE", "infra_id": "INF-ELEC-01", "capacity_or_spec": "12-Ton Compactor Bay"},
    {"id": "AST-CIVIC-601", "name": "Banjara Hills KBR Perimeter Walkway", "asset_type": "Public Facility", "infrastructure_type": "Civic Public Facility", "status": "Operational", "condition": "Fair", "installed_year": 2016, "last_inspected": "2026-10-08", "latitude": 17.4230, "longitude": 78.4215, "neighbourhood": "Banjara Hills", "location_name": "KBR Park Gate 2", "department_id": "DEPT-ROADS", "infra_id": "INF-ELEC-01", "capacity_or_spec": "Pedestrian Paver Track"},
]

REPAIR_RECORDS = [
    # 3 failed/temporary repairs on AST-PIPE-101
    {"id": "REP-1001", "asset_id": "AST-PIPE-101", "contractor_id": "CON-101", "repair_date": "2026-04-12", "outcome": "Temporary Patch", "cost_inr": 145000, "summary": "Applied external stainless steel collar clamp at Madhapur junction joint", "notes": "Pressure surge persisted; upstream flange corrosion observed but not replaced."},
    {"id": "REP-1002", "asset_id": "AST-PIPE-101", "contractor_id": "CON-102", "repair_date": "2026-07-19", "outcome": "Failed", "cost_inr": 210000, "summary": "Gasket replacement near Jubilee Hills feeder tee", "notes": "Seepage resumed within 18 days; surrounding soil saturated."},
    {"id": "REP-1003", "asset_id": "AST-PIPE-101", "contractor_id": "CON-101", "repair_date": "2026-10-03", "outcome": "Temporary Patch", "cost_inr": 178000, "summary": "Emergency pressure relief bleed and surface trench backfill", "notes": "Recommended full 120m ductile-iron replacement; pending budget sanction."},
    # 4 repeated surface repairs on AST-ROAD-204
    {"id": "REP-2001", "asset_id": "AST-ROAD-204", "contractor_id": "CON-103", "repair_date": "2025-11-22", "outcome": "Temporary Patch", "cost_inr": 95000, "summary": "Cold-mix pothole filling near Kukatpally Y-junction", "notes": "Patch washed out during early monsoon."},
    {"id": "REP-2002", "asset_id": "AST-ROAD-204", "contractor_id": "CON-103", "repair_date": "2026-03-14", "outcome": "Failed", "cost_inr": 165000, "summary": "Hot-mix bituminous overlay (40mm) on 200m strip", "notes": "Cracking reappeared within 6 weeks due to wet sub-base."},
    {"id": "REP-2003", "asset_id": "AST-ROAD-204", "contractor_id": "CON-103", "repair_date": "2026-06-28", "outcome": "Temporary Patch", "cost_inr": 120000, "summary": "Aggregate refill at flyover approach depression", "notes": "Sub-grade moisture ingress noted; no sub-base French drain installed."},
    {"id": "REP-2004", "asset_id": "AST-ROAD-204", "contractor_id": "CON-102", "repair_date": "2026-09-18", "outcome": "Partial", "cost_inr": 240000, "summary": "Milling and re-compaction of outer southbound lane only", "notes": "Northbound lane still settling; adjacent culvert shoulder eroding."},
    # 3 repairs on AST-DRAIN-302
    {"id": "REP-3001", "asset_id": "AST-DRAIN-302", "contractor_id": "CON-104", "repair_date": "2026-05-09", "outcome": "Partial", "cost_inr": 185000, "summary": "Manual silt clearance of downstream Secunderabad East chamber", "notes": "Upstream collapsed baffle plate could not be accessed without bypass pumping."},
    {"id": "REP-3002", "asset_id": "AST-DRAIN-302", "contractor_id": "CON-104", "repair_date": "2026-08-21", "outcome": "Failed", "cost_inr": 275000, "summary": "Jetting clearance near Kukatpally industrial culvert mouth", "notes": "Flow backed up again after 12mm rainfall event."},
    {"id": "REP-3003", "asset_id": "AST-DRAIN-302", "contractor_id": "CON-102", "repair_date": "2026-10-15", "outcome": "Temporary Patch", "cost_inr": 132000, "summary": "Temporary sandbag diversion and manhole cover reset", "notes": "Requires structural culvert baffle rebuild."},
    # Additional asset repairs (total 14)
    {"id": "REP-4001", "asset_id": "AST-LIGHT-401", "contractor_id": "CON-105", "repair_date": "2026-09-11", "outcome": "Resolved", "cost_inr": 42000, "summary": "Replaced burnt contactor relay inside Feeder Pillar FP-14", "notes": "Tested 18 LED poles on circuit B."},
    {"id": "REP-4002", "asset_id": "AST-PIPE-102", "contractor_id": "CON-101", "repair_date": "2026-06-15", "outcome": "Resolved", "cost_inr": 68000, "summary": "Replaced corroded air-release valve on Road 12 spur", "notes": "Pressure stabilized."},
    {"id": "REP-4003", "asset_id": "AST-DRAIN-303", "contractor_id": "CON-104", "repair_date": "2026-08-03", "outcome": "Resolved", "cost_inr": 54000, "summary": "Replaced broken precast storm grating on Road 10", "notes": "Clean flow verified."},
    {"id": "REP-4004", "asset_id": "AST-WASTE-501", "contractor_id": "CON-102", "repair_date": "2026-10-22", "outcome": "Partial", "cost_inr": 76000, "summary": "Hydraulic ram seal servicing at KPHB compactor bay", "notes": "Scheduled follow-up for pressure gauge calibration."},
]


def _build_demo_complaints():
    base = datetime(2026, 12, 10, 8, 0, 0, tzinfo=timezone.utc)
    complaints = []

    def add(
        cid,
        title,
        desc,
        cat,
        sev,
        status,
        nb,
        addr,
        lat,
        lng,
        days_ago,
        asset_id=None,
        infra="General Municipal Infrastructure",
        keywords=None,
        is_recurring=False,
        resolved_days_later=None,
    ):
        rep = (base - timedelta(days=days_ago)).isoformat()
        res = (base - timedelta(days=days_ago) + timedelta(days=resolved_days_later)).isoformat() if resolved_days_later else None
        complaints.append(
            {
                "id": cid,
                "title": title,
                "description": desc,
                "category": cat,
                "severity": sev,
                "status": status,
                "neighbourhood": nb,
                "address": addr,
                "latitude": lat,
                "longitude": lng,
                "reported_at": rep,
                "resolved_at": res,
                "asset_id": asset_id,
                "extracted_infrastructure": infra,
                "keywords": keywords or [],
                "is_recurring": is_recurring,
            }
        )

    # --- SCENARIO 1: 18 complaints across 5 neighbourhoods tied to AST-PIPE-101 ---
    s1_specs = [
        ("CMP-2026-001", "Continuous potable water leakage near Madhapur main road", "Clear treated water has been oozing continuously from the road joint near Madhapur Cyber Gateway for four days, flooding the curb.", "Water leakage", "Critical", "Under Investigation", "Madhapur", "Madhapur Main Rd near Cyber Gateway", 17.4418, 78.3955, 28, True),
        ("CMP-2026-002", "Severe morning water pressure drop across Madhapur Sector 2", "Residents on lanes 4–7 report near-zero morning supply pressure since the junction leak started.", "Water leakage", "High", "Under Investigation", "Madhapur", "Ayyappa Society Sector 2", 17.4442, 78.3932, 26, True),
        ("CMP-2026-003", "Road shoulder sinking above water pipeline trench", "Asphalt along the Madhapur-Jubilee connector is subsiding with damp patches beneath the surface.", "Road damage", "High", "Assigned", "Madhapur", "100 Feet Road Southbound", 17.4392, 78.3978, 24, True),
        ("CMP-2026-004", "Murky yellowish tap water in Jubilee Hills Rd 45", "Tap water turned turbid with earthy odor after overnight pressure fluctuations; recurring issue this month.", "Water contamination", "Critical", "Reopened", "Jubilee Hills", "Road No 45, Jubilee Hills", 17.4326, 78.4041, 22, True),
        ("CMP-2026-005", "Valve chamber overflowing at Jubilee Hills Checkpost", "Underground valve pit keeps filling with clean pressurized water despite last month's clamp repair.", "Water leakage", "High", "Reopened", "Jubilee Hills", "Jubilee Hills Checkpost Approach", 17.4301, 78.4088, 21, True),
        ("CMP-2026-006", "Pothole cluster forming over damp roadbed near Rd 36", "Two deep potholes reopened immediately after patching; water seeps from underneath.", "Road damage", "High", "Under Investigation", "Jubilee Hills", "Road No 36 Metro Pillar 1614", 17.4348, 78.4012, 19, True),
        ("CMP-2026-007", "Recurring water seepage near Banjara Hills Rd 12 junction", "Continuous moisture and slow water stream emerging from storm seam connected to the western feeder corridor.", "Water leakage", "Medium", "In Progress", "Banjara Hills", "Road No 12, Banjara Hills", 17.4178, 78.4310, 18, True),
        ("CMP-2026-008", "Low chlorine & cloudy tap supply in Banjara Hills Enclave", "Morning supply carries fine silt particles after pipe repair attempts upstream.", "Water contamination", "High", "Under Investigation", "Banjara Hills", "Banjara Enclave Lane 3", 17.4205, 78.4265, 17, False),
        ("CMP-2026-009", "Underground pipe humming & pavement cracks in Gachibowli", "Audible pressurized hiss beneath pavement and fresh hairline asphalt cracks near Telecom Nagar.", "Water leakage", "High", "Submitted", "Gachibowli", "Telecom Nagar Main Lane", 17.4415, 78.3620, 15, False),
        ("CMP-2026-010", "Repeated low supply pressure in Gachibowli Phase 1", "Supply duration cut in half over past 10 days; feeder pressure gauge drops sharply at 7 AM.", "Water leakage", "Medium", "Assigned", "Gachibowli", "Gachibowli Phase 1 Cross", 17.4430, 78.3560, 14, True),
        ("CMP-2026-011", "Treated water pooling near Kukatpally South feeder boundary", "Clean water pooling daily near the southern Kukatpally border valve line.", "Water leakage", "Medium", "Submitted", "Kukatpally", "Kukatpally South Feeder Rd", 17.4712, 78.4055, 12, False),
        ("CMP-2026-012", "Reopened pavement sinkhole near Madhapur-Jubilee border", "Sinkhole patched twice in 2026 has caved in 15cm again; damp clay visible underneath.", "Road damage", "Critical", "Reopened", "Madhapur", "Kavuri Hills Main Entry", 17.4368, 78.3998, 10, True),
        ("CMP-2026-013", "Foul odor & turbidity in tap water after main depressurization", "Brief brown water discharge every morning when supply resumes in Jubilee Hills.", "Water contamination", "High", "Submitted", "Jubilee Hills", "Peddamma Temple Lane", 17.4335, 78.4060, 9, True),
        ("CMP-2026-014", "Saturated sub-grade causing kerb collapse near Kavuri Hills", "Curb stones tilted into carriageway with continuous clear-water trickling.", "Road damage", "Medium", "Under Investigation", "Madhapur", "Kavuri Hills Phase 2", 17.4380, 78.3970, 7, False),
        ("CMP-2026-015", "Pressurized spray from cracked air-valve housing", "Fine water spray escaping under traffic load near Jubilee-Madhapur link.", "Water leakage", "Critical", "In Progress", "Jubilee Hills", "Madhapur-Jubilee Feeder Valve", 17.4382, 78.3992, 5, True),
        ("CMP-2026-016", "Discolored drinking water at primary school tap line", "School caretakers report cloudy water during morning fill-up.", "Water contamination", "Critical", "Under Investigation", "Banjara Hills", "Banjara Hills Rd 10 School Lane", 17.4215, 78.4235, 4, False),
        ("CMP-2026-017", "Chronic moisture & asphalt peeling along feeder alignment", "Same 40m stretch peeling again within weeks of repair.", "Road damage", "Medium", "Reopened", "Gachibowli", "Old Mumbai Hwy Feeder Stretch", 17.4408, 78.3680, 3, True),
        ("CMP-2026-018", "Persistent feeder leak reported by night patrol", "Standing clean water along median at 2 AM with zero rainfall.", "Water leakage", "High", "Submitted", "Madhapur", "Madhapur Trunk Median", 17.4389, 78.3987, 1, True),
    ]
    for cid, title, desc, cat, sev, st, nb, addr, lat, lng, days_ago, rec in s1_specs:
        add(cid, title, desc, cat, sev, st, nb, addr, lat, lng, days_ago, asset_id="AST-PIPE-101", infra="Underground Water Pipeline", keywords=["pipeline", "feeder main", "leakage", "pressure"], is_recurring=rec)

    # --- SCENARIO 2: 12 complaints tied to AST-ROAD-204 (Repeated road damage & failed patches) ---
    s2_specs = [
        ("CMP-2026-019", "Deep pothole cluster reappeared at Kukatpally Y-junction", "The cold-mix patch applied earlier washed out leaving 20cm deep craters.", "Road damage", "Critical", "Reopened", "Kukatpally", "Kukatpally Y-Junction Arterial", 17.4685, 78.4048, 25, True),
        ("CMP-2026-020", "Alligator cracking & wheel rutting on southbound flyover ramp", "Heavy buses experiencing severe jolts; asphalt breaking into loose gravel.", "Road damage", "High", "Under Investigation", "Kukatpally", "Hitech-Kukatpally Flyover South Ramp", 17.4662, 78.4028, 22, True),
        ("CMP-2026-021", "Recurring road depression near Moosapet–Kukatpally link", "Roadbed settles repeatedly despite three resurfacing cycles.", "Road damage", "High", "Reopened", "Kukatpally", "Moosapet Arterial Stretch", 17.4698, 78.4075, 20, True),
        ("CMP-2026-022", "Collapsed road edge & shoulder erosion on Madhapur north corridor", "Outer lane edge crumbling along 35 meters, posing two-wheeler skid hazard.", "Road damage", "Critical", "Assigned", "Madhapur", "Madhapur North Arterial Km 2", 17.4618, 78.3995, 18, True),
        ("CMP-2026-023", "Loose aggregate & gravel scatter after recent patch failure", "Freshly laid patch disintegrated within two weeks under commuter traffic.", "Road damage", "Medium", "Reopened", "Kukatpally", "KPHB Arterial Exit", 17.4670, 78.4035, 16, True),
        ("CMP-2026-024", "Severe longitudinal crack splitting middle lane", "15-meter longitudinal crack widening daily near bus stop.", "Road damage", "High", "In Progress", "Kukatpally", "Balanagar Link Bus Bay", 17.4651, 78.4019, 13, False),
        ("CMP-2026-025", "Sub-base pumping mud through asphalt joints after light shower", "Grey slurry pumping upward when trucks pass over joints.", "Road damage", "High", "Under Investigation", "Madhapur", "Borabanda–Madhapur Link Rd", 17.4634, 78.4004, 11, True),
        ("CMP-2026-026", "Unmarked sunken manhole frame causing axle damage", "Road surface settled 10cm around steel manhole collar.", "Road damage", "Critical", "Submitted", "Kukatpally", "Kukatpally Arterial Pillar 78", 17.4668, 78.4031, 8, False),
        ("CMP-2026-027", "Repeated pothole formation in front of Metro feeder stop", "Same pothole filled four times since late 2025; fails every 6–8 weeks.", "Road damage", "High", "Reopened", "Kukatpally", "JNTU–Kukatpally Feeder Stop", 17.4679, 78.4041, 6, True),
        ("CMP-2026-028", "Broken kerb & water pooling in outer lane rut", "Deep wheel ruts hold water even on dry days, accelerating stripping.", "Road damage", "Medium", "Submitted", "Madhapur", "Madhapur North Link Km 1.4", 17.4602, 78.3988, 4, False),
        ("CMP-2026-029", "Night-time two-wheeler skid hazard from loose chip seal", "Skid incident reported on loose patch gravel near arterial curve.", "Road damage", "Critical", "Under Investigation", "Kukatpally", "Kukatpally Curve Km 3", 17.4658, 78.4023, 2, True),
        ("CMP-2026-030", "Resolved inspection: Southbound lane marker repainting", "Lane reflectors replaced along upper ramp section.", "Road damage", "Low", "Resolved", "Kukatpally", "Flyover Ramp Top", 17.4645, 78.4012, 29, False, 4),
    ]
    for item in s2_specs:
        cid, title, desc, cat, sev, st, nb, addr, lat, lng, days_ago, rec = item[:12]
        res_days = item[12] if len(item) > 12 else None
        add(cid, title, desc, cat, sev, st, nb, addr, lat, lng, days_ago, asset_id="AST-ROAD-204", infra="Road Carriageway & Sub-Base", keywords=["pothole", "asphalt", "sub-base", "repeated"], is_recurring=rec, resolved_days_later=res_days)

    # --- SCENARIO 3: 12 complaints tied to AST-DRAIN-302 (Drainage overflow & culvert bottleneck) ---
    s3_specs = [
        ("CMP-2026-031", "Stormwater & sewage backup flooding Secunderabad East lane", "Box culvert manhole overflowing continuously across residential junction.", "Drainage overflow", "Critical", "Under Investigation", "Secunderabad East", "Mettuguda–Secunderabad East Junction", 17.4480, 78.4860, 27, True),
        ("CMP-2026-032", "Recurring drain overflow near Balanagar–Secunderabad Nala", "Stagnant blackwater backing up through three street gullies after minor rain.", "Drainage overflow", "High", "Reopened", "Secunderabad East", "Nala Junction Approach Rd", 17.4565, 78.4620, 23, True),
        ("CMP-2026-033", "Blocked stormwater intake flooding Kukatpally East crossroad", "Upstream culvert mouth backed up; water enters ground-floor shops.", "Drainage overflow", "Critical", "Assigned", "Kukatpally", "Kukatpally East Industrial Gate", 17.4640, 78.4380, 21, True),
        ("CMP-2026-034", "Foul stagnant drain water accumulating along culvert wall", "Water level inside culvert remains near brim even during dry week.", "Drainage overflow", "High", "Under Investigation", "Secunderabad East", "Tarnaka–Secunderabad Culvert Link", 17.4445, 78.4912, 19, True),
        ("CMP-2026-035", "Overflowing manhole cover dislodged by hydraulic surge", "Heavy cast-iron cover lifted during evening peak discharge.", "Drainage overflow", "Critical", "In Progress", "Secunderabad East", "East Marredpally Culvert Point", 17.4495, 78.4810, 16, True),
        ("CMP-2026-036", "Repeated street waterlogging after brief 15-minute shower", "Same 150m stretch floods within 10 minutes despite August jetting work.", "Drainage overflow", "High", "Reopened", "Kukatpally", "Balanagar Culvert Feeder Rd", 17.4612, 78.4455, 14, True),
        ("CMP-2026-037", "Silt & plastic debris choking culvert grill", "Retaining grill obstructed again, causing upstream backflow.", "Drainage overflow", "Medium", "Assigned", "Secunderabad East", "Alugaddabavi Culvert Screen", 17.4460, 78.4885, 11, False),
        ("CMP-2026-038", "Subsurface drain wall seepage wetting adjacent pavement", "Culvert side-wall weep holes discharging muddy water onto lane.", "Drainage overflow", "Medium", "Submitted", "Secunderabad East", "Lallaguda Culvert Edge", 17.4430, 78.4940, 9, False),
        ("CMP-2026-039", "Mosquito breeding & stagnant overflow in low-lying colony", "Three-day stagnation from blocked trunk outlet.", "Drainage overflow", "High", "Under Investigation", "Secunderabad East", "Shenoy Nursing Home Backlane", 17.4472, 78.4840, 6, True),
        ("CMP-2026-040", "Sunken storm grate causing traffic bottleneck", "Stormwater grate frame buckled above trunk culvert chamber.", "Public infrastructure", "Medium", "Submitted", "Kukatpally", "Kukatpally Culvert Crossing", 17.4628, 78.4420, 4, False),
        ("CMP-2026-041", "Recurring sewage odor from ventilated manhole shaft", "Residents report severe sewer gas backpressure at dusk.", "Drainage overflow", "Medium", "Submitted", "Secunderabad East", "Secunderabad East Market Rd", 17.4452, 78.4900, 2, True),
        ("CMP-2026-042", "Resolved temporary sandbagging at culvert mouth", "Sandbag barrier placed pending structural baffle repair.", "Drainage overflow", "Low", "Resolved", "Secunderabad East", "Nala Junction Chamber 4", 17.4580, 78.4580, 30, False, 3),
    ]
    for item in s3_specs:
        cid, title, desc, cat, sev, st, nb, addr, lat, lng, days_ago, rec = item[:12]
        res_days = item[12] if len(item) > 12 else None
        add(cid, title, desc, cat, sev, st, nb, addr, lat, lng, days_ago, asset_id="AST-DRAIN-302", infra="Stormwater & Sewer Drainage Network", keywords=["drainage", "culvert", "overflow", "waterlogging"], is_recurring=rec, resolved_days_later=res_days)

    # --- 12 Standalone / Diverse / Resolved / Incomplete-Metadata Complaints (Total = 54) ---
    other_specs = [
        ("CMP-2026-043", "18 LED streetlights dark along Cyber Towers North", "Entire row of 18 streetlights failed after evening rain; dark pedestrian crossing.", "Streetlight failure", "High", "Assigned", "Madhapur", "Cyber Towers North Service Rd", 17.4508, 78.3818, 12, "AST-LIGHT-401", "Street Lighting & Electrical Feeder", ["streetlight", "feeder", "dark"], False, None),
        ("CMP-2026-044", "Flickering pole lights near Jubilee Checkpost", "Three poles flicker intermittently between 8 PM and midnight.", "Streetlight failure", "Low", "Resolved", "Jubilee Hills", "Checkpost East Median", 17.4292, 78.4130, 25, "AST-LIGHT-401", "Street Lighting & Electrical Feeder", ["streetlight", "flickering"], False, 2),
        ("CMP-2026-045", "Clock Tower Avenue feeder timer misaligned", "Streetlights turning on 90 minutes late at dusk.", "Streetlight failure", "Medium", "Resolved", "Secunderabad East", "Clock Tower Avenue", 17.4419, 78.4968, 22, "AST-LIGHT-402", "Street Lighting & Electrical Feeder", ["streetlight", "timer"], False, 1),
        ("CMP-2026-046", "Compactor bay overflow at KPHB Phase 3", "Compactor bin overflowing onto service road for 36 hours; stray dogs scattering waste.", "Waste collection", "High", "In Progress", "Kukatpally", "KPHB Phase 3 Transfer Bay", 17.4878, 78.4105, 7, "AST-WASTE-501", "Solid Waste Collection Route", ["garbage", "overflow", "compactor"], True, None),
        ("CMP-2026-047", "Missed morning waste collection on Banjara Rd 10", "Door-to-door tipper vehicle skipped Lane 4 twice this week.", "Waste collection", "Medium", "Resolved", "Banjara Hills", "Road No 10, Lane 4", 17.4202, 78.4382, 18, "AST-WASTE-501", "Solid Waste Collection Route", ["waste", "collection"], False, 2),
        ("CMP-2026-048", "Illegal construction debris dumping near Gachibowli channel", "Tipper dumped rubble alongside retention trench.", "Waste collection", "Medium", "Assigned", "Gachibowli", "ISB Road Retention Edge", 17.4358, 78.3446, 9, "AST-DRAIN-304", "Solid Waste Collection Route", ["dumping", "waste"], False, None),
        ("CMP-2026-049", "Broken pedestrian handrail near KBR Park Gate 2", "12-meter steel walkway railing bent and detached.", "Public infrastructure", "Medium", "In Progress", "Banjara Hills", "KBR Perimeter Gate 2", 17.4232, 78.4218, 15, "AST-CIVIC-601", "Civic Public Facility", ["railing", "footpath"], False, None),
        ("CMP-2026-050", "Uneven footpath pavers causing tripping hazard", "Tree roots lifted concrete pavers along jogging track.", "Public infrastructure", "Medium", "Resolved", "Banjara Hills", "KBR South Walkway", 17.4225, 78.4224, 28, "AST-CIVIC-601", "Civic Public Facility", ["footpath", "pavers"], False, 5),
        ("CMP-2026-051", "Minor valve drip inside Road 12 booster chamber", "Slight packing gland drip repaired same day.", "Water leakage", "Low", "Resolved", "Banjara Hills", "Road No 12 Chamber", 17.4163, 78.4337, 24, "AST-PIPE-102", "Underground Water Pipeline", ["valve", "drip"], False, 1),
        ("CMP-2026-052", "Gachibowli booster station perimeter gate lock damaged", "Security latch broken; repaired by maintenance crew.", "Other", "Low", "Resolved", "Gachibowli", "Gachibowli Booster Station", 17.4413, 78.3512, 27, "AST-PIPE-103", "Civic Public Facility", ["gate", "maintenance"], False, 2),
        # Two intentionally incomplete metadata complaints (missing coordinates/asset) to verify honest limitation handling!
        ("CMP-2026-053", "Unverified water pooling reported via phone helpline", "Caller reported standing water near an unspecified market turn; GPS coordinates were not captured by intake desk.", "Water leakage", "Medium", "Submitted", "Gachibowli", "Unspecified market turn (Incomplete)", None, None, 3, None, "Underground Water Pipeline", ["water", "incomplete"], False, None),
        ("CMP-2026-054", "Broken public bench reported without exact landmark", "Citizen reported a broken bus shelter bench; exact stop number and coordinates missing.", "Public infrastructure", "Low", "Submitted", None, "Landmark pending verification", None, None, 2, None, "Civic Public Facility", ["bench", "bus shelter"], False, None),
    ]
    for item in other_specs:
        cid, title, desc, cat, sev, st, nb, addr, lat, lng, days_ago, aid, infra, kws, rec, res_days = item
        add(cid, title, desc, cat, sev, st, nb, addr, lat, lng, days_ago, asset_id=aid, infra=infra, keywords=kws, is_recurring=rec, resolved_days_later=res_days)

    return complaints


WORK_ORDERS = [
    {"id": "WO-2026-101", "title": "Acoustic Leak Survey on 450mm West-Central Feeder Main", "description": "Perform acoustic correlation and step-testing between Madhapur and Jubilee Hills valve chambers.", "priority": "Critical", "status": "In Progress", "dept_id": "DEPT-WATER", "contractor_id": "CON-101", "asset_id": "AST-PIPE-101", "complaint_ids": ["CMP-2026-001", "CMP-2026-005", "CMP-2026-015"], "due_date": "2026-12-14", "created_at": "2026-12-01T09:00:00+00:00", "repair_notes": "Acoustic team mobilized on night-flow window (01:00–04:00).", "completion_summary": ""},
    {"id": "WO-2026-102", "title": "Potable Water Turbidity & Chlorine Sampling — Jubilee/Banjara", "description": "Collect 12 junction water samples to check cross-infiltration along feeder spur.", "priority": "Critical", "status": "Assigned", "dept_id": "DEPT-WATER", "contractor_id": "CON-102", "asset_id": "AST-PIPE-101", "complaint_ids": ["CMP-2026-004", "CMP-2026-008", "CMP-2026-016"], "due_date": "2026-12-12", "created_at": "2026-12-04T10:30:00+00:00", "repair_notes": "Lab bottles dispatched to field health inspector.", "completion_summary": ""},
    {"id": "WO-2026-103", "title": "Sinkhole Stabilization — Kavuri Hills Entry", "description": "Temporary steel plate bridging and moisture check pending main isolation.", "priority": "High", "status": "Open", "dept_id": "DEPT-ROADS", "contractor_id": None, "asset_id": "AST-PIPE-101", "complaint_ids": ["CMP-2026-003", "CMP-2026-012", "CMP-2026-014"], "due_date": "2026-12-15", "created_at": "2026-12-05T11:00:00+00:00", "repair_notes": "Coordinating with HWSB before permanent backfill.", "completion_summary": ""},
    {"id": "WO-2026-201", "title": "Sub-Base Core Sampling — Madhapur–Kukatpally Arterial", "description": "Extract 4 core samples at Y-junction and flyover ramp to inspect sub-grade moisture and compaction.", "priority": "Critical", "status": "In Progress", "dept_id": "DEPT-ROADS", "contractor_id": "CON-103", "asset_id": "AST-ROAD-204", "complaint_ids": ["CMP-2026-019", "CMP-2026-020", "CMP-2026-025"], "due_date": "2026-12-16", "created_at": "2026-12-02T08:15:00+00:00", "repair_notes": "Traffic cones scheduled for off-peak lane closure.", "completion_summary": ""},
    {"id": "WO-2026-202", "title": "Emergency Edge Shoulder Barricade & Patch — North Corridor", "description": "Stabilize crumbling road edge and reset sunken manhole frame.", "priority": "High", "status": "Assigned", "dept_id": "DEPT-ROADS", "contractor_id": "CON-103", "asset_id": "AST-ROAD-204", "complaint_ids": ["CMP-2026-022", "CMP-2026-026", "CMP-2026-029"], "due_date": "2026-12-13", "created_at": "2026-12-06T14:20:00+00:00", "repair_notes": "Reflective bollards installed as interim safety measure.", "completion_summary": ""},
    {"id": "WO-2026-203", "title": "Flyover Ramp Reflector & Lane Marking Restoration", "description": "Replace damaged cat-eyes and thermal paint.", "priority": "Low", "status": "Completed", "dept_id": "DEPT-ROADS", "contractor_id": "CON-103", "asset_id": "AST-ROAD-204", "complaint_ids": ["CMP-2026-030"], "due_date": "2026-11-20", "created_at": "2026-11-12T09:00:00+00:00", "completed_at": "2026-11-18T16:40:00+00:00", "repair_notes": "42 cat-eyes replaced.", "completion_summary": "Surface markings restored; sub-base issues remain separate."},
    {"id": "WO-2026-301", "title": "CCTV Sonar Inspection — Kukatpally–Secunderabad Box Culvert", "description": "Deploy crawler camera and bypass pump to inspect collapsed baffle wall inside trunk culvert.", "priority": "Critical", "status": "Assigned", "dept_id": "DEPT-DRAIN", "contractor_id": "CON-104", "asset_id": "AST-DRAIN-302", "complaint_ids": ["CMP-2026-031", "CMP-2026-032", "CMP-2026-035"], "due_date": "2026-12-13", "created_at": "2026-12-03T12:00:00+00:00", "repair_notes": "Bypass pump staging approved.", "completion_summary": ""},
    {"id": "WO-2026-302", "title": "Culvert Inlet Debris Screen Replacement", "description": "Clear accumulated silt and install heavy-duty hinged trash rack at Kukatpally East gate.", "priority": "High", "status": "Open", "dept_id": "DEPT-DRAIN", "contractor_id": "CON-104", "asset_id": "AST-DRAIN-302", "complaint_ids": ["CMP-2026-033", "CMP-2026-036", "CMP-2026-037"], "due_date": "2026-12-18", "created_at": "2026-12-07T09:45:00+00:00", "repair_notes": "Awaiting crane slot.", "completion_summary": ""},
    {"id": "WO-2026-401", "title": "Feeder Pillar FP-14 Underground Cable Megger Test", "description": "Test insulation resistance on 18-pole Cyber Towers North LED circuit.", "priority": "High", "status": "Assigned", "dept_id": "DEPT-LIGHT", "contractor_id": "CON-105", "asset_id": "AST-LIGHT-401", "complaint_ids": ["CMP-2026-043"], "due_date": "2026-12-12", "created_at": "2026-12-05T17:30:00+00:00", "repair_notes": "Earth-fault suspected in splice box #4.", "completion_summary": ""},
    {"id": "WO-2026-402", "title": "Clock Tower Feeder Smart Timer Sync", "description": "Recalibrate astronomical dusk/dawn relay.", "priority": "Medium", "status": "Completed", "dept_id": "DEPT-LIGHT", "contractor_id": "CON-105", "asset_id": "AST-LIGHT-402", "complaint_ids": ["CMP-2026-045"], "due_date": "2026-11-22", "created_at": "2026-11-18T10:00:00+00:00", "completed_at": "2026-11-19T14:00:00+00:00", "repair_notes": "Firmware clock synced.", "completion_summary": "Verified dusk switch-on timing over 48 hours."},
    {"id": "WO-2026-501", "title": "KPHB Compactor Bay Extra Clearance & Hydraulic Check", "description": "Clear overflow backlog and test compactor ram pressure.", "priority": "High", "status": "In Progress", "dept_id": "DEPT-WASTE", "contractor_id": "CON-102", "asset_id": "AST-WASTE-501", "complaint_ids": ["CMP-2026-046"], "due_date": "2026-12-11", "created_at": "2026-12-06T07:20:00+00:00", "repair_notes": "Secondary tipper deployed.", "completion_summary": ""},
    {"id": "WO-2026-601", "title": "KBR Perimeter Steel Railing Fabrication & Anchoring", "description": "Replace 12m damaged pedestrian guardrail at Gate 2.", "priority": "Medium", "status": "In Progress", "dept_id": "DEPT-ROADS", "contractor_id": "CON-103", "asset_id": "AST-CIVIC-601", "complaint_ids": ["CMP-2026-049"], "due_date": "2026-12-19", "created_at": "2026-12-01T15:00:00+00:00", "repair_notes": "Fabrication complete; site grouting scheduled.", "completion_summary": ""},
]


def seed_database(force_reset: bool = False) -> dict:
    adapter.connect()
    adapter.initialize_schema()

    if force_reset:
        adapter.clear_database()
        adapter.initialize_schema()

    existing = adapter.execute("MATCH (c:Complaint) RETURN count(c) AS cnt")
    if existing and existing[0]["cnt"] > 0 and not force_reset:
        logger.info("Relate already contains %d complaints; skipping duplicate seeding.", existing[0]["cnt"])
        return {"seeded": False, "existing_complaints": existing[0]["cnt"]}

    logger.info("Seeding CIVICROOT synthetic Hyderabad-inspired graph dataset into Relate...")

    # 1. Neighbourhoods
    for nb in NEIGHBOURHOODS:
        adapter.execute(
            """
            MERGE (n:Neighbourhood {id: $id})
            SET n.name = $name, n.zone = $zone,
                n.population_estimate = $pop,
                n.center_lat = $lat, n.center_lng = $lng,
                n.is_synthetic = true
            """,
            {
                "id": nb["id"],
                "name": nb["name"],
                "zone": nb["zone"],
                "pop": nb["population_estimate"],
                "lat": nb["center_lat"],
                "lng": nb["center_lng"],
            },
            write=True,
        )

    # 2. Departments
    for d in DEPARTMENTS:
        adapter.execute(
            """
            MERGE (d:Department {id: $id})
            SET d.name = $name, d.code = $code,
                d.head_title = $head_title, d.sla_hours = $sla_hours,
                d.is_synthetic = true
            """,
            d,
            write=True,
        )

    # 3. Contractors
    for k in CONTRACTORS:
        adapter.execute(
            """
            MERGE (k:Contractor {id: $id})
            SET k.name = $name, k.specialty = $specialty,
                k.license_code = $license_code, k.rating = $rating,
                k.active_contracts = $active_contracts,
                k.is_synthetic = true
            """,
            k,
            write=True,
        )

    # 4. Infrastructure Systems
    for inf in INFRASTRUCTURES:
        adapter.execute(
            """
            MERGE (i:Infrastructure {id: $id})
            SET i.name = $name, i.system_type = $system_type,
                i.network_tier = $network_tier, i.description = $description,
                i.is_synthetic = true
            """,
            inf,
            write=True,
        )

    # 5. PublicAssets + Locations + MAINTAINED_BY + PART_OF + LOCATED_IN
    for a in ASSETS:
        loc_id = f"LOC-{a['id']}"
        adapter.execute(
            """
            MERGE (l:Location {id: $loc_id})
            SET l.name = $loc_name, l.address = $loc_name,
                l.neighbourhood = $nb, l.latitude = $lat, l.longitude = $lng,
                l.is_synthetic = true
            WITH l
            MATCH (n:Neighbourhood {name: $nb})
            MERGE (l)-[:BELONGS_TO]->(n)
            """,
            {
                "loc_id": loc_id,
                "loc_name": a["location_name"],
                "nb": a["neighbourhood"],
                "lat": a["latitude"],
                "lng": a["longitude"],
            },
            write=True,
        )
        adapter.execute(
            """
            MERGE (a:PublicAsset {id: $id})
            SET a.name = $name, a.asset_type = $asset_type,
                a.infrastructure_type = $infrastructure_type,
                a.status = $status, a.condition = $condition,
                a.installed_year = $installed_year, a.last_inspected = $last_inspected,
                a.latitude = $latitude, a.longitude = $longitude,
                a.neighbourhood = $neighbourhood, a.capacity_or_spec = $capacity_or_spec,
                a.is_synthetic = true
            WITH a
            MATCH (l:Location {id: $loc_id})
            MATCH (d:Department {id: $dept_id})
            MATCH (i:Infrastructure {id: $infra_id})
            MERGE (a)-[:LOCATED_IN]->(l)
            MERGE (a)-[:MAINTAINED_BY]->(d)
            MERGE (a)-[:PART_OF]->(i)
            """,
            {**a, "loc_id": loc_id, "dept_id": a["department_id"], "infra_id": a["infra_id"]},
            write=True,
        )
        # Scenario 1 & 3 assets serve multiple departments operationally
        if a["id"] == "AST-PIPE-101":
            adapter.execute(
                """
                MATCH (a:PublicAsset {id: 'AST-PIPE-101'}), (d:Department {id: 'DEPT-ROADS'})
                MERGE (a)-[:MAINTAINED_BY]->(d)
                """,
                write=True,
            )

    # 6. RepairRecords + ADDRESSES + PERFORMED
    for rep in REPAIR_RECORDS:
        adapter.execute(
            """
            MERGE (r:RepairRecord {id: $id})
            SET r.summary = $summary, r.repair_date = $repair_date,
                r.outcome = $outcome, r.cost_inr = $cost_inr,
                r.notes = $notes, r.is_synthetic = true
            WITH r
            MATCH (a:PublicAsset {id: $asset_id})
            MATCH (k:Contractor {id: $contractor_id})
            MERGE (r)-[:ADDRESSES]->(a)
            MERGE (k)-[:PERFORMED]->(r)
            """,
            rep,
            write=True,
        )

    # 7. Complaints + OCCURRED_AT + BELONGS_TO + RELATED_TO
    complaints = _build_demo_complaints()
    for c in complaints:
        adapter.execute(
            """
            MERGE (c:Complaint {id: $id})
            SET c.title = $title, c.description = $description,
                c.category = $category, c.severity = $severity,
                c.status = $status, c.neighbourhood = $neighbourhood,
                c.address = $address, c.latitude = $latitude, c.longitude = $longitude,
                c.reported_at = $reported_at, c.resolved_at = $resolved_at,
                c.extracted_infrastructure = $extracted_infrastructure,
                c.keywords = $keywords, c.is_recurring = $is_recurring,
                c.is_synthetic = true
            """,
            {
                "id": c["id"],
                "title": c["title"],
                "description": c["description"],
                "category": c["category"],
                "severity": c["severity"],
                "status": c["status"],
                "neighbourhood": c["neighbourhood"],
                "address": c["address"],
                "latitude": c["latitude"],
                "longitude": c["longitude"],
                "reported_at": c["reported_at"],
                "resolved_at": c["resolved_at"],
                "extracted_infrastructure": c["extracted_infrastructure"],
                "keywords": json.dumps(c["keywords"]),
                "is_recurring": c["is_recurring"],
            },
            write=True,
        )
        loc_id = f"LOC-{c['id']}"
        adapter.execute(
            """
            MATCH (c:Complaint {id: $cid})
            MERGE (l:Location {id: $loc_id})
            SET l.name = $addr, l.address = $addr,
                l.neighbourhood = $nb, l.latitude = $lat, l.longitude = $lng,
                l.is_synthetic = true
            MERGE (c)-[:OCCURRED_AT]->(l)
            """,
            {
                "cid": c["id"],
                "loc_id": loc_id,
                "addr": c["address"] or "Unspecified Location",
                "nb": c["neighbourhood"],
                "lat": c["latitude"],
                "lng": c["longitude"],
            },
            write=True,
        )
        if c["neighbourhood"]:
            adapter.execute(
                """
                MATCH (l:Location {id: $loc_id}), (n:Neighbourhood {name: $nb})
                MERGE (l)-[:BELONGS_TO]->(n)
                """,
                {"loc_id": loc_id, "nb": c["neighbourhood"]},
                write=True,
            )
        if c["asset_id"]:
            adapter.execute(
                """
                MATCH (c:Complaint {id: $cid}), (a:PublicAsset {id: $aid})
                MERGE (c)-[r:RELATED_TO]->(a)
                SET r.match_type = 'Corridor & Infrastructure Match',
                    r.confidence = 0.85,
                    r.rationale = 'Synthetic seeded infrastructure linkage'
                """,
                {"cid": c["id"], "aid": c["asset_id"]},
                write=True,
            )

    # 8. WorkOrders + ASSIGNED + CONTRACTED_FOR + RELATES_TO
    for wo in WORK_ORDERS:
        adapter.execute(
            """
            MERGE (w:WorkOrder {id: $id})
            SET w.title = $title, w.description = $description,
                w.priority = $priority, w.status = $status,
                w.due_date = $due_date, w.created_at = $created_at,
                w.completed_at = $completed_at,
                w.repair_notes = $repair_notes,
                w.completion_summary = $completion_summary,
                w.department_id = $dept_id,
                w.contractor_id = $contractor_id,
                w.asset_id = $asset_id,
                w.is_synthetic = true
            WITH w
            MATCH (d:Department {id: $dept_id})
            MERGE (d)-[:ASSIGNED]->(w)
            """,
            {
                **wo,
                "completed_at": wo.get("completed_at"),
            },
            write=True,
        )
        if wo.get("contractor_id"):
            adapter.execute(
                """
                MATCH (w:WorkOrder {id: $wid}), (k:Contractor {id: $kid})
                MERGE (k)-[:CONTRACTED_FOR]->(w)
                """,
                {"wid": wo["id"], "kid": wo["contractor_id"]},
                write=True,
            )
        for cid in wo["complaint_ids"]:
            adapter.execute(
                """
                MATCH (w:WorkOrder {id: $wid}), (c:Complaint {id: $cid})
                MERGE (w)-[:RELATES_TO]->(c)
                """,
                {"wid": wo["id"], "cid": cid},
                write=True,
            )

    # 9. Run real graph-powered Investigations for the 3 core scenarios!
    inv1 = run_investigation(
        adapter,
        complaint_id="CMP-2026-001",
        custom_title="Suspected 450mm Trunk Feeder Main Failure (West-Central Corridor)",
        persist=True,
        fixed_investigation_id="INV-2026-PIPE-01",
    )
    inv2 = run_investigation(
        adapter,
        complaint_id="CMP-2026-019",
        custom_title="Recurring Arterial Sub-Base Fatigue (Madhapur–Kukatpally Link)",
        persist=True,
        fixed_investigation_id="INV-2026-ROAD-02",
    )
    inv3 = run_investigation(
        adapter,
        complaint_id="CMP-2026-031",
        custom_title="Stormwater Trunk Box Culvert Bottleneck (Kukatpally–Secunderabad East)",
        persist=True,
        fixed_investigation_id="INV-2026-DRAIN-03",
    )

    # Link seeded WorkOrders to the generated Investigations
    for wo_id, inv_id in [
        ("WO-2026-101", inv1["id"]),
        ("WO-2026-102", inv1["id"]),
        ("WO-2026-103", inv1["id"]),
        ("WO-2026-201", inv2["id"]),
        ("WO-2026-202", inv2["id"]),
        ("WO-2026-203", inv2["id"]),
        ("WO-2026-301", inv3["id"]),
        ("WO-2026-302", inv3["id"]),
    ]:
        adapter.execute(
            """
            MATCH (w:WorkOrder {id: $wid}), (inv:Investigation {id: $inv_id})
            SET w.investigation_id = $inv_id
            MERGE (w)-[:LINKED_TO]->(inv)
            """,
            {"wid": wo_id, "inv_id": inv_id},
            write=True,
        )

    health = adapter.health_check()
    logger.info("Demo seeding complete: %s", health)
    return {"seeded": True, "complaints": len(complaints), "investigations": 3, "health": health}


if __name__ == "__main__":
    result = seed_database(force_reset="--force" in sys.argv)
    print(json.dumps(result, indent=2, default=str))
