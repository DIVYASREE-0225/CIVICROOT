# CIVICROOT
### The AI that finds the real cause of broken public services.

CIVICROOT is an end-to-end civic intelligence and root-cause discovery platform that connects municipal citizen complaints, geographic locations, public infrastructure assets, maintenance repair histories, contractors, departments, and work orders inside a persistent **Neo4j Relate** graph database.

> **Synthetic Demo Notice:** All preloaded municipal locations, complaints, public assets, departments, and contractor records are clearly labeled synthetic Hyderabad-inspired demonstration data. They do not represent verified real-world municipal records. Discovered graph relationships represent investigative hypotheses, not proof of physical causation.

---

## Demo Video

Watch CIVICROOT in action: **[Add your 1–2 minute demo video link here]**

## Problem Statement

Municipalities receive hundreds of disconnected tickets about water leakage, potholes, overflowing drains, streetlight outages, and waste collection delays.

Conventional ticketing systems treat each complaint in isolation, even when multiple complaints may stem from the same deteriorating infrastructure asset or repeated unsuccessful repair attempts.

As a result, authorities may repeatedly fix visible symptoms without understanding the broader underlying problem.

## Solution

CIVICROOT connects complaints, locations, neighbourhoods, infrastructure assets, departments, contractors, repair records, and work orders into a persistent graph.

It uses an explainable multi-hop investigation engine combining spatial proximity analysis (`point.distance`), shared infrastructure traversal, and previous repair-failure analysis to identify possible common causes.

The platform generates transparent priority scores, highlights supporting evidence and missing verification information, and provides actionable departmental recommendations.

---

## Key Features

1. **Executive Overview Dashboard:** Live KPIs for total, open, and resolved complaints, active investigations, recurring issues, high-priority risks, average resolution time, trend charts, category and neighbourhood breakdowns, department workload, and critical unresolved alerts.

2. **Complaint Management & AI Extraction:** Submit complaints with deterministic rule-based and Relate-context NLP extraction, identifying category, infrastructure type, neighbourhood, severity indicators, keywords, candidate assets, and potentially related complaints. Extracted information can be reviewed and edited before persistence. Optional Gemini enrichment (`GEMINI_API_KEY`) is supported server-side without blocking offline or keyless operation.

3. **Complaint-to-Cause Discovery Engine:** Trigger investigations from an individual complaint, neighbourhood, or complaint group. Computes transparent priority scores (0–100), heuristic confidence explanations, confirmed versus inferred evidence, missing information warnings, and resolution recommendations.

4. **Interactive Infrastructure Graph Explorer:** Force-directed SVG graph explorer backed by `/api/v1/graph`, with investigation filtering, relationship-type filtering, drag, zoom, pan, live node expansion, and shortest-path tracing.

5. **Geographic Intelligence (OpenStreetMap):** Interactive Leaflet map displaying complaint markers, public assets, spatial complaint clusters, and suspected corridor zones with category filters and click-to-inspect panels.

6. **Work Orders & Maintenance History:** Create and update work orders linked to complaints, investigations, departments, and contractors. Completing a work order automatically appends a persistent `RepairRecord` to the asset's Relate history.

7. **Analytics & CSV Export:** Category, neighbourhood, department throughput, repair outcome, and recurring-asset hotspot reports with one-click CSV export.

---

## Architecture

```text
+-----------------------------------------------------------------------+
|                       Browser (React + Vite + TS)                     |
|  Overview | Complaints | Investigations | Graph | Map | Work Orders   |
+-----------------------------------+-----------------------------------+
                                    |
                                    | HTTP /api/v1/*
                                    v
+-----------------------------------------------------------------------+
|               Node/Express Gateway (server.ts, Port 3000)             |
|  - Serves Vite/dist frontend                                          |
|  - Optional server-side Gemini enhancement (/api/v1/ai/*)             |
|  - Reverse-proxies /api/* to FastAPI (Port 8000)                      |
+-----------------------------------+-----------------------------------+
                                    |
                                    v
+-----------------------------------------------------------------------+
|               FastAPI + Pydantic Backend (Port 8000)                  |
|  - REST APIs (/api/v1/*)                                              |
|  - AI Complaint Extractor                                             |
|  - Investigation Engine & Scoring                                     |
|  - Relate Database Adapter                                           |
+-----------------------------------+-----------------------------------+
                                    |
                                    | Embedded Cypher Engine
                                    v
+-----------------------------------------------------------------------+
|             Neo4j Relate Persistent Store (civicroot.rl)              |
|               Persistent graph storage on disk                       |
+-----------------------------------------------------------------------+
```

---

## How and Why We Use Neo4j Relate

**Database:** Neo4j Relate 1.6.0

**Storage Mode:** Persistent single-file storage.

**Persistent Store Path:** `backend/data/civicroot.rl`

### Why Neo4j Relate?

CIVICROOT is fundamentally a relationship-driven application. A single civic complaint can connect to a geographic location, neighbourhood, infrastructure asset, department, contractor, previous repair record, and work order.

Traditional ticket-based systems often make these connections difficult to explore across multiple records.

Neo4j Relate allows CIVICROOT to represent these entities as graph nodes and their connections as relationships. Its Cypher query capabilities support multi-hop graph traversal, spatial proximity analysis, shortest-path discovery, and connected-context investigation.

We chose Relate's embedded architecture because it integrates directly into our backend without requiring a separately managed graph database server.

Persistent single-file storage ensures that the graph can be retained across application restarts and inspected by developers and hackathon judges.

The FastAPI backend interacts with Relate through:

`backend/app/database/relate_adapter.py`

### What the Graph Models

The graph represents the relationships between civic complaints, public infrastructure, maintenance activities, and investigations.

---

## Relate Graph Model

### Node Labels

- `Complaint`
- `Location`
- `Neighbourhood`
- `PublicAsset`
- `Infrastructure`
- `RepairRecord`
- `Contractor`
- `Department`
- `WorkOrder`
- `Investigation`

### Relationships

```cypher
(:Complaint)-[:OCCURRED_AT]->(:Location)

(:Location)-[:BELONGS_TO]->(:Neighbourhood)

(:Complaint)-[:RELATED_TO]->(:PublicAsset)

(:PublicAsset)-[:LOCATED_IN]->(:Location)

(:PublicAsset)-[:MAINTAINED_BY]->(:Department)

(:PublicAsset)-[:PART_OF]->(:Infrastructure)

(:RepairRecord)-[:ADDRESSES]->(:PublicAsset)

(:Contractor)-[:PERFORMED]->(:RepairRecord)

(:Department)-[:ASSIGNED]->(:WorkOrder)

(:Contractor)-[:CONTRACTED_FOR]->(:WorkOrder)

(:WorkOrder)-[:RELATES_TO]->(:Complaint)

(:WorkOrder)-[:LINKED_TO]->(:Investigation)

(:Investigation)-[:INCLUDES]->(:Complaint)

(:Investigation)-[:SUSPECTS]->(:PublicAsset)
```

### Example Cypher Queries Executed in Relate

**1. Spatial Nearby Complaint Discovery**

Find complaints within a specified distance from a given location.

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

**2. Multi-hop Asset, Repair, Contractor, and Department Traversal**

Explore connected complaints, assets, repair records, contractors, and departments.

```cypher
MATCH (c:Complaint)-[:RELATED_TO]->(a:PublicAsset {id: $aid})
OPTIONAL MATCH (rep:RepairRecord)-[:ADDRESSES]->(a)<-[:PERFORMED]-(k:Contractor)
OPTIONAL MATCH (a)-[:MAINTAINED_BY]->(d:Department)
RETURN c, a, rep, k, d
```

**3. Shortest Path Discovery**

Discover a graph path between two civic entities.

```cypher
MATCH (a {id: $src}), (b {id: $tgt})
MATCH p = shortestPath((a)-[*..6]-(b))
RETURN p
```

---

## Investigation Methodology & Scoring

CIVICROOT calculates a transparent priority score between 0 and 100 using six configurable factors:

| Factor | Maximum Points |
|---|---:|
| Related Complaint Volume | 25 |
| Geographic Neighbourhood Spread | 15 |
| Severity Profile | 20 |
| Recurrence & Reopened Incidents | 15 |
| Prior Unsuccessful Repairs | 15 |
| Unresolved Age & Safety Exposure | 10 |

### Scoring Rules

- Related Complaint Volume: `2.0 × complaint count`
- Geographic Neighbourhood Spread: `3.0 × affected neighbourhoods`
- Severity Profile: Weighted average of Critical, High, Medium, and Low.
- Recurrence & Reopened Incidents: `2.5 × recurring count`
- Prior Unsuccessful Repairs: `5.0 × failed or temporary repairs`
- Unresolved Age & Safety Exposure: Based on unresolved age and safety exposure.

**Priority Levels:**

- Critical: `>=75`
- High: `55–74`
- Medium: `35–54`
- Low: `<35`

Confidence (`0.12–0.92`) is a heuristic structural alignment score, not a statistical probability. It accounts for connected evidence and penalizes missing GPS coordinates or unlinked assets.

These scores help prioritize investigations; they do not independently establish physical causation.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, Vite, TypeScript |
| Styling | Tailwind CSS, Lucide |
| Backend | Python, FastAPI, Pydantic |
| Gateway | Node.js, Express |
| Graph Database | Neo4j Relate 1.6.0 |
| Maps | React Leaflet, OpenStreetMap |
| Analytics | Recharts |
| Optional AI Enhancement | Gemini API |

---

## Setup and Running

### Prerequisites

- Python 3.10+ (use a version supported by the project dependencies).
- Node.js and npm.
- Git.

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR-GITHUB-USERNAME/CIVICROOT.git
cd CIVICROOT
```

Replace `YOUR-GITHUB-USERNAME` with your GitHub username.

### 2. Environment Variables

Copy `.env.example` to `.env` if customizing paths or enabling optional Gemini enhancement.

```bash
cp .env.example .env
```

For Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Gemini API integration is optional. The core complaint extraction functionality supports keyless operation.

Never commit actual API keys, tokens, or credentials.

### 3. Python Backend Setup

**Linux / macOS:**

```bash
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
```

**Windows PowerShell:**

```powershell
py -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

### 4. Database Initialization and Seeding

CIVICROOT uses Neo4j Relate persistent storage.

Initialize schema constraints and indexes:

**Linux / macOS:**

```bash
backend/.venv/bin/python backend/scripts/init_db.py
```

**Windows PowerShell:**

```powershell
backend\.venv\Scripts\python.exe backend\scripts\init_db.py
```

Seed the synthetic demonstration dataset:

**Linux / macOS:**

```bash
backend/.venv/bin/python backend/scripts/seed_data.py
```

**Windows PowerShell:**

```powershell
backend\.venv\Scripts\python.exe backend\scripts\seed_data.py
```

Verify Relate persistence and graph traversal:

**Linux / macOS:**

```bash
backend/.venv/bin/python backend/scripts/verify_relate.py
```

**Windows PowerShell:**

```powershell
backend\.venv\Scripts\python.exe backend\scripts\verify_relate.py
```

To reset and reseed the database from scratch, use the reset script only when you intentionally want to replace the existing demonstration data:

```bash
backend/.venv/bin/python backend/scripts/reset_db.py
```

### 5. Start the Full-Stack Application

From the project root:

```bash
npm install
npm run dev
```

This starts the Express gateway on:

`http://localhost:3000`

The gateway automatically spawns FastAPI and Relate on:

`http://127.0.0.1:8000`

The React application is served through the gateway.

### Run the Backend Independently

If you want to run FastAPI separately:

```bash
cd backend
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
```

On Windows PowerShell:

```powershell
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

---

## Persistent Database Location

CIVICROOT uses a persistent single-file Relate database.

**Database file:**

```text
backend/data/civicroot.rl
```

The database stores the connected civic graph, including complaints, locations, infrastructure assets, maintenance records, departments, contractors, work orders, and investigations.

Unlike an in-memory database, persistent storage allows graph data to survive application restarts.

The database initialization and seeding scripts are provided to help reproduce the demonstration graph when setting up the application.

---

## REST API Endpoints

Base path: `/api/v1`

| Endpoint | Description |
|---|---|
| `GET /health` | Relate health, node/edge counts, disk size |
| `GET /dashboard` | Executive KPIs and chart series |
| `GET /complaints` | Search, filter, paginate complaints |
| `POST /complaints/extract` | AI complaint extraction and Relate matching |
| `POST /complaints` | Create complaint and graph linkages |
| `GET /complaints/{id}` | Complaint detail, nearby complaints, asset and repair history |
| `PATCH /complaints/{id}` | Update complaint status, severity, asset linkage |
| `GET /investigations` | List investigations |
| `POST /investigations/run` | Execute Relate multi-hop root-cause discovery |
| `GET /investigations/{id}` | Investigation evidence, scores, recommendations |
| `GET /graph` | Graph explorer data |
| `GET /graph/expand/{node_id}` | Expand graph nodes |
| `GET /graph/path` | Shortest-path tracing |
| `GET /map` | Spatial markers, assets, clusters, suspected corridor zones |
| `GET /work-orders` | List work orders |
| `POST /work-orders` | Create work orders |
| `PATCH /work-orders/{id}` | Update work orders |
| `GET /analytics` | Aggregated analytics |
| `GET /analytics/export` | CSV export |
| `GET /reference` | Reference lists |
| `POST /admin/reset-demo` | Reset demonstration data |

---

## Testing

### Backend Integration and Relate Persistence Tests

```bash
backend/.venv/bin/pytest -v backend/app/tests/test_civicroot.py
```

### Frontend TypeScript Check and Production Build

```bash
npm run lint
npm run build
```

Run the tests and document their actual results before submitting.

---

## Limitations & Future Improvements

- **Synthetic Data Scope:** All seeded entities use synthetic Hyderabad-inspired coordinates and municipal structures.
- **Causal Verification:** Graph correlations and spatial proximity cannot independently prove underground physical failures. Field inspections, acoustic checks, CCTV, and pressure logging remain essential.
- **Future Improvements:** Real-time SCADA/IoT pressure sensor ingestion, municipal GIS shapefile import, and role-based multi-department authentication.

---

## Hackathon

Built for the **Neo4j Relate Hackathon**.

**GitHub Topics:** `relate`, `relate-neo4j-hackathon`

**Core Idea:** Transform disconnected civic complaints into connected evidence to help authorities investigate possible underlying infrastructure problems.

