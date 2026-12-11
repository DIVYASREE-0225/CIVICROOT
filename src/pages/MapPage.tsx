import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Circle, CircleMarker, MapContainer, TileLayer, Tooltip } from 'react-leaflet';
import { ShieldCheck } from 'lucide-react';
import { api } from '../services/api';
import type { Complaint, MapData, PublicAsset } from '../types/civicroot';
import { ErrorState, LoadingSkeleton, SemanticLabel } from '../components/ui/StateViews';

const CATEGORY_COLORS: Record<string, string> = {
  'Water leakage': '#1d4ed8',
  'Water contamination': '#7c3aed',
  'Road damage': '#d97706',
  'Drainage overflow': '#0d9488',
  'Streetlight failure': '#ca8a04',
  'Waste collection': '#65a30d',
  'Public infrastructure': '#475569',
  Other: '#64748b',
};

const CATEGORIES = [
  'All',
  'Water leakage',
  'Road damage',
  'Drainage overflow',
  'Water contamination',
  'Streetlight failure',
  'Waste collection',
  'Public infrastructure',
];

type SelectedMapFeature =
  | { kind: 'complaint'; item: Complaint }
  | { kind: 'asset'; item: PublicAsset }
  | { kind: 'cluster'; item: MapData['clusters'][number] };

export function MapPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<MapData | null>(null);
  const [category, setCategory] = useState('All');
  const [showComplaints, setShowComplaints] = useState(true);
  const [showAssets, setShowAssets] = useState(true);
  const [showClusters, setShowClusters] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [selected, setSelected] = useState<SelectedMapFeature | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getMapData(category);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load geographic intelligence');
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    loadMap();
  }, [loadMap]);

  if (loading && !data) return <LoadingSkeleton rows={6} />;
  if (error || !data) {
    return (
      <ErrorState
        message={error || 'Geographic intelligence data unavailable.'}
        onRetry={loadMap}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Category Filters & Layer Toggles */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  category === cat
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 shrink-0">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showComplaints}
                onChange={(e) => setShowComplaints(e.target.checked)}
              />
              Complaints ({data.complaints.length})
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showAssets}
                onChange={(e) => setShowAssets(e.target.checked)}
              />
              Assets ({data.assets.length})
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showClusters}
                onChange={(e) => setShowClusters(e.target.checked)}
              />
              Clusters ({data.clusters.length})
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showZones}
                onChange={(e) => setShowZones(e.target.checked)}
              />
              Suspected Zones ({data.suspected_zones.length})
            </label>
          </div>
        </div>
        <p className="text-xs text-slate-500">{data.synthetic_notice}</p>
      </div>

      {/* Map + Detail Panel Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="h-[540px] w-full">
            <MapContainer
              center={[17.445, 78.415]}
              zoom={12}
              className="h-full w-full"
              scrollWheelZoom={true}
            >
              <TileLayer
                attribution="&copy; OpenStreetMap contributors"
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />

              {/* Suspected Affected Corridors */}
              {showZones &&
                data.suspected_zones.map((z) => (
                  <Circle
                    key={z.investigation_id}
                    center={[z.center_lat, z.center_lng]}
                    radius={z.radius_m}
                    pathOptions={{
                      color: '#dc2626',
                      weight: 1.5,
                      dashArray: '6 4',
                      fillColor: '#fca5a5',
                      fillOpacity: 0.14,
                    }}
                  >
                    <Tooltip sticky>
                      <div className="text-xs">
                        <p className="font-semibold">{z.title}</p>
                        <p>Suspected Asset: {z.asset_name}</p>
                      </div>
                    </Tooltip>
                  </Circle>
                ))}

              {/* Recurring Complaint Clusters */}
              {showClusters &&
                data.clusters.map((cl) => (
                  <Circle
                    key={cl.id}
                    center={[cl.center_lat, cl.center_lng]}
                    radius={cl.radius_m}
                    pathOptions={{
                      color: '#d97706',
                      weight: 1.5,
                      fillColor: '#fde68a',
                      fillOpacity: 0.22,
                    }}
                    eventHandlers={{
                      click: () => setSelected({ kind: 'cluster', item: cl }),
                    }}
                  >
                    <Tooltip sticky>
                      <span className="text-xs font-medium">
                        Cluster {cl.id}: {cl.count} nearby complaints
                      </span>
                    </Tooltip>
                  </Circle>
                ))}

              {/* Public Assets */}
              {showAssets &&
                Array.from(
                  new Map(
                    data.assets
                      .filter((a) => a.latitude != null && a.longitude != null)
                      .map((a) => [a.id, a])
                  ).values()
                ).map((asset) => (
                    <CircleMarker
                      key={asset.id}
                      center={[asset.latitude!, asset.longitude!]}
                      radius={9}
                      pathOptions={{
                        color: '#0f2942',
                        weight: 2.5,
                        fillColor: '#0d9488',
                        fillOpacity: 0.9,
                      }}
                      eventHandlers={{
                        click: () => setSelected({ kind: 'asset', item: asset }),
                      }}
                    >
                      <Tooltip>
                        <span className="text-xs font-medium">
                          [Asset] {asset.name} ({asset.condition})
                        </span>
                      </Tooltip>
                    </CircleMarker>
                  ))}

              {/* Complaints */}
              {showComplaints &&
                data.complaints
                  .filter((c) => c.latitude != null && c.longitude != null)
                  .map((c) => {
                    const color = CATEGORY_COLORS[c.category] || '#1d4ed8';
                    return (
                      <CircleMarker
                        key={c.id}
                        center={[c.latitude!, c.longitude!]}
                        radius={c.severity === 'Critical' ? 7 : 5.5}
                        pathOptions={{
                          color: '#ffffff',
                          weight: 1.5,
                          fillColor: color,
                          fillOpacity: 0.9,
                        }}
                        eventHandlers={{
                          click: () => setSelected({ kind: 'complaint', item: c }),
                        }}
                      >
                        <Tooltip>
                          <div className="text-xs">
                            <p className="font-mono">{c.id}</p>
                            <p className="font-medium">{c.title}</p>
                            <p>
                              {c.category} · {c.severity}
                            </p>
                          </div>
                        </Tooltip>
                      </CircleMarker>
                    );
                  })}
            </MapContainer>
          </div>

          <div className="px-4 py-2.5 border-t border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            {Object.entries(CATEGORY_COLORS).map(([cat, col]) => (
              <span key={cat} className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{ backgroundColor: col }}
                />
                {cat}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-teal-600 border-2 border-[#0f2942] inline-block" />
              Public Asset
            </span>
          </div>
        </div>

        {/* Detail Side Panel */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-display font-semibold text-slate-900 border-b border-slate-100 pb-3">
            Location & Cluster Inspector
          </h2>
          {!selected ? (
            <div className="space-y-4 text-xs text-slate-600">
              <p>
                Select any complaint marker, public infrastructure asset, or recurring cluster circle on the map to inspect its Relate connections.
              </p>
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <p className="font-semibold text-slate-800">Neighbourhood Coverage</p>
                {data.neighbourhoods.map((nb) => (
                  <div key={nb.id} className="flex items-center justify-between">
                    <span>{nb.name}</span>
                    <span className="font-mono text-slate-500">
                      {nb.center_lat.toFixed(3)}, {nb.center_lng.toFixed(3)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : selected.kind === 'complaint' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-mono text-slate-500">
                <span>{selected.item.id}</span>
                <SemanticLabel value={selected.item.severity} />
              </div>
              <h3 className="text-base font-semibold text-slate-900">{selected.item.title}</h3>
              <p className="text-xs text-slate-600">{selected.item.description}</p>
              <div className="text-xs text-slate-600 space-y-1 pt-2 border-t border-slate-100">
                <p>
                  <span className="font-medium">Category:</span> {selected.item.category}
                </p>
                <p>
                  <span className="font-medium">Neighbourhood:</span>{' '}
                  {selected.item.neighbourhood || 'Unspecified'}
                </p>
                <p>
                  <span className="font-medium">Status:</span> {selected.item.status}
                </p>
                {selected.item.asset_name && (
                  <p>
                    <span className="font-medium">Linked Asset:</span> {selected.item.asset_name}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/investigations?runComplaint=${encodeURIComponent(selected.item.id)}`)
                  }
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Investigate Connected Causes
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/complaints?selected=${encodeURIComponent(selected.item.id)}`)
                  }
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  Open Complaint Record
                </button>
              </div>
            </div>
          ) : selected.kind === 'asset' ? (
            <div className="space-y-3">
              <span className="text-xs font-mono text-teal-700">{selected.item.id}</span>
              <h3 className="text-base font-semibold text-slate-900">{selected.item.name}</h3>
              <div className="text-xs text-slate-600 space-y-1">
                <p>
                  <span className="font-medium">Infrastructure:</span>{' '}
                  {selected.item.infrastructure_type}
                </p>
                <p>
                  <span className="font-medium">Condition:</span> {selected.item.condition} (
                  {selected.item.status})
                </p>
                <p>
                  <span className="font-medium">Installed:</span>{' '}
                  {selected.item.installed_year || 'Unknown'}
                </p>
                <p>
                  <span className="font-medium">Department:</span>{' '}
                  {selected.item.department?.name || 'Unassigned'}
                </p>
                <p>
                  <span className="font-medium">Spec:</span>{' '}
                  {selected.item.capacity_or_spec || 'Standard'}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <span className="text-xs font-mono text-amber-700">
                Recurring Cluster {selected.item.id}
              </span>
              <h3 className="text-base font-semibold text-slate-900">
                {selected.item.count} Co-located Complaints
              </h3>
              <p className="text-xs text-slate-600">
                Neighbourhoods: {selected.item.neighbourhoods.join(', ')}
              </p>
              <p className="text-xs text-slate-600">
                Categories: {selected.item.categories.join(', ')}
              </p>
              <p className="text-xs font-mono text-slate-500">
                IDs: {selected.item.complaint_ids.join(', ')}
              </p>
              <button
                type="button"
                onClick={() =>
                  navigate(
                    `/investigations?runComplaint=${encodeURIComponent(
                      selected.item.complaint_ids[0]
                    )}`
                  )
                }
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                <ShieldCheck className="w-4 h-4" />
                Run Discovery on Cluster
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
