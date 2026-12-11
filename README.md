# CIVICROOT

**The AI that finds the real cause of broken public services.**

CIVICROOT is an end-to-end civic intelligence and root-cause discovery platform that connects municipal citizen complaints, geographic locations, public infrastructure assets, maintenance repair histories, contractors, departments, and work orders inside a persistent **Neo4j Relate** graph database.

> **Synthetic Demo Notice:** All preloaded municipal locations, complaints, public assets, departments, and contractor records are clearly labeled **synthetic Hyderabad-inspired demonstration data** and do not represent verified real-world municipal records. Furthermore, discovered graph relationships represent **investigative hypotheses**, not proof of physical causation.

---

## Problem Statement

Municipalities receive hundreds of disconnected tickets about water leakage, potholes, overflowing drains, streetlight outages, and waste collection delays. Conventional ticketing systems treat each complaint in isolation—even when 18 complaints across 5 neighbourhoods stem from one deteriorating underground trunk main or repeated road patches fail because of an unaddressed sub-base moisture fault.

## Solution

CIVICROOT stores every entity and relationship in a persistent **Neo4j Relate** Cypher graph on disk (`backend/data/civicroot.rl`). An explainable multi-hop investigation engine combines spatial proximity (`point.distance`), shared infrastructure traversal, and prior repair-failure analysis to surface candidate root causes, quantify transparent priority scores, highlight missing verification data, and generate actionable departmental recommendations.

---

## Key Features

1. **Executive Overview Dashboard**: Live KPIs (total, open, resolved complaints, active investigations, recurring issues, high-priority risks, average resolution time), trend charts, category & neighbourhood breakdowns, department workload, and critical unresolved alerts.
2. **Complaint Management & AI Extraction**: Submit complaints with deterministic rule-based + Relate-context NLP extraction (category, infrastructure type, neighbourhood, severity indicators, keywords, candidate assets, and possible related complaints) editable by the operator before persistence. Optional Gemini enrichment (`GEMINI_API_KEY`) is supported server-side without ever blocking offline/keyless operation.
3. **Complaint-to-Cause Discovery Engine**: Trigger investigations from a complaint, neighbourhood, or complaint group. Computes transparent priority breakdowns (0–100), heuristic confidence explanations, confirmed vs. inferred evidence, missing information warnings, and resolution recommendations.
4. **Interactive Infrastructure Graph Explorer**: Force-directed SVG explorer backed by `/api/v1/graph` with investigation filtering, relationship-type filtering, drag/zoom/pan, live node expansion (`/api/v1/graph/expand/{id}`), and shortest-path tracing (`/api/v1/graph/path`).
5. **Geographic Intelligence (OpenStreetMap)**: Interactive Leaflet map rendering complaint markers, public assets, spatial complaint clusters, and suspected corridor zones with category filters and click-to-inspect panels.
6. **Work Orders & Maintenance History**: Create and update work orders linked to complaints, investigations, departments, and contractors. Completing a work order automatically appends a persistent `RepairRecord` to the asset's Relate history.
7. **Analytics & CSV Export**: Category, neighbourhood, department throughput, repair outcome, and recurring-asset hotspot reports with one-click CSV export (`/api/v1/analytics/export`).

---

## Architecture

```
+-----------------------------------------------------------------------+
|                       Browser (React + Vite + TS)                     |
|  Overview · Complaints · Investigations · Graph · Map · Work Orders   |
+-----------------------------------+-----------------------------------+
                                    | HTTP /api/v1/*
                                    v
+-----------------------------------------------------------------------+
|               Node/Express Gateway (server.ts, Port 3000)             |
|  · Serves Vite/dist frontend                                          |
|  · Optional server-side Gemini enhancement (/api/v1/ai/*)             |
|  · Reverse-proxies /api/* -> FastAPI (Port 8000)                      |
+-----------------------------------+-----------------------------------+
                                    |
                                    v
+-----------------------------------------------------------------------+
|               FastAPI + Pydantic Backend (Port 8000)                  |
|  · REST APIs (/api/v1/*)                                              |
|  · AI Complaint Extractor (app/intelligence/extractor.py)             |
|  · Investigation Engine & Scoring (app/intelligence/)                 |
|  · Relate Database Adapter (app/database/relate_adapter.py)           |
+-----------------------------------+-----------------------------------+
                                    | Embedded Cypher Engine
                                    v
+-----------------------------------------------------------------------+
|             Neo4j Relate Persistent Store (civicroot.rl)              |
|  180+ Nodes · 330+ Relationships · Constraints · Spatial point()      |
+-----------------------------------------------------------------------+
```

---

## Relate Graph Model

### Node Labels
- `Complaint`, `Location`, `Neighbourhood`, `PublicAsset`, `Infrastructure`, `RepairRecord`, `Contractor`, `Department`, `WorkOrder`, `Investigation`

### Relationships
- `(:Complaint)-[:OCCURRED_AT]->(:Location)`
- `(:Location)-[:BELONGS_TO]->(:Neighbourhood)`
- `(:Complaint)-[:RELATED_TO]->(:PublicAsset)`
- `(:PublicAsset)-[:LOCATED_IN]->(:Location)`
- `(:PublicAsset)-[:MAINTAINED_BY]->(:Department)`
- `(:PublicAsset)-[:PART_OF]->(:Infrastructure)`
- `(:RepairRecord)-[:ADDRESSES]->(:PublicAsset)`
- `(:Contractor)-[:PERFORMED]->(:RepairRecord)`
- `(:Department)-[:ASSIGNED]->(:WorkOrder)`
- `(:Contractor)-[:CONTRACTED_FOR]->(:WorkOrder)`
- `(:WorkOrder)-[:RELATES_TO]->(:Complaint)`
- `(:WorkOrder)-[:LINKED_TO]->(:Investigation)`
- `(:Investigation)-[:INCLUDES]->(:Complaint)`
- `(:Investigation)-[:SUSPECTS]->(:PublicAsset)`

### Example Cypher Queries Executed in Relate

**1. Spatial nearby complaint discovery:**
```cypher
MATCH (c:Complaint)
WHERE c.latitude IS NOT NULL AND c.longitude IS NOT NULL
WITH c, point.distance(
  point({latitude: c.latitude, longitude: c.longitude}),
  point({latitude: $lat, longitude: $lng})
) AS distance_m
WHERE distance_m <= $radius
RETURN c, round(distance_m) AS distance_m
ORDER BY distance_m ASC
```

**2. Multi-hop asset, repair, contractor, and department traversal:**
```cypher
MATCH (c:Complaint)-[:RELATED_TO]->(a:PublicAsset {id: $aid})
OPTIONAL MATCH (rep:RepairRecord)-[:ADDRESSES]->(a)<-[:PERFORMED]-(k:Contractor)
OPTIONAL MATCH (a)-[:MAINTAINED_BY]->(d:Department)
RETURN c, a, rep, k, d
```

**3. Shortest path discovery between any two civic entities:**
```cypher
MATCH (a {id: $src}), (b {id: $tgt})
MATCH p = shortestPath((a)-[*..6]-(b))
RETURN p
```

---

## Investigation Methodology & Scoring

Priority Score (`0–100`) is transparently calculated from six configurable weights:
- **Related Complaint Volume** (max 25 pts): `2.0 * count`
- **Geographic Neighbourhood Spread** (max 15 pts): `3.0 * affected_neighbourhoods`
- **Severity Profile** (max 20 pts): weighted average of Critical/High/Medium/Low
- **Recurrence & Reopened Incidents** (max 15 pts): `2.5 * recurring_count`
- **Prior Unsuccessful Repairs** (max 15 pts): `5.0 * failed_or_temporary_repairs`
- **Unresolved Age & Safety Exposure** (max 10 pts)

Levels: `Critical` (`>=75`), `High` (`55–74`), `Medium` (`35–54`), `Low` (`<35`).

Confidence (`0.12–0.92`) is explicitly documented as a **heuristic structural alignment score**—not a statistical probability—and penalizes missing GPS coordinates or unlinked assets.

---

## Setup, Database Initialization & Running

### 1. Environment Variables
Copy `.env.example` to `.env` if customizing paths or enabling optional Gemini enhancement:
```bash
cp .env.example .env
```

### 2. Python Backend Setup
```bash
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
```

### 3. Database Initialization, Seeding & Reset
```bash
# Initialize schema constraints & indexes
backend/.venv/bin/python backend/scripts/init_db.py

# Seed synthetic demo dataset (safe & idempotent)
backend/.venv/bin/python backend/scripts/seed_data.py

# Reset and re-seed from scratch
backend/.venv/bin/python backend/scripts/reset_db.py

# Verify Relate persistence & traversal
backend/.venv/bin/python backend/scripts/verify_relate.py
```

### 4. Start Full-Stack Application
```bash
npm install
npm run dev
```
This starts the Express gateway on `http://localhost:3000`, automatically spawns FastAPI + Relate on `127.0.0.1:8000`, and serves the React application.

To run the backend standalone:
```bash
cd backend && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
```

---

## REST API Endpoints (`/api/v1`)

- `GET /api/v1/health` — Relate health, node/edge counts, disk size
- `GET /api/v1/dashboard` — Executive KPIs and chart series
- `GET /api/v1/complaints` — Search, filter, paginate complaints
- `POST /api/v1/complaints/extract` — AI complaint extraction + Relate matching
- `POST /api/v1/complaints` — Create complaint & graph linkages
- `GET /api/v1/complaints/{id}` — Full detail, nearby complaints, asset & repair history
- `PATCH /api/v1/complaints/{id}` — Update status, severity, asset linkage
- `GET /api/v1/investigations` — List investigations
- `POST /api/v1/investigations/run` — Execute real Relate multi-hop root-cause discovery
- `GET /api/v1/investigations/{id}` — Full investigation evidence, scores, recommendations
- `GET /api/v1/graph` · `GET /api/v1/graph/expand/{node_id}` · `GET /api/v1/graph/path` — Graph explorer APIs
- `GET /api/v1/map` — Spatial markers, assets, clusters, suspected corridor zones
- `GET /api/v1/work-orders` · `POST /api/v1/work-orders` · `PATCH /api/v1/work-orders/{id}` — Work order management
- `GET /api/v1/analytics` · `GET /api/v1/analytics/export` — Aggregated analytics & CSV export
- `GET /api/v1/reference` · `POST /api/v1/admin/reset-demo` — Reference lists & demo reset

---

## Testing

```bash
# Backend integration & Relate persistence tests
backend/.venv/bin/pytest -v backend/app/tests/test_civicroot.py

# Frontend TypeScript check & production build
npm run lint
npm run build
```

---

## Limitations & Future Improvements

- **Synthetic Data Scope**: All seeded entities use synthetic Hyderabad-inspired coordinates and municipal structures.
- **Causal Epistemology**: Graph correlations and spatial proximity cannot independently prove underground physical failures; field sensor checks (acoustic, CCTV, pressure logging) remain essential.
- **Future Improvements**: Real-time SCADA/IoT pressure sensor ingestion, municipal GIS shapefile import, and role-based multi-department authentication.
