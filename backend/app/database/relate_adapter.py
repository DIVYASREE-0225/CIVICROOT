import concurrent.futures
import json
import math
import os
import threading
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, TypeVar
import relate

from ..core.config import settings
from ..core.logging import logger
from .schema import SCHEMA_CONSTRAINTS, SCHEMA_INDEXES

T = TypeVar("T")


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    )
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def serialize_value(val: Any) -> Any:
    if isinstance(val, relate.Node):
        props = dict(val.properties)
        for k, v in list(props.items()):
            if isinstance(v, str) and (v.startswith("[") or v.startswith("{")):
                try:
                    props[k] = json.loads(v)
                except Exception:
                    pass
        return {
            "element_id": val.element_id,
            "labels": list(val.labels),
            "properties": props,
        }
    if isinstance(val, relate.Relationship):
        return {
            "element_id": val.element_id,
            "type": val.type,
            "start_node_element_id": val.start_node_element_id,
            "end_node_element_id": val.end_node_element_id,
            "properties": dict(val.properties),
        }
    if isinstance(val, relate.Path):
        return {
            "nodes": [serialize_value(n) for n in val.nodes],
            "relationships": [serialize_value(r) for r in val.relationships],
        }
    if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
        return None
    if isinstance(val, list):
        return [serialize_value(v) for v in val]
    if isinstance(val, dict):
        return {k: serialize_value(v) for k, v in val.items()}
    return val


def flatten_node(node: relate.Node) -> Dict[str, Any]:
    props = dict(node.properties)
    for k, v in list(props.items()):
        if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
            props[k] = None
        elif isinstance(v, str) and (
            (v.startswith("[") and v.endswith("]"))
            or (v.startswith("{") and v.endswith("}"))
        ):
            try:
                props[k] = json.loads(v)
            except Exception:
                pass
    props["_labels"] = list(node.labels)
    props["_element_id"] = node.element_id
    return props


class RelateAdapter:
    """Dedicated persistent Neo4j Relate graph database adapter with thread-affine single-worker execution."""

    def __init__(self, db_path: Optional[str] = None) -> None:
        self.db_path = db_path or settings.relate_db_path
        self._executor = concurrent.futures.ThreadPoolExecutor(
            max_workers=1, thread_name_prefix="relate-db"
        )
        self._worker_thread_id: Optional[int] = None
        self._conn: Optional[relate.Connection] = None
        self._closed = False

    def _run_on_db_thread(self, fn: Callable[[], T]) -> T:
        if threading.get_ident() == self._worker_thread_id:
            return fn()
        fut = self._executor.submit(fn)
        return fut.result()

    def _ensure_conn_on_thread(self) -> relate.Connection:
        self._worker_thread_id = threading.get_ident()
        if self._conn is None or self._conn.closed:
            if self.db_path != ":memory:":
                Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
            self._conn = relate.connect(self.db_path)
            logger.info("Connected to Relate graph database at %s", self.db_path)
        return self._conn

    def connect(self) -> None:
        if self._closed:
            self._executor = concurrent.futures.ThreadPoolExecutor(
                max_workers=1, thread_name_prefix="relate-db"
            )
            self._closed = False
        self._run_on_db_thread(self._ensure_conn_on_thread)

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True

        def _close():
            if self._conn is not None and not self._conn.closed:
                try:
                    self._conn.commit()
                    self._conn.flush()
                except Exception:
                    pass
                self._conn.close()
                self._conn = None

        self._run_on_db_thread(_close)
        self._executor.shutdown(wait=True)

    def execute(
        self, query: str, params: Optional[Dict[str, Any]] = None, write: bool = False
    ) -> List[Dict[str, Any]]:
        def _exec() -> List[Dict[str, Any]]:
            conn = self._ensure_conn_on_thread()
            result = conn.execute(query, params or {})
            rows = []
            for rec in result:
                row = {}
                for k in rec.keys():
                    val = rec[k]
                    if isinstance(val, relate.Node):
                        row[k] = flatten_node(val)
                    else:
                        row[k] = serialize_value(val)
                rows.append(row)
            if write:
                conn.commit()
                conn.flush()
            return rows

        return self._run_on_db_thread(_exec)

    def execute_graph(
        self, query: str, params: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        def _exec_graph() -> Dict[str, Any]:
            conn = self._ensure_conn_on_thread()
            result = conn.execute(query, params or {})
            rg = result.graph()
            nodes = []
            seen_nodes = set()
            for n in rg.nodes:
                if n.element_id in seen_nodes:
                    continue
                seen_nodes.add(n.element_id)
                flat = flatten_node(n)
                label = flat["_labels"][0] if flat["_labels"] else "Entity"
                nodes.append(
                    {
                        "id": flat.get("id") or n.element_id,
                        "element_id": n.element_id,
                        "label": label,
                        "display_name": flat.get("name")
                        or flat.get("title")
                        or flat.get("id")
                        or n.element_id,
                        "properties": flat,
                    }
                )
            node_el_to_uid = {n["element_id"]: n["id"] for n in nodes}
            edges = []
            seen_edges = set()
            for r in rg.relationships:
                if r.element_id in seen_edges:
                    continue
                seen_edges.add(r.element_id)
                src = node_el_to_uid.get(r.start_node_element_id)
                tgt = node_el_to_uid.get(r.end_node_element_id)
                if src and tgt:
                    edges.append(
                        {
                            "id": r.element_id,
                            "source": src,
                            "target": tgt,
                            "type": r.type,
                            "properties": dict(r.properties),
                        }
                    )
            return {"nodes": nodes, "edges": edges}

        return self._run_on_db_thread(_exec_graph)

    def initialize_schema(self) -> None:
        for stmt in SCHEMA_CONSTRAINTS + SCHEMA_INDEXES:
            self.execute(stmt, write=True)
        logger.info("Relate constraints and indexes verified.")

    def clear_database(self) -> None:
        self.execute("MATCH (n) DETACH DELETE n", write=True)
        logger.warning("Cleared all nodes and relationships in Relate store.")

    def health_check(self) -> Dict[str, Any]:
        try:
            row = self.execute(
                "MATCH (n) RETURN count(n) AS node_count"
            )
            rel_row = self.execute(
                "MATCH ()-[r]->() RETURN count(r) AS rel_count"
            )
            if self.db_path == ":memory:" or not os.path.exists(self.db_path):
                disk_bytes = 0
            elif os.path.isdir(self.db_path):
                disk_bytes = sum(
                    os.path.getsize(os.path.join(dirpath, fname))
                    for dirpath, _, filenames in os.walk(self.db_path)
                    for fname in filenames
                )
            else:
                disk_bytes = os.path.getsize(self.db_path)
            return {
                "status": "healthy",
                "engine": f"Neo4j Relate {getattr(relate, '__version__', '1.6.0')}",
                "db_path": self.db_path,
                "persistent": self.db_path != ":memory:",
                "disk_bytes": disk_bytes,
                "node_count": row[0]["node_count"] if row else 0,
                "relationship_count": rel_row[0]["rel_count"] if rel_row else 0,
            }
        except Exception as exc:
            logger.exception("Relate health check failed")
            return {
                "status": "error",
                "engine": "Neo4j Relate",
                "error": str(exc),
            }

    # --- Domain Graph Queries ---

    def find_nearby_complaints(
        self,
        latitude: Optional[float],
        longitude: Optional[float],
        radius_meters: float,
        exclude_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        if latitude is None or longitude is None:
            return []
        query = """
        MATCH (c:Complaint)
        WHERE c.latitude IS NOT NULL AND c.longitude IS NOT NULL
          AND ($exclude_id IS NULL OR c.id <> $exclude_id)
        WITH c, point.distance(
            point({latitude: c.latitude, longitude: c.longitude}),
            point({latitude: $lat, longitude: $lng})
        ) AS distance_m
        WHERE distance_m <= $radius
        RETURN c, round(distance_m) AS distance_m
        ORDER BY distance_m ASC
        """
        rows = self.execute(
            query,
            {
                "lat": float(latitude),
                "lng": float(longitude),
                "radius": float(radius_meters),
                "exclude_id": exclude_id,
            },
        )
        results = []
        for r in rows:
            comp = r["c"]
            comp["distance_m"] = r["distance_m"]
            results.append(comp)
        return results

    def find_nearby_assets(
        self,
        latitude: Optional[float],
        longitude: Optional[float],
        radius_meters: float = 900.0,
    ) -> List[Dict[str, Any]]:
        if latitude is None or longitude is None:
            return []
        query = """
        MATCH (a:PublicAsset)
        WHERE a.latitude IS NOT NULL AND a.longitude IS NOT NULL
        WITH a, point.distance(
            point({latitude: a.latitude, longitude: a.longitude}),
            point({latitude: $lat, longitude: $lng})
        ) AS distance_m
        WHERE distance_m <= $radius
        OPTIONAL MATCH (a)-[:MAINTAINED_BY]->(d:Department)
        OPTIONAL MATCH (a)-[:PART_OF]->(infra:Infrastructure)
        RETURN a, round(distance_m) AS distance_m, d, infra
        ORDER BY distance_m ASC
        """
        rows = self.execute(
            query,
            {"lat": float(latitude), "lng": float(longitude), "radius": float(radius_meters)},
        )
        seen_ids: set[str] = set()
        assets = []
        for r in rows:
            a = r["a"]
            aid = a.get("id") or a.get("_element_id")
            if aid in seen_ids:
                continue
            seen_ids.add(aid)
            a["distance_m"] = r["distance_m"]
            a["department"] = r.get("d")
            a["infrastructure"] = r.get("infra")
            assets.append(a)
        return assets

    def get_complaint_multi_hop_context(self, complaint_id: str) -> Dict[str, Any]:
        """Multi-hop Relate traversal around a seed complaint."""
        seed_rows = self.execute(
            """
            MATCH (c:Complaint {id: $cid})
            OPTIONAL MATCH (c)-[:OCCURRED_AT]->(l:Location)-[:BELONGS_TO]->(n:Neighbourhood)
            OPTIONAL MATCH (c)-[rel:RELATED_TO]->(a:PublicAsset)
            OPTIONAL MATCH (a)-[:MAINTAINED_BY]->(d:Department)
            OPTIONAL MATCH (a)-[:PART_OF]->(infra:Infrastructure)
            RETURN c, l, n, a, rel, d, infra
            """,
            {"cid": complaint_id},
        )
        if not seed_rows:
            return {}
        row = seed_rows[0]
        return {
            "complaint": row["c"],
            "location": row.get("l"),
            "neighbourhood": row.get("n"),
            "direct_asset": row.get("a"),
            "direct_asset_rel": row.get("rel"),
            "department": row.get("d"),
            "infrastructure": row.get("infra"),
        }

    def get_asset_ecosystem(self, asset_id: str) -> Dict[str, Any]:
        """Traverse all complaints, repair records, contractors, departments, and work orders linked to an asset."""
        complaints = self.execute(
            """
            MATCH (c:Complaint)-[r:RELATED_TO]->(a:PublicAsset {id: $aid})
            OPTIONAL MATCH (c)-[:OCCURRED_AT]->(l:Location)-[:BELONGS_TO]->(n:Neighbourhood)
            RETURN c, r, l, n
            ORDER BY c.reported_at DESC
            """,
            {"aid": asset_id},
        )
        repairs = self.execute(
            """
            MATCH (rep:RepairRecord)-[:ADDRESSES]->(a:PublicAsset {id: $aid})
            OPTIONAL MATCH (k:Contractor)-[:PERFORMED]->(rep)
            RETURN rep, k
            ORDER BY rep.repair_date DESC
            """,
            {"aid": asset_id},
        )
        depts = self.execute(
            """
            MATCH (a:PublicAsset {id: $aid})-[:MAINTAINED_BY]->(d:Department)
            RETURN d
            """,
            {"aid": asset_id},
        )
        work_orders = self.execute(
            """
            MATCH (c:Complaint)-[:RELATED_TO]->(a:PublicAsset {id: $aid})
            MATCH (w:WorkOrder)-[:RELATES_TO]->(c)
            OPTIONAL MATCH (d:Department)-[:ASSIGNED]->(w)
            OPTIONAL MATCH (k:Contractor)-[:CONTRACTED_FOR]->(w)
            RETURN DISTINCT w, d, k
            ORDER BY w.created_at DESC
            """,
            {"aid": asset_id},
        )
        asset_info = self.execute(
            """
            MATCH (a:PublicAsset {id: $aid})
            OPTIONAL MATCH (a)-[:PART_OF]->(infra:Infrastructure)
            OPTIONAL MATCH (a)-[:LOCATED_IN]->(l:Location)
            RETURN a, infra, l
            """,
            {"aid": asset_id},
        )
        seen_cmp_ids = set()
        unique_complaints = []
        for r in complaints:
            c = r["c"]
            cid = c.get("id")
            if cid in seen_cmp_ids:
                continue
            seen_cmp_ids.add(cid)
            unique_complaints.append(
                {
                    **c,
                    "relation": r["r"].get("properties", {}) if isinstance(r.get("r"), dict) else {},
                    "neighbourhood_node": r.get("n"),
                }
            )

        seen_rep_ids = set()
        unique_repairs = []
        for r in repairs:
            rep = r["rep"]
            rid = rep.get("id")
            if rid in seen_rep_ids:
                continue
            seen_rep_ids.add(rid)
            unique_repairs.append({**rep, "contractor": r.get("k")})

        seen_dept_ids = set()
        unique_depts = []
        for r in depts:
            d = r.get("d")
            if d and d.get("id") not in seen_dept_ids:
                seen_dept_ids.add(d.get("id"))
                unique_depts.append(d)

        seen_wo_ids = set()
        unique_wos = []
        for r in work_orders:
            w = r["w"]
            wid = w.get("id")
            if wid in seen_wo_ids:
                continue
            seen_wo_ids.add(wid)
            unique_wos.append({**w, "department": r.get("d"), "contractor": r.get("k")})

        return {
            "asset": asset_info[0]["a"] if asset_info else None,
            "infrastructure": asset_info[0].get("infra") if asset_info else None,
            "location": asset_info[0].get("l") if asset_info else None,
            "complaints": unique_complaints,
            "repairs": unique_repairs,
            "departments": unique_depts,
            "work_orders": unique_wos,
        }

    def get_shortest_path(self, source_id: str, target_id: str) -> Dict[str, Any]:
        if source_id == target_id:
            return {"nodes": [], "edges": [], "length": 0}
        query = """
        MATCH (a {id: $src}), (b {id: $tgt})
        MATCH p = shortestPath((a)-[*..6]-(b))
        RETURN p
        """
        rows = self.execute(query, {"src": source_id, "tgt": target_id})
        if not rows:
            return {"nodes": [], "edges": [], "length": 0}
        path_data = rows[0]["p"]
        nodes = []
        seen_node_ids = set()
        for n in path_data["nodes"]:
            props = n["properties"]
            nid = props.get("id") or n["element_id"]
            if nid in seen_node_ids:
                continue
            seen_node_ids.add(nid)
            nodes.append(
                {
                    "id": nid,
                    "element_id": n["element_id"],
                    "label": n["labels"][0] if n["labels"] else "Entity",
                    "display_name": props.get("name")
                    or props.get("title")
                    or props.get("id")
                    or n["element_id"],
                    "properties": props,
                }
            )
        el_map = {n["element_id"]: n["id"] for n in nodes}
        edges = []
        seen_edge_ids = set()
        for r in path_data["relationships"]:
            eid = r["element_id"]
            if eid in seen_edge_ids:
                continue
            seen_edge_ids.add(eid)
            edges.append(
                {
                    "id": eid,
                    "source": el_map.get(r["start_node_element_id"], r["start_node_element_id"]),
                    "target": el_map.get(r["end_node_element_id"], r["end_node_element_id"]),
                    "type": r["type"],
                    "properties": r["properties"],
                }
            )
        return {"nodes": nodes, "edges": edges, "length": len(edges)}


adapter = RelateAdapter()
