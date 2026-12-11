import os
import sys
import tempfile
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[2]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database.relate_adapter import RelateAdapter
from app.main import app
import app.api.routes as routes_mod
import app.main as main_mod
from scripts import seed_data as seed_mod


@pytest.fixture()
def client():
    with tempfile.TemporaryDirectory() as td:
        db_path = os.path.join(td, "test_civicroot.rl")
        test_adapter = RelateAdapter(db_path=db_path)

        orig_routes_adapter = routes_mod.adapter
        orig_main_adapter = main_mod.adapter
        orig_seed_adapter = seed_mod.adapter

        routes_mod.adapter = test_adapter
        main_mod.adapter = test_adapter
        seed_mod.adapter = test_adapter

        try:
            with TestClient(app) as tc:
                yield tc, db_path
        finally:
            test_adapter.close()
            routes_mod.adapter = orig_routes_adapter
            main_mod.adapter = orig_main_adapter
            seed_mod.adapter = orig_seed_adapter


def test_health_and_seeded_dashboard(client):
    tc, db_path = client
    res = tc.get("/api/v1/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "healthy"
    assert data["persistent"] is True
    assert data["node_count"] > 100
    assert os.path.exists(db_path)

    dash = tc.get("/api/v1/dashboard")
    assert dash.status_code == 200
    d = dash.json()
    assert d["kpis"]["total_complaints"] >= 54
    assert d["kpis"]["active_investigations"] >= 3
    assert len(d["by_category"]) >= 5
    assert len(d["by_neighbourhood"]) >= 5


def test_complaint_extract_create_get_patch_and_persistence(client):
    tc, _ = client
    ext = tc.post(
        "/api/v1/complaints/extract",
        json={
            "title": "Water leak in Green Park",
            "description": "Water has been leaking continuously near the main road in Green Park for three days.",
        },
    )
    assert ext.status_code == 200
    e = ext.json()
    assert e["suggested_category"] == "Water leakage"
    assert "Water" in e["infrastructure_type"]
    assert e["detected_neighbourhood"] == "Green Park"
    assert "pipeline" in e["keywords"] or "leakage" in e["keywords"]

    created = tc.post(
        "/api/v1/complaints",
        json={
            "title": "New leak near Madhapur Cyber Gateway",
            "description": "Continuous clean water leakage along main road near Cyber Gateway.",
            "category": "Water leakage",
            "severity": "High",
            "neighbourhood": "Madhapur",
            "address": "Cyber Gateway Main Rd",
            "latitude": 17.4419,
            "longitude": 78.3956,
        },
    )
    assert created.status_code == 201
    c_detail = created.json()
    cid = c_detail["complaint"]["id"]
    assert cid.startswith("CMP-2026-")
    assert len(c_detail["nearby_complaints"]) >= 1

    fetched = tc.get(f"/api/v1/complaints/{cid}")
    assert fetched.status_code == 200
    assert fetched.json()["complaint"]["title"] == "New leak near Madhapur Cyber Gateway"

    updated = tc.patch(
        f"/api/v1/complaints/{cid}",
        json={"status": "Resolved", "notes": "Patched valve gland"},
    )
    assert updated.status_code == 200
    assert updated.json()["complaint"]["status"] == "Resolved"
    assert updated.json()["complaint"]["resolved_at"] is not None


def test_investigation_discovery_and_graph_traversal(client):
    tc, _ = client
    invs = tc.get("/api/v1/investigations").json()["items"]
    assert len(invs) >= 3

    # Trigger fresh investigation from a complaint in Scenario 1
    run_res = tc.post(
        "/api/v1/investigations/run",
        json={"complaint_id": "CMP-2026-004", "radius_meters": 700},
    )
    assert run_res.status_code == 201
    inv = run_res.json()
    assert inv["metrics"]["related_complaints"] >= 15
    assert inv["metrics"]["affected_neighbourhoods"] >= 4
    assert inv["metrics"]["failed_repairs"] >= 3
    assert len(inv["priority_breakdown"]) == 6
    assert len(inv["recommendations"]) >= 1
    assert "Unverified" in inv["confidence_level"] or "Hypothesis" in inv["confidence_level"]

    # Graph explorer & shortest path
    g = tc.get(f"/api/v1/graph?investigation_id={inv['id']}").json()
    assert len(g["nodes"]) >= 5
    assert len(g["edges"]) >= 4

    sp = tc.get("/api/v1/graph/path?source=CMP-2026-001&target=CON-101").json()
    assert sp["length"] >= 1


def test_map_work_orders_and_analytics_export(client):
    tc, _ = client
    m = tc.get("/api/v1/map").json()
    assert len(m["complaints"]) >= 50
    assert len(m["assets"]) >= 10
    assert len(m["clusters"]) >= 1

    wo_created = tc.post(
        "/api/v1/work-orders",
        json={
            "title": "Pressure step-test at Kavuri Hills",
            "description": "Isolate branch valve and record pressure.",
            "priority": "High",
            "department_id": "DEPT-WATER",
            "contractor_id": "CON-101",
            "complaint_ids": ["CMP-2026-001"],
            "investigation_id": "INV-2026-PIPE-01",
            "asset_id": "AST-PIPE-101",
            "due_date": "2026-12-20",
        },
    )
    assert wo_created.status_code == 201
    wo_id = wo_created.json()["id"]

    wo_updated = tc.patch(
        f"/api/v1/work-orders/{wo_id}",
        json={
            "status": "Completed",
            "completion_summary": "Verified gasket failure at joint 4B",
            "repair_outcome": "Resolved",
        },
    )
    assert wo_updated.status_code == 200
    assert wo_updated.json()["status"] == "Completed"

    an = tc.get("/api/v1/analytics")
    assert an.status_code == 200
    assert len(an.json()["recurring_asset_analysis"]) >= 3

    csv_res = tc.get("/api/v1/analytics/export")
    assert csv_res.status_code == 200
    assert "complaint_id,title,category" in csv_res.text
