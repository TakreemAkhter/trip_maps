import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Advisory,
  DepartureHub,
  Destination,
  Region,
  Trip,
} from '../types/atlas';
import {
  CompassRoseSprite,
  DestinationPinSprite,
  HubCastleSprite,
  PixelWaveAccent,
  SailboatSprite,
  SelectionReticle,
} from './PixelSprites';
import { MapGeoDetails } from './MapGeoDetails';
import { Minus, Plus, RotateCcw, Layers, AlertTriangle } from 'lucide-react';
import { formatCompactINR } from '../lib/format';

interface AtlasMapProps {
  regions: Region[];
  hubs: DepartureHub[];
  destinations: Destination[];
  visibleDestinations: Destination[];
  trips: Trip[];
  advisories: Advisory[];
  selectedMonth: number;
  selectedHubId: string;
  selectedDestinationId: string | null;
  activeCircuitTripId: string | null;
  hoveredTripId?: string | null;
  onSelectDestination: (destId: string | null) => void;
  onSelectHub: (hubId: string) => void;
  onHoverSound?: () => void;
  bestTimeOnly: boolean;
  compareActive?: boolean;
}

interface Camera {
  x: number; // world center X in 0..1000
  y: number; // world center Y in 0..1000
  zoom: number;
}

function shortMapLabel(name: string): string {
  const map: Record<string, string> = {
    'North & South Goa': 'Goa',
    'Kasol & Tosh': 'Kasol',
    'Leh & Ladakh': 'Leh',
    'Rishikesh & Chopta': 'Rishikesh',
    'Cherrapunji & Nongriat': 'Cherrapunji',
    'Dawki & Shnongpdeng': 'Dawki',
    'Gokarna & Honnavar': 'Gokarna',
    'Tawang & Sela': 'Tawang',
    'Jibhi & Tirthan': 'Jibhi',
    'Coorg & Chikmagalur': 'Coorg',
    'Kashmir Valley': 'Kashmir',
  };
  return map[name] ?? name.split('&')[0].trim();
}

const DEFAULT_CAMERA: Camera = { x: 485, y: 505, zoom: 1.0 };
const MIN_ZOOM = 0.92;
const MAX_ZOOM = 3.2;

interface RegionLodTile {
  id: string;
  src: string;
  x: number;
  y: number;
  size: number;
}

// Exact coordinate-matched 1024x1024 high-res pixel-aligned regional detail layers
// (~5K effective resolution on zoom; lazy-loaded only when viewport nears region)
const REGION_LOD_TILES: RegionLodTile[] = [
  { id: 'ladakh', src: '/assets/regions/ladakh.jpg', x: 245, y: 35, size: 230 },
  { id: 'gujarat_rajasthan', src: '/assets/regions/gujarat_rajasthan.jpg', x: 110, y: 320, size: 220 },
  { id: 'east_rajasthan', src: '/assets/regions/east_rajasthan.jpg', x: 220, y: 325, size: 210 },
  { id: 'northeast', src: '/assets/regions/northeast.jpg', x: 680, y: 315, size: 200 },
  { id: 'andaman', src: '/assets/regions/andaman.jpg', x: 715, y: 730, size: 200 },
  { id: 'karnataka_highlands', src: '/assets/regions/karnataka_highlands.jpg', x: 280, y: 690, size: 185 },
  { id: 'kerala', src: '/assets/regions/kerala.jpg', x: 265, y: 760, size: 200 },
  { id: 'himachal', src: '/assets/regions/himachal.jpg', x: 295, y: 160, size: 180 },
  { id: 'uttarakhand', src: '/assets/regions/uttarakhand.jpg', x: 365, y: 220, size: 175 },
  { id: 'konkan_goa', src: '/assets/regions/konkan_goa.jpg', x: 225, y: 635, size: 160 },
];

export const AtlasMap: React.FC<AtlasMapProps> = ({
  regions,
  hubs,
  destinations,
  visibleDestinations,
  trips,
  advisories,
  selectedMonth,
  selectedHubId,
  selectedDestinationId,
  activeCircuitTripId,
  hoveredTripId = null,
  onSelectDestination,
  onSelectHub,
  onHoverSound,
  bestTimeOnly,
  compareActive = false,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState({ w: 960, h: 680 });
  const [camera, setCamera] = useState<Camera>(DEFAULT_CAMERA);
  const [isDragging, setIsDragging] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [hoveredRegionId, setHoveredRegionId] = useState<string | null>(null);
  const [activatedTiles, setActivatedTiles] = useState<string[]>([]);
  const dragRef = useRef<{ startX: number; startY: number; camX: number; camY: number; moved: boolean } | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    dist: number;
    cam: Camera;
    worldMidX: number;
    worldMidY: number;
  } | null>(null);
  const cameraRef = useRef<Camera>(DEFAULT_CAMERA);
  cameraRef.current = camera;

  // Measure viewport and gently keep India framed across desktop <-> mobile resizes
  const prevWidthRef = useRef<number>(960);
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        const crossedBreakpoint =
          (prevWidthRef.current >= 900 && rect.width < 900) ||
          (prevWidthRef.current < 900 && rect.width >= 900);
        prevWidthRef.current = rect.width;
        setViewportSize({ w: rect.width, h: rect.height });
        if (crossedBreakpoint) {
          setCamera((prev) =>
            prev.zoom <= 1.25 ? DEFAULT_CAMERA : { ...prev, x: Math.min(820, Math.max(180, prev.x)) }
          );
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Base world pixel scale so India fits crisply inside viewport
  const baseScale = useMemo(() => {
    const minDim = Math.min(viewportSize.w, viewportSize.h);
    return Math.max(0.45, (minDim * 0.98) / 1000);
  }, [viewportSize]);

  const effectiveScale = baseScale * camera.zoom;

  const clampCamera = useCallback((next: Camera): Camera => {
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next.zoom));
    const x = Math.min(920, Math.max(80, next.x));
    const y = Math.min(950, Math.max(60, next.y));
    return { x, y, zoom };
  }, []);

  // Smooth zoom to destination or region
  const focusWorldPoint = useCallback(
    (wx: number, wy: number, targetZoom: number) => {
      setCamera(clampCamera({ x: wx, y: wy, zoom: targetZoom }));
    },
    [clampCamera]
  );

  // Center gently on selected destination when chosen (keeping zoom >= current)
  const lastFocusedDest = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedDestinationId || selectedDestinationId === lastFocusedDest.current) return;
    const dest = destinations.find((d) => d.destination_id === selectedDestinationId);
    if (!dest) return;
    lastFocusedDest.current = selectedDestinationId;
    const region = regions.find((r) => r.region_id === dest.region_id);
    const desiredZoom = Math.max(camera.zoom, region ? Math.max(region.cluster_min_zoom + 0.25, 1.85) : 1.7);
    focusWorldPoint(dest.map_x, dest.map_y, desiredZoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDestinationId]);

  const handleResetView = useCallback(() => {
    lastFocusedDest.current = null;
    setCamera(DEFAULT_CAMERA);
  }, []);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setCamera((prev) => clampCamera({ ...prev, zoom: prev.zoom * factor }));
  };

  const beginPinch = useCallback(() => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length < 2 || !viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const [a, b] = pts;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    if (dist < 1) return;
    const midX = (a.x + b.x) / 2 - rect.left;
    const midY = (a.y + b.y) / 2 - rect.top;
    const cam = cameraRef.current;
    const scale = baseScale * cam.zoom;
    pinchRef.current = {
      dist,
      cam,
      worldMidX: cam.x + (midX - viewportSize.w / 2) / scale,
      worldMidY: cam.y + (midY - viewportSize.h / 2) / scale,
    };
    dragRef.current = null;
    setIsDragging(true);
  }, [baseScale, viewportSize.w, viewportSize.h]);

  const handlePointerDown = (e: React.PointerEvent) => {
    const isInteractive = Boolean((e.target as HTMLElement).closest('button, a, .no-pan'));
    // Always track touch pointers so 2-finger pinch works even if a finger lands on a pin
    if (e.pointerType === 'touch') {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointersRef.current.size >= 2) {
        beginPinch();
        return;
      }
      if (isInteractive) return;
      const cam = cameraRef.current;
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        camX: cam.x,
        camY: cam.y,
        moved: false,
      };
      setIsDragging(true);
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on unsupported synthetic events
      }
      return;
    }

    if (isInteractive) return;
    const cam = cameraRef.current;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      camX: cam.x,
      camY: cam.y,
      moved: false,
    };
    setIsDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' && pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointersRef.current.size >= 2 && viewportRef.current) {
        if (!pinchRef.current) {
          beginPinch();
          return;
        }
        const pts = Array.from(pointersRef.current.values());
        const [a, b] = pts;
        const currDist = Math.hypot(b.x - a.x, b.y - a.y);
        if (currDist < 1) return;
        const rect = viewportRef.current.getBoundingClientRect();
        const currMidX = (a.x + b.x) / 2 - rect.left;
        const currMidY = (a.y + b.y) / 2 - rect.top;
        const pinch = pinchRef.current;
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinch.cam.zoom * (currDist / pinch.dist)));
        const nextScale = baseScale * nextZoom;
        const nextX = pinch.worldMidX - (currMidX - viewportSize.w / 2) / nextScale;
        const nextY = pinch.worldMidY - (currMidY - viewportSize.h / 2) / nextScale;
        setCamera(clampCamera({ x: nextX, y: nextY, zoom: nextZoom }));
        return;
      }
    }

    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
    const cam = cameraRef.current;
    setCamera(
      clampCamera({
        x: dragRef.current.camX - dx / effectiveScale,
        y: dragRef.current.camY - dy / effectiveScale,
        zoom: cam.zoom,
      })
    );
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size >= 2) {
      beginPinch();
      return;
    }
    pinchRef.current = null;
    if (pointersRef.current.size === 1) {
      // Smooth handoff back to 1-finger pan without jumping
      const [remaining] = Array.from(pointersRef.current.values());
      const cam = cameraRef.current;
      dragRef.current = {
        startX: remaining.x,
        startY: remaining.y,
        camX: cam.x,
        camY: cam.y,
        moved: true,
      };
      setIsDragging(true);
      return;
    }
    dragRef.current = null;
    setIsDragging(false);
  };

  // Destination lookup map
  const destMap = useMemo(
    () => new Map(destinations.map((d) => [d.destination_id, d])),
    [destinations]
  );

  // Active advisory lookup per destination
  const advisoryByDest = useMemo(() => {
    const map = new Map<string, Advisory[]>();
    for (const adv of advisories) {
      for (const did of adv.affected_destinations) {
        map.set(did, [...(map.get(did) || []), adv]);
      }
    }
    return map;
  }, [advisories]);

  // Trips touching each destination
  const tripCountByDest = useMemo(() => {
    const counts = new Map<string, number>();
    const minPrice = new Map<string, number>();
    for (const trip of trips) {
      for (const stop of trip.stops) {
        counts.set(stop.destination_id, (counts.get(stop.destination_id) || 0) + 1);
        const curr = minPrice.get(stop.destination_id);
        if (curr === undefined || trip.est_total_price < curr) {
          minPrice.set(stop.destination_id, trip.est_total_price);
        }
      }
    }
    return { counts, minPrice };
  }, [trips]);

  // Hovered trip (updates map pin price dynamically for BOTH single-spot & circuit trips!)
  const hoveredTrip = useMemo(
    () => (hoveredTripId ? trips.find((t) => t.trip_id === hoveredTripId) ?? null : null),
    [hoveredTripId, trips]
  );
  const hoveredStopIds = useMemo(
    () => new Set(hoveredTrip ? hoveredTrip.stops.map((s) => s.destination_id) : []),
    [hoveredTrip]
  );

  // Active circuit route chain
  const activeCircuitTrip = useMemo(
    () => (activeCircuitTripId ? trips.find((t) => t.trip_id === activeCircuitTripId) ?? null : null),
    [activeCircuitTripId, trips]
  );

  const circuitStopIds = useMemo(
    () => new Set(activeCircuitTrip ? activeCircuitTrip.stops.map((s) => s.destination_id) : []),
    [activeCircuitTrip]
  );

  const activeCircuitPath = useMemo(() => {
    if (!activeCircuitTrip || activeCircuitTrip.stops.length < 2) return null;
    const sorted = [...activeCircuitTrip.stops].sort((a, b) => a.stop_order - b.stop_order);
    const pts = sorted
      .map((s) => destMap.get(s.destination_id))
      .filter((d): d is Destination => Boolean(d));
    if (pts.length < 2) return null;
    return pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.map_x} ${p.map_y}`).join(' ');
  }, [activeCircuitTrip, destMap]);

  // Determine which regions collapse into cluster badges vs show individual pins
  const visibleIds = useMemo(
    () => new Set(visibleDestinations.map((d) => d.destination_id)),
    [visibleDestinations]
  );

  const { clusterBadges, expandedPins } = useMemo(() => {
    const clusters: { region: Region; dests: Destination[]; hasWarning: boolean; tripTotal: number; peakCount: number }[] = [];
    const pins: Destination[] = [];

    for (const region of regions) {
      const regionDests = visibleDestinations.filter((d) => d.region_id === region.region_id);
      if (regionDests.length === 0) continue;

      const containsSelected = selectedDestinationId && regionDests.some((d) => d.destination_id === selectedDestinationId);
      const containsCircuitStop = regionDests.some((d) => circuitStopIds.has(d.destination_id));
      const shouldExpand =
        regionDests.length === 1 ||
        camera.zoom >= region.cluster_min_zoom ||
        Boolean(containsSelected) ||
        containsCircuitStop;

      if (shouldExpand) {
        pins.push(...regionDests);
      } else {
        const tripIds = new Set<string>();
        let peakCount = 0;
        let hasWarning = false;
        for (const d of regionDests) {
          if (d.seasons[String(selectedMonth)]?.weather_status === 'peak') peakCount++;
          if ((advisoryByDest.get(d.destination_id)?.length || 0) > 0) hasWarning = true;
          for (const t of trips) {
            if (t.stops.some((s) => s.destination_id === d.destination_id)) tripIds.add(t.trip_id);
          }
        }
        clusters.push({
          region,
          dests: regionDests,
          hasWarning,
          tripTotal: tripIds.size,
          peakCount,
        });
      }
    }

    return { clusterBadges: clusters, expandedPins: pins };
  }, [regions, visibleDestinations, camera.zoom, selectedDestinationId, circuitStopIds, selectedMonth, advisoryByDest, trips]);

  // Selected hub & destination arc
  const selectedHub = hubs.find((h) => h.hub_id === selectedHubId) || hubs[0];
  const selectedDest = selectedDestinationId ? destMap.get(selectedDestinationId) ?? null : null;

  const hubArc = useMemo(() => {
    if (!selectedHub || !selectedDest) return null;
    const x1 = selectedHub.map_x;
    const y1 = selectedHub.map_y;
    const x2 = selectedDest.map_x;
    const y2 = selectedDest.map_y;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const curveLift = Math.min(90, dist * 0.22);
    const isIsland = selectedDest.reachability[selectedHub.hub_id]?.mode === 'flight+ferry';
    return {
      d: `M ${x1} ${y1} Q ${mx} ${my - curveLift} ${x2} ${y2}`,
      isIsland,
    };
  }, [selectedHub, selectedDest]);

  // Compute CSS transform so world (camera.x, camera.y) sits in viewport center
  const translateX = viewportSize.w / 2 - camera.x * effectiveScale;
  const translateY = viewportSize.h / 2 - camera.y * effectiveScale;

  // Minimap viewport rectangle in 0..1000 space
  const minimapRect = {
    x: Math.max(0, camera.x - viewportSize.w / (2 * effectiveScale)),
    y: Math.max(0, camera.y - viewportSize.h / (2 * effectiveScale)),
    w: Math.min(1000, viewportSize.w / effectiveScale),
    h: Math.min(1000, viewportSize.h / effectiveScale),
  };

  // Lazy-activate high-res regional LOD tiles as soon as user zooms near them
  useEffect(() => {
    if (camera.zoom < 1.25) return;
    const pad = 80;
    const vx1 = minimapRect.x - pad;
    const vy1 = minimapRect.y - pad;
    const vx2 = minimapRect.x + minimapRect.w + pad;
    const vy2 = minimapRect.y + minimapRect.h + pad;

    const toAdd: string[] = [];
    for (const tile of REGION_LOD_TILES) {
      if (activatedTiles.includes(tile.id)) continue;
      const overlaps =
        tile.x < vx2 &&
        tile.x + tile.size > vx1 &&
        tile.y < vy2 &&
        tile.y + tile.size > vy1;
      if (overlaps) toAdd.push(tile.id);
    }
    if (toAdd.length > 0) {
      setActivatedTiles((prev) => [...prev, ...toAdd]);
    }
  }, [camera.zoom, minimapRect.x, minimapRect.y, minimapRect.w, minimapRect.h, activatedTiles]);

  // Smooth crossfade opacity for high-res regional layers
  const lodOpacity = Math.max(0, Math.min(1, (camera.zoom - 1.32) / 0.42));

  return (
    <div
      ref={viewportRef}
      className={`relative w-full h-full overflow-hidden select-none touch-none ${
        isDragging ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      style={{ backgroundColor: 'var(--ocean-base)' }}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handlePointerUp}
      role="region"
      aria-label="Interactive pixel-art map of India"
    >
      {/* Subtle drifting ocean clouds (ambient, non-blocking) */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-10">
        <div
          className="anim-cloud absolute top-[14%] w-28 h-8 opacity-30"
          style={{ animationDelay: '-4s' }}
        >
          <svg viewBox="0 0 64 20" shapeRendering="crispEdges" className="w-full h-full">
            <path d="M12 16h40v-4h-4V8h-6V4H26v4h-8v4h-6z" fill="#FFFFFF" />
          </svg>
        </div>
        <div
          className="anim-cloud absolute top-[68%] w-24 h-7 opacity-25"
          style={{ animationDuration: '62s', animationDelay: '-28s' }}
        >
          <svg viewBox="0 0 64 20" shapeRendering="crispEdges" className="w-full h-full">
            <path d="M10 16h44v-4h-6V8H36V4H24v4h-8v4h-6z" fill="#FFFFFF" />
          </svg>
        </div>
      </div>

      {/* World Container (1000 x 1000 logical pixel coordinate space) */}
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          width: 1000,
          height: 1000,
          transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${effectiveScale})`,
          transition: isDragging ? 'none' : 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Layer 2: Pixel-Art India Base Map (feathered edge melts seamlessly into ocean) */}
        <img
          src="/assets/india-base-map.jpg"
          alt="Pixel art map of India including Jammu and Kashmir, Ladakh, Northeast, Lakshadweep, and Andaman Islands"
          draggable={false}
          className="map-edge-fade absolute inset-0 w-[1000px] h-[1000px] pointer-events-none"
        />

        {/* Layer 2b: Progressive High-Res Regional LOD Detail Layers (~5K effective zoom sharpness) */}
        {REGION_LOD_TILES.map((tile) =>
          activatedTiles.includes(tile.id) ? (
            <img
              key={tile.id}
              src={tile.src}
              alt=""
              draggable={false}
              className="region-lod-fade absolute pointer-events-none"
              style={{
                left: tile.x,
                top: tile.y,
                width: tile.size,
                height: tile.size,
                opacity: lodOpacity,
                transition: 'opacity 260ms ease-out',
              }}
            />
          ) : null
        )}

        {/* Layer 1: Ambient Curved Ocean Waves & Gently Sailing Sailboats */}
        <div className="absolute left-[110px] top-[615px]" style={{ transform: `scale(${1 / Math.pow(camera.zoom, 0.72)})` }}>
          <PixelWaveAccent delay={0} />
        </div>
        <div className="absolute left-[610px] top-[650px]" style={{ transform: `scale(${1 / Math.pow(camera.zoom, 0.72)})` }}>
          <PixelWaveAccent delay={1.7} />
        </div>
        <div className="absolute left-[560px] top-[860px]" style={{ transform: `scale(${1 / Math.pow(camera.zoom, 0.72)})` }}>
          <PixelWaveAccent delay={3.1} />
        </div>
        <div className="absolute left-[95px] top-[280px]" style={{ transform: `scale(${1 / Math.pow(camera.zoom, 0.72)})` }}>
          <PixelWaveAccent delay={2.2} />
        </div>
        <div className="absolute left-[885px] top-[560px]" style={{ transform: `scale(${1 / Math.pow(camera.zoom, 0.72)})` }}>
          <PixelWaveAccent delay={0.9} />
        </div>

        {/* Fixed-path sailing loops (smooth closed drift, no awkward flip + zoom-normalized size) */}
        <div className="absolute left-[145px] top-[640px]" style={{ transform: `scale(${1 / Math.pow(camera.zoom, 0.75)})` }}>
          <div className="anim-boat-west">
            <SailboatSprite size={40} />
          </div>
        </div>
        <div className="absolute left-[640px] top-[735px]" style={{ transform: `scale(${1 / Math.pow(camera.zoom, 0.75)})` }}>
          <div className="anim-boat-east">
            <SailboatSprite size={36} flip />
          </div>
        </div>

        {/* Layer 3: Progressive Vector Geography Detail (Rivers, Waterfalls, Mountain Passes on Zoom) */}
        <MapGeoDetails zoom={camera.zoom} />

        {/* Layer 4: Dynamic SVG Route Lines (Hub Arc + Multi-Stop Circuit Chain) */}
        <svg
          viewBox="0 0 1000 1000"
          className="absolute inset-0 w-[1000px] h-[1000px] pointer-events-none overflow-visible"
        >
          {/* Subtle passive routes from selected hub to visible destinations */}
          {selectedHub &&
            expandedPins.map((dest) => {
              if (dest.destination_id === selectedDestinationId) return null;
              const isOff = dest.seasons[String(selectedMonth)]?.weather_status === 'off';
              return (
                <line
                  key={`passive-${dest.destination_id}`}
                  x1={selectedHub.map_x}
                  y1={selectedHub.map_y}
                  x2={dest.map_x}
                  y2={dest.map_y}
                  stroke={isOff ? 'rgba(127,140,150,0.32)' : 'rgba(255,246,220,0.36)'}
                  strokeWidth={2 / camera.zoom}
                  strokeDasharray={`${5 / camera.zoom} ${6 / camera.zoom}`}
                />
              );
            })}

          {/* Active Hub -> Selected Destination Reachability Arc */}
          {hubArc && (
            <>
              <path
                d={hubArc.d}
                fill="none"
                stroke="#1C3144"
                strokeWidth={5.2 / camera.zoom}
                strokeDasharray={`${9 / camera.zoom} ${7 / camera.zoom}`}
                strokeLinecap="round"
                opacity="0.35"
              />
              <path
                d={hubArc.d}
                fill="none"
                stroke={hubArc.isIsland ? '#9CEAF5' : '#FFF6DC'}
                strokeWidth={3.1 / camera.zoom}
                strokeDasharray={hubArc.isIsland ? `${6 / camera.zoom} ${6 / camera.zoom}` : `${9 / camera.zoom} ${7 / camera.zoom}`}
                strokeLinecap="round"
                className="anim-route-active"
              />
            </>
          )}

          {/* Active Multi-Stop Circuit Chain (Kerala / Himachal / NE / Andaman) */}
          {activeCircuitPath && (
            <>
              <path
                d={activeCircuitPath}
                fill="none"
                stroke="#1C3144"
                strokeWidth={7 / camera.zoom}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity="0.45"
              />
              <path
                d={activeCircuitPath}
                fill="none"
                stroke="#F2B749"
                strokeWidth={3.8 / camera.zoom}
                strokeDasharray={`${8 / camera.zoom} ${5 / camera.zoom}`}
                strokeLinejoin="round"
                strokeLinecap="round"
                className="anim-route-active"
              />
            </>
          )}
        </svg>

        {/* Layer 5a: Departure Hub Castles (with waving pixel flags!) */}
        {hubs.map((hub) => {
          const isActive = hub.hub_id === selectedHubId;
          const invScale = 1 / Math.pow(camera.zoom, 0.72);
          return (
            <button
              key={hub.hub_id}
              type="button"
              onClick={() => onSelectHub(hub.hub_id)}
              onMouseEnter={onHoverSound}
              title={`Set starting hub to ${hub.name}`}
              className="no-pan absolute flex flex-col items-center cursor-pointer group focus:outline-none z-20"
              style={{
                left: hub.map_x,
                top: hub.map_y,
                transform: `translate(-50%, -68%) scale(${invScale})`,
              }}
            >
              <div className="transition-transform duration-150 group-hover:-translate-y-0.5">
                <HubCastleSprite flagColor={hub.flag_accent} size={isActive ? 44 : 36} selected={isActive} />
              </div>
              <span
                className={`px-1.5 py-0.5 text-[10px] font-extrabold tracking-[0.04em] uppercase leading-none border-[1.5px] rounded-[2px] whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-[#E8B949] text-[#1C3144] border-[#1C3144] shadow-[1.5px_1.5px_0_rgba(28,49,68,0.35)]'
                    : 'bg-[#FBF6E6] text-[#1C3144] border-[#1C3144] opacity-95 group-hover:bg-[#FFF6D6]'
                }`}
              >
                {hub.code}
                {isActive ? ' ★' : ''}
              </span>
            </button>
          );
        })}

        {/* Layer 5b: Zoom-Adaptive Regional Cluster Badges */}
        {clusterBadges.map(({ region, dests, hasWarning, tripTotal, peakCount }) => {
          const invScale = 1 / Math.pow(camera.zoom, 0.72);
          const allOff = peakCount === 0 && dests.every((d) => d.seasons[String(selectedMonth)]?.weather_status === 'off');
          const isHovered = hoveredRegionId === region.region_id;
          return (
            <button
              key={`cluster-${region.region_id}`}
              type="button"
              onClick={() => {
                focusWorldPoint(region.center_x, region.center_y, Math.max(region.cluster_min_zoom + 0.35, 2.0));
              }}
              onMouseEnter={() => {
                setHoveredRegionId(region.region_id);
                onHoverSound?.();
              }}
              onMouseLeave={() => setHoveredRegionId(null)}
              className={`no-pan absolute flex items-center gap-1.5 px-2.5 py-1.5 border-2 border-[#1C3144] cursor-pointer z-30 transition-all duration-150 ${
                allOff
                  ? 'bg-[#DDE5EA] text-[#3F4E5A]'
                  : isHovered
                    ? 'bg-[#FCE49A] text-[#1C3144] -translate-y-0.5'
                    : 'bg-[#FBF6E6] text-[#1C3144]'
              }`}
              style={{
                left: region.center_x,
                top: region.center_y,
                transform: `translate(-50%, -50%) scale(${invScale})`,
                boxShadow: '2.5px 2.5px 0 rgba(28,49,68,0.32)',
              }}
              aria-label={`Zoom into ${region.name}: ${dests.length} spots`}
            >
              <span
                className={`w-2.5 h-2.5 border border-[#1C3144] shrink-0 ${
                  allOff ? 'bg-[#7F8C96]' : peakCount > 0 ? 'bg-[#F28C28]' : 'bg-[#E8B949]'
                }`}
              />
              <span className="text-[11px] font-extrabold tracking-[0.03em] uppercase whitespace-nowrap leading-none">
                {region.name}
              </span>
              <span className="text-[10px] font-bold px-1 py-0.5 bg-[#1C3144] text-[#F6EED5] rounded-[1px] leading-none tabular-nums">
                {dests.length}
              </span>
              {hasWarning && (
                <AlertTriangle className="w-3.5 h-3.5 text-[#C9463C] shrink-0" />
              )}
              <span className="sr-only">{tripTotal} trips</span>
            </button>
          );
        })}

        {/* Layer 5c: Expanded Individual Destination Pins */}
        {expandedPins.map((dest) => {
          const season = dest.seasons[String(selectedMonth)];
          const isSelected = dest.destination_id === selectedDestinationId;
          const isCircuitStop = circuitStopIds.has(dest.destination_id);
          const hasWarning = (advisoryByDest.get(dest.destination_id)?.some((a) => a.severity === 'warning')) ?? false;
          const tripCount = tripCountByDest.counts.get(dest.destination_id) ?? 0;
          const isHoveredStop = hoveredStopIds.has(dest.destination_id);
          const displayPrice =
            isHoveredStop && hoveredTrip
              ? hoveredTrip.est_total_price
              : tripCountByDest.minPrice.get(dest.destination_id);
          const invScale = 1 / Math.pow(camera.zoom, 0.72);
          const circuitOrder = activeCircuitTrip?.stops.find((s) => s.destination_id === dest.destination_id)?.stop_order;

          return (
            <button
              key={dest.destination_id}
              type="button"
              onClick={() => onSelectDestination(dest.destination_id)}
              onMouseEnter={onHoverSound}
              className={`no-pan absolute flex flex-col items-center cursor-pointer group focus:outline-none ${
                isSelected ? 'z-40 anim-pin-selected' : isHoveredStop || isCircuitStop ? 'z-38' : 'z-30'
              }`}
              style={{
                left: dest.map_x,
                top: dest.map_y,
                transform: `translate(-50%, -88%) scale(${invScale})`,
                opacity: season?.weather_status === 'off' && !isSelected && !isCircuitStop && !isHoveredStop ? 0.88 : 1,
              }}
              aria-label={`${dest.name}, ${season?.weather_status ?? 'unknown'} season, ${tripCount} trips`}
            >
              {/* Anchor reticle + step badge tightly around the pin icon */}
              <div className="relative flex items-center justify-center">
                {isSelected && (
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
                    <SelectionReticle />
                  </div>
                )}

                {circuitOrder !== undefined && (
                  <span className="absolute -top-2.5 -right-2.5 bg-[#1C3144] text-[#F2B749] text-[9.5px] font-extrabold w-4 h-4 rounded-[2px] flex items-center justify-center border border-[#F6EED5] z-20">
                    {circuitOrder}
                  </span>
                )}

                <div className={`transition-transform duration-150 ${isHoveredStop ? '-translate-y-1 scale-110' : 'group-hover:-translate-y-1'}`}>
                  <DestinationPinSprite
                    weather={season?.weather_status ?? 'shoulder'}
                    selected={isSelected || isHoveredStop}
                    hasWarning={hasWarning}
                    isCircuitStop={isCircuitStop}
                    size={isSelected ? 32 : 26}
                  />
                </div>
              </div>

              <span
                className={`mt-0.5 px-1.5 py-0.5 text-[10px] font-extrabold tracking-[0.02em] uppercase leading-none border-[1.5px] rounded-[2px] whitespace-nowrap shadow-[1.5px_1.5px_0_rgba(28,49,68,0.3)] transition-colors ${
                  isHoveredStop
                    ? 'bg-[#E8B949] text-[#1C3144] border-[#1C3144]'
                    : isSelected
                      ? 'bg-[#1C3144] text-[#FBF6E6] border-[#F6EED5]'
                      : season?.weather_status === 'off'
                        ? 'bg-[#EEF3F7] text-[#1C3144] border-[#1C3144]'
                        : 'bg-[#FBF6E6] text-[#1C3144] border-[#1C3144] group-hover:bg-[#FFF5D0]'
                }`}
              >
                {shortMapLabel(dest.name)}
                {(camera.zoom >= 1.9 || isHoveredStop) && displayPrice !== undefined && (
                  <span className={`ml-1 tabular-nums ${isHoveredStop ? 'font-extrabold' : 'font-bold opacity-80'}`}>
                    {formatCompactINR(displayPrice)}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Empty filter state banner */}
      {visibleDestinations.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-30 p-4">
          <div className="pixel-panel px-4 py-3 text-center max-w-xs pointer-events-auto">
            <p className="font-display font-bold text-sm uppercase text-[#1C3144]">No matching spots</p>
            <p className="text-xs text-[#4C6275] mt-1">
              {bestTimeOnly
                ? 'Try turning off "Best Time Only" or switching months.'
                : 'Clear a vibe filter to reveal more destinations.'}
            </p>
          </div>
        </div>
      )}

      {/* Top-left compact legend (never collides with bottom dock or Compare Tray) */}
      <div className="hidden md:flex items-center gap-3 absolute top-2.5 left-2.5 z-20 bg-[#F6EED5]/95 border-2 border-[#1C3144] rounded-[2px] px-2.5 py-1 shadow-[2px_2px_0_rgba(28,49,68,0.22)] pointer-events-none">
        <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-[0.04em] text-[#1C3144]">
          <span className="w-2.5 h-2.5 bg-[#F28C28] border border-[#1C3144]" /> PEAK
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-[0.04em] text-[#1C3144]">
          <span className="w-2.5 h-2.5 bg-[#E8B949] border border-[#1C3144]" /> MIXED
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-[0.04em] text-[#4C6275]">
          <span className="w-2.5 h-2.5 bg-[#7F8C96] border border-[#1C3144]" /> OFF
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-[0.04em] text-[#1C3144]">
          <span className="w-3 h-[3px] bg-[#F2B749] border border-[#1C3144]" /> CIRCUIT
        </span>
      </div>

      {/* Subtle bottom hint (only when zoomed out AND Compare Tray isn't visible) */}
      {camera.zoom < 1.3 && !selectedDestinationId && !compareActive && (
        <div
          className="hidden xl:flex absolute bottom-3 left-1/2 -translate-x-1/2 z-20 pointer-events-none"
        >
          <div className="bg-[#1C3144]/90 text-[#F6EED5] text-[10.5px] font-bold tracking-[0.04em] uppercase px-3 py-1 border-2 border-[#F6EED5] rounded-[2px] shadow-[2px_2px_0_rgba(0,0,0,0.22)] whitespace-nowrap">
            Click a region badge to zoom · Drag to pan · Scroll to zoom
          </div>
        </div>
      )}

      {/* ============================================================
          SLOT F — BOTTOM-LEFT MAP DOCK (Compass, Minimap, Zoom +/-)
          ============================================================ */}
      <div className="absolute bottom-14 lg:bottom-3 left-3 z-30 flex items-end gap-2.5 pointer-events-none">
        <div className="hidden sm:flex flex-col items-center gap-2">
          <CompassRoseSprite size={52} />
          {showMinimap && (
            <button
              type="button"
              onClick={handleResetView}
              className="pointer-events-auto relative w-[92px] h-[92px] bg-[#47B6C7] border-2 border-[#1C3144] shadow-[2.5px_2.5px_0_rgba(28,49,68,0.3)] overflow-hidden cursor-pointer hover:brightness-105"
              title="Click minimap to reset view"
              aria-label="Minimap overview — click to reset zoom"
            >
              <img
                src="/assets/india-base-map.jpg"
                alt=""
                className="pixelated w-full h-full object-cover opacity-90"
                draggable={false}
              />
              {/* Dots for visible destinations */}
              {destinations
                .filter((d) => visibleIds.has(d.destination_id))
                .map((d) => (
                  <span
                    key={`mm-${d.destination_id}`}
                    className="absolute w-1.5 h-1.5 bg-[#F28C28] border border-[#1C3144]"
                    style={{
                      left: `${d.map_x / 10}%`,
                      top: `${d.map_y / 10}%`,
                      transform: 'translate(-50%, -50%)',
                    }}
                  />
                ))}
              {/* Active viewport box */}
              <div
                className="absolute border-2 border-[#FFF6DC] bg-white/10 pointer-events-none"
                style={{
                  left: `${minimapRect.x / 10}%`,
                  top: `${minimapRect.y / 10}%`,
                  width: `${minimapRect.w / 10}%`,
                  height: `${minimapRect.h / 10}%`,
                }}
              />
            </button>
          )}
        </div>

        {/* Zoom Controls */}
        <div className="pointer-events-auto flex flex-col gap-1">
          <button
            type="button"
            onClick={() => setCamera((c) => clampCamera({ ...c, zoom: c.zoom * 1.32 }))}
            className="pixel-btn pixel-btn-cream w-8 h-8"
            aria-label="Zoom in"
            title="Zoom in"
          >
            <Plus className="w-4 h-4" strokeWidth={2.6} />
          </button>
          <button
            type="button"
            onClick={() => setCamera((c) => clampCamera({ ...c, zoom: c.zoom / 1.32 }))}
            className="pixel-btn pixel-btn-cream w-8 h-8"
            aria-label="Zoom out"
            title="Zoom out"
          >
            <Minus className="w-4 h-4" strokeWidth={2.6} />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className="pixel-btn pixel-btn-cream w-8 h-8"
            aria-label="Reset map view"
            title="Reset map view"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.5} />
          </button>
          <button
            type="button"
            onClick={() => setShowMinimap((v) => !v)}
            className="hidden sm:inline-flex pixel-btn pixel-btn-cream w-8 h-8"
            aria-label="Toggle minimap"
            title={showMinimap ? 'Hide minimap' : 'Show minimap'}
          >
            <Layers className="w-3.5 h-3.5" strokeWidth={2.4} />
          </button>
        </div>
      </div>
    </div>
  );
};
