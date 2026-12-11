import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as d3Force from 'd3-force';
import {
  Expand,
  Maximize2,
  Route,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../services/api';
import type { GraphEdge, GraphNode, InvestigationSummary } from '../types/civicroot';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  ToastBanner,
} from '../components/ui/StateViews';

const NODE_COLORS: Record<string, { fill: string; stroke: string; short: string }> = {
  Investigation: { fill: '#0f2942', stroke: '#1d4ed8', short: 'INV' },
  PublicAsset: { fill: '#0d9488', stroke: '#0f766e', short: 'AST' },
  Complaint: { fill: '#dc2626', stroke: '#991b1b', short: 'CMP' },
  RepairRecord: { fill: '#d97706', stroke: '#92400e', short: 'REP' },
  Contractor: { fill: '#7c3aed', stroke: '#5b21b6', short: 'CON' },
  Department: { fill: '#1d4ed8', stroke: '#1e40af', short: 'DEPT' },
  WorkOrder: { fill: '#0284c7', stroke: '#0369a1', short: 'WO' },
  Location: { fill: '#64748b', stroke: '#475569', short: 'LOC' },
  Neighbourhood: { fill: '#16a34a', stroke: '#15803d', short: 'NB' },
  Infrastructure: { fill: '#334155', stroke: '#0f172a', short: 'INF' },
};

const ALL_REL_TYPES = [
  'INCLUDES',
  'SUSPECTS',
  'RELATED_TO',
  'OCCURRED_AT',
  'BELONGS_TO',
  'MAINTAINED_BY',
  'PART_OF',
  'ADDRESSES',
  'PERFORMED',
  'ASSIGNED',
  'RELATES_TO',
  'LINKED_TO',
];

interface SimNode extends GraphNode {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
}

export function GraphExplorerPage() {
  const [searchParams] = useSearchParams();
  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);
  const [selectedInv, setSelectedInv] = useState<string>(
    searchParams.get('investigation') || 'INV-2026-PIPE-01'
  );
  const [activeRelTypes, setActiveRelTypes] = useState<string[]>([]);

  const [nodes, setNodes] = useState<SimNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [selectedNode, setSelectedNode] = useState<SimNode | null>(null);

  const [pathSource, setPathSource] = useState('');
  const [pathTarget, setPathTarget] = useState('');
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<Set<string>>(new Set());
  const [highlightedEdgeIds, setHighlightedEdgeIds] = useState<Set<string>>(new Set());

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panningRef = useRef<{ active: boolean; startX: number; startY: number }>({
    active: false,
    startX: 0,
    startY: 0,
  });
  const draggingNodeRef = useRef<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [expanding, setExpanding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const runForceLayout = useCallback((rawNodes: GraphNode[], rawEdges: GraphEdge[]) => {
    const uniqueNodes = Array.from(new Map(rawNodes.map((n) => [n.id, n])).values());
    const uniqueEdges = Array.from(new Map(rawEdges.map((e) => [e.id, e])).values());
    const simNodes: SimNode[] = uniqueNodes.map((n, i) => ({
      ...n,
      display_name: String(n.display_name || n.id || 'Entity'),
      x: 460 + Math.cos(i * 0.7) * (120 + (i % 5) * 35),
      y: 280 + Math.sin(i * 0.7) * (120 + (i % 5) * 35),
    }));
    const nodeIds = new Set(simNodes.map((n) => n.id));
    const links = uniqueEdges
      .filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target))
      .map((e) => ({ ...e }));

    const sim = d3Force
      .forceSimulation(simNodes)
      .force(
        'link',
        d3Force
          .forceLink<SimNode, d3Force.SimulationLinkDatum<SimNode>>(links)
          .id((d) => d.id)
          .distance(115)
      )
      .force('charge', d3Force.forceManyBody().strength(-340))
      .force('center', d3Force.forceCenter(460, 280))
      .force('collide', d3Force.forceCollide(34))
      .stop();

    for (let i = 0; i < 180; i++) {
      sim.tick();
    }

    setNodes(simNodes);
    setEdges(uniqueEdges);
    if (simNodes.length >= 2) {
      setPathSource((prev) => (prev && nodeIds.has(prev) ? prev : simNodes[0].id));
      setPathTarget((prev) =>
        prev && nodeIds.has(prev) ? prev : simNodes[Math.min(1, simNodes.length - 1)].id
      );
    }
  }, []);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setError(null);
    setHighlightedNodeIds(new Set());
    setHighlightedEdgeIds(new Set());
    try {
      const [invRes, gRes] = await Promise.all([
        api.getInvestigations(),
        api.getGraph({
          investigation_id: selectedInv,
          rel_types: activeRelTypes.length > 0 ? activeRelTypes : undefined,
          limit: 120,
        }),
      ]);
      setInvestigations(invRes.items);
      if (
        selectedInv !== 'ALL' &&
        invRes.items.length > 0 &&
        !invRes.items.some((inv) => inv.id === selectedInv)
      ) {
        setSelectedInv(invRes.items[0].id);
      }
      runForceLayout(gRes.nodes, gRes.edges);
      setSelectedNode(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load graph');
    } finally {
      setLoading(false);
    }
  }, [selectedInv, activeRelTypes, runForceLayout]);

  useEffect(() => {
    loadGraph();
  }, [loadGraph]);

  const handleExpandNode = async (node: SimNode) => {
    setExpanding(true);
    try {
      const expanded = await api.expandGraphNode(node.id);
      const existingNodeMap = new Map(nodes.map((n) => [n.id, n]));
      let addedCount = 0;
      expanded.nodes.forEach((n) => {
        if (!existingNodeMap.has(n.id)) {
          existingNodeMap.set(n.id, {
            ...n,
            x: node.x + (Math.random() - 0.5) * 140,
            y: node.y + (Math.random() - 0.5) * 140,
          });
          addedCount++;
        }
      });
      const existingEdgeMap = new Map(edges.map((e) => [e.id, e]));
      expanded.edges.forEach((e) => {
        if (!existingEdgeMap.has(e.id)) {
          existingEdgeMap.set(e.id, e);
        }
      });
      runForceLayout(Array.from(existingNodeMap.values()), Array.from(existingEdgeMap.values()));
      setToast({
        type: 'success',
        message: `Expanded ${node.id}: ${addedCount} new connected node(s) loaded from Relate.`,
      });
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to expand node',
      });
    } finally {
      setExpanding(false);
    }
  };

  const handleFindPath = async () => {
    if (!pathSource || !pathTarget || pathSource === pathTarget) {
      setToast({ type: 'error', message: 'Select two distinct entities to highlight a path.' });
      return;
    }
    try {
      const pathRes = await api.getShortestPath(pathSource, pathTarget);
      if (pathRes.length === 0) {
        setHighlightedNodeIds(new Set());
        setHighlightedEdgeIds(new Set());
        setToast({
          type: 'error',
          message: `No Relate path found between ${pathSource} and ${pathTarget} within 6 hops.`,
        });
        return;
      }
      // Merge any path nodes/edges not currently visible
      const nodeMap = new Map(nodes.map((n) => [n.id, n]));
      let needRelayout = false;
      pathRes.nodes.forEach((pn) => {
        if (!nodeMap.has(pn.id)) {
          nodeMap.set(pn.id, { ...pn, x: 460, y: 280 });
          needRelayout = true;
        }
      });
      const edgeMap = new Map(edges.map((e) => [e.id, e]));
      pathRes.edges.forEach((pe) => {
        if (!edgeMap.has(pe.id)) {
          edgeMap.set(pe.id, pe);
          needRelayout = true;
        }
      });
      if (needRelayout) {
        runForceLayout(Array.from(nodeMap.values()), Array.from(edgeMap.values()));
      }
      setHighlightedNodeIds(new Set(pathRes.nodes.map((n) => n.id)));
      setHighlightedEdgeIds(new Set(pathRes.edges.map((e) => e.id)));
      setToast({
        type: 'success',
        message: `Highlighted ${pathRes.length}-hop shortest Relate path between ${pathSource} and ${pathTarget}.`,
      });
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Path lookup failed',
      });
    }
  };

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (draggingNodeRef.current) {
      const svgRect = e.currentTarget.getBoundingClientRect();
      const x = (e.clientX - svgRect.left - pan.x) / zoom;
      const y = (e.clientY - svgRect.top - pan.y) / zoom;
      const dragId = draggingNodeRef.current;
      setNodes((prev) =>
        prev.map((n) => (n.id === dragId ? { ...n, x, y } : n))
      );
      return;
    }
    if (panningRef.current.active) {
      const dx = e.clientX - panningRef.current.startX;
      const dy = e.clientY - panningRef.current.startY;
      panningRef.current.startX = e.clientX;
      panningRef.current.startY = e.clientY;
      setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
    }
  };

  const handleSvgMouseUp = () => {
    draggingNodeRef.current = null;
    panningRef.current.active = false;
  };

  return (
    <div className="space-y-4">
      {toast && (
        <ToastBanner
          type={toast.type}
          message={toast.message}
          onDismiss={() => setToast(null)}
        />
      )}

      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-4">
            <label htmlFor="graph-inv-sel" className="block text-xs font-medium text-slate-600 mb-1">
              Investigation Subgraph
            </label>
            <select
              id="graph-inv-sel"
              value={selectedInv}
              onChange={(e) => setSelectedInv(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {investigations.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.id} — {inv.title}
                </option>
              ))}
              <option value="ALL">Full Relate Graph (Sample 120 Edges)</option>
            </select>
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="path-src" className="block text-xs font-medium text-slate-600 mb-1">
              Path Start Entity
            </label>
            <select
              id="path-src"
              value={pathSource}
              onChange={(e) => setPathSource(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  [{n.label}] {n.id} — {n.display_name.slice(0, 28)}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="path-tgt" className="block text-xs font-medium text-slate-600 mb-1">
              Path Target Entity
            </label>
            <select
              id="path-tgt"
              value={pathTarget}
              onChange={(e) => setPathTarget(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  [{n.label}] {n.id} — {n.display_name.slice(0, 28)}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <button
              type="button"
              onClick={handleFindPath}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Route className="w-4 h-4" />
              Trace Path
            </button>
          </div>
        </div>

        {/* Relationship Type Filters */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
          <span className="text-xs font-medium text-slate-500 mr-1">Filter Relationships:</span>
          {ALL_REL_TYPES.map((rt) => {
            const active = activeRelTypes.includes(rt);
            return (
              <button
                key={rt}
                type="button"
                onClick={() =>
                  setActiveRelTypes((prev) =>
                    prev.includes(rt) ? prev.filter((x) => x !== rt) : [...prev, rt]
                  )
                }
                className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors ${
                  active
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {rt}
              </button>
            );
          })}
          {activeRelTypes.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveRelTypes([])}
              className="text-xs text-blue-700 hover:underline ml-1"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Interactive SVG Canvas + Node Inspector */}
      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadGraph} />
      ) : nodes.length === 0 ? (
        <EmptyState
          title="No graph entities match this filter"
          description="Clear relationship filters or choose another investigation."
          actionLabel="Reset Graph View"
          onAction={() => {
            setActiveRelTypes([]);
            loadGraph();
          }}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden relative flex flex-col">
            {/* Canvas Toolbar */}
            <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600 bg-slate-50">
              <span className="font-mono tabular-nums">
                {nodes.length} nodes · {edges.length} relationships (drag nodes or canvas to pan)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(2))))}
                  className="p-1.5 border border-slate-200 bg-white rounded hover:bg-slate-100"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.2).toFixed(2))))}
                  className="p-1.5 border border-slate-200 bg-white rounded hover:bg-slate-100"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                    setHighlightedNodeIds(new Set());
                    setHighlightedEdgeIds(new Set());
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 bg-white rounded hover:bg-slate-100"
                >
                  <Maximize2 className="w-3 h-3" />
                  Reset
                </button>
              </div>
            </div>

            <svg
              className="w-full h-[540px] cursor-grab active:cursor-grabbing select-none bg-slate-50/40"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) {
                  panningRef.current = {
                    active: true,
                    startX: e.clientX,
                    startY: e.clientY,
                  };
                }
              }}
              onMouseMove={handleSvgMouseMove}
              onMouseUp={handleSvgMouseUp}
              onMouseLeave={handleSvgMouseUp}
            >
              <defs>
                <marker
                  id="arrow-default"
                  viewBox="0 0 10 10"
                  refX="24"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8" />
                </marker>
                <marker
                  id="arrow-highlight"
                  viewBox="0 0 10 10"
                  refX="24"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#0d9488" />
                </marker>
              </defs>

              <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                {/* Edges */}
                {edges.map((edge) => {
                  const s = nodeById.get(edge.source);
                  const t = nodeById.get(edge.target);
                  if (!s || !t) return null;
                  const isHl = highlightedEdgeIds.has(edge.id);
                  const mx = (s.x + t.x) / 2;
                  const my = (s.y + t.y) / 2;
                  return (
                    <g key={edge.id}>
                      <line
                        x1={s.x}
                        y1={s.y}
                        x2={t.x}
                        y2={t.y}
                        stroke={isHl ? '#0d9488' : '#cbd5e1'}
                        strokeWidth={isHl ? 3 : 1.5}
                        markerEnd={isHl ? 'url(#arrow-highlight)' : 'url(#arrow-default)'}
                      />
                      <text
                        x={mx}
                        y={my - 4}
                        textAnchor="middle"
                        fontSize="9"
                        fontFamily="JetBrains Mono, monospace"
                        fill={isHl ? '#0f766e' : '#64748b'}
                      >
                        {edge.type}
                      </text>
                    </g>
                  );
                })}

                {/* Nodes */}
                {nodes.map((node) => {
                  const palette = NODE_COLORS[node.label] || {
                    fill: '#475569',
                    stroke: '#334155',
                    short: 'ENT',
                  };
                  const isSel = selectedNode?.id === node.id;
                  const isHl = highlightedNodeIds.has(node.id);
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      className="cursor-pointer"
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        draggingNodeRef.current = node.id;
                        setSelectedNode(node);
                      }}
                    >
                      {(isSel || isHl) && (
                        <circle
                          r={23}
                          fill="none"
                          stroke={isHl ? '#0d9488' : '#1d4ed8'}
                          strokeWidth={3}
                        />
                      )}
                      <circle
                        r={17}
                        fill={palette.fill}
                        stroke="#ffffff"
                        strokeWidth={2}
                      />
                      <text
                        textAnchor="middle"
                        dy="3.5"
                        fontSize="8.5"
                        fontWeight="700"
                        fontFamily="JetBrains Mono, monospace"
                        fill="#ffffff"
                      >
                        {palette.short}
                      </text>
                      <text
                        y={29}
                        textAnchor="middle"
                        fontSize="10.5"
                        fontWeight="600"
                        fill="#0f172a"
                      >
                        {node.display_name.length > 22
                          ? `${node.display_name.slice(0, 22)}...`
                          : node.display_name}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>

            {/* Legend */}
            <div className="px-4 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
              {Object.entries(NODE_COLORS).map(([label, style]) => (
                <span key={label} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block"
                    style={{ backgroundColor: style.fill }}
                  />
                  {label}
                </span>
              ))}
            </div>
          </div>

          {/* Right Inspector Panel */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-display font-semibold text-slate-900 border-b border-slate-100 pb-3">
              Relate Entity Inspector
            </h3>
            {!selectedNode ? (
              <p className="text-xs text-slate-500">
                Click any node in the graph to inspect its Relate properties or expand multi-hop connections.
              </p>
            ) : (
              <div className="space-y-4">
                <div>
                  <span className="text-xs font-mono text-blue-700">{selectedNode.label}</span>
                  <h4 className="text-base font-semibold text-slate-900 mt-0.5">
                    {selectedNode.display_name}
                  </h4>
                  <p className="text-xs font-mono text-slate-500 mt-0.5">{selectedNode.id}</p>
                </div>

                <button
                  type="button"
                  disabled={expanding}
                  onClick={() => handleExpandNode(selectedNode)}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                >
                  <Expand className="w-3.5 h-3.5" />
                  {expanding ? 'Expanding Relate...' : 'Expand Connected Nodes'}
                </button>

                <div className="border-t border-slate-100 pt-3 space-y-2 max-h-96 overflow-y-auto">
                  {Object.entries(selectedNode.properties)
                    .filter(([k]) => !k.startsWith('_') && k !== 'priority_breakdown' && k !== 'recommendations')
                    .map(([k, v]) => (
                      <div key={k} className="text-xs">
                        <span className="font-mono text-slate-500">{k}: </span>
                        <span className="text-slate-800 break-words">
                          {typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '—')}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
