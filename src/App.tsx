import { useCallback, useEffect, useMemo, useState } from 'react';
import { GitCompareArrows } from 'lucide-react';
import type { Advisory, AtlasDataset, AtlasMeta, Destination, Trip } from './types/atlas';
import { TopHudBar } from './components/TopHudBar';
import { AtlasMap } from './components/AtlasMap';
import { LocationPanel } from './components/LocationPanel';
import { CompareModal, ItineraryModal } from './components/TripModals';
import { playSfx } from './lib/audio';

const MAX_COMPARE = 3;

export default function App() {
  const [dataset, setDataset] = useState<AtlasDataset | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [selectedMonth, setSelectedMonth] = useState<number>(12); // Default DEC to showcase honest winter filtering
  const [selectedHubId, setSelectedHubId] = useState<string>('bengaluru');
  const [selectedVibes, setSelectedVibes] = useState<string[]>([]);
  const [bestTimeOnly, setBestTimeOnly] = useState<boolean>(false);
  const [selectedDestinationId, setSelectedDestinationId] = useState<string | null>(null);
  const [activeCircuitTripId, setActiveCircuitTripId] = useState<string | null>(null);
  const [hoveredTripId, setHoveredTripId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  const [itineraryTripId, setItineraryTripId] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);

  // Load contract-locked JSON bundle
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [metaRes, destRes, tripRes, advRes] = await Promise.all([
          fetch('/data/atlas-meta.json'),
          fetch('/data/destinations.json'),
          fetch('/data/trips.json'),
          fetch('/data/advisories.json'),
        ]);
        if (!metaRes.ok || !destRes.ok || !tripRes.ok || !advRes.ok) {
          throw new Error('Failed to load Atlas data bundle.');
        }
        const [meta, destinations, trips, advisories] = (await Promise.all([
          metaRes.json(),
          destRes.json(),
          tripRes.json(),
          advRes.json(),
        ])) as [AtlasMeta, Destination[], Trip[], Advisory[]];

        if (!cancelled) {
          setDataset({ meta, destinations, trips, advisories });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load map data.');
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  // Close modals on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setItineraryTripId(null);
        setCompareOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Filter advisories by selected month so winter pass closures disappear in summer!
  const activeMonthAdvisories = useMemo(() => {
    if (!dataset) return [];
    return dataset.advisories.filter(
      (a) => !a.active_months || a.active_months.includes(selectedMonth)
    );
  }, [dataset, selectedMonth]);

  const visibleDestinations = useMemo(() => {
    if (!dataset) return [];
    return dataset.destinations.filter((dest) => {
      if (bestTimeOnly && dest.seasons[String(selectedMonth)]?.weather_status === 'off') {
        return false;
      }
      if (selectedVibes.length > 0 && !selectedVibes.every((v) => dest.vibes.includes(v))) {
        return false;
      }
      return true;
    });
  }, [dataset, bestTimeOnly, selectedMonth, selectedVibes]);

  const handleToggleVibe = useCallback(
    (vibe: string) => {
      playSfx('select', soundEnabled);
      setSelectedVibes((prev) =>
        prev.includes(vibe) ? prev.filter((v) => v !== vibe) : [...prev, vibe]
      );
    },
    [soundEnabled]
  );

  const handleSelectDestination = useCallback(
    (destId: string | null) => {
      playSfx(destId ? 'open' : 'select', soundEnabled);
      setSelectedDestinationId(destId);
      setActiveCircuitTripId(null);
    },
    [soundEnabled]
  );

  const handleToggleCompare = useCallback(
    (tripId: string) => {
      playSfx('compare', soundEnabled);
      setCompareIds((prev) => {
        if (prev.includes(tripId)) return prev.filter((id) => id !== tripId);
        if (prev.length >= MAX_COMPARE) return [...prev.slice(1), tripId];
        return [...prev, tripId];
      });
    },
    [soundEnabled]
  );

  const handleResetHome = useCallback(() => {
    playSfx('select', soundEnabled);
    setSelectedDestinationId(null);
    setActiveCircuitTripId(null);
    setSelectedVibes([]);
    setBestTimeOnly(false);
  }, [soundEnabled]);

  if (error) {
    return (
      <div className="w-full h-full flex items-center justify-center p-6 bg-[#47B6C7]">
        <div className="pixel-panel p-6 max-w-sm text-center">
          <h1 className="font-display font-bold text-lg uppercase">Map Load Error</h1>
          <p className="text-xs text-[#4C6275] mt-2">{error}</p>
        </div>
      </div>
    );
  }

  if (!dataset) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#47B6C7]">
        <div className="pixel-panel px-5 py-3 flex items-center gap-3">
          <img src="/assets/compass-icon.svg" alt="" className="pixelated w-8 h-8 animate-pulse" />
          <span className="font-display font-bold text-sm uppercase text-[#1C3144]">
            Charting Wayfarer&apos;s Atlas…
          </span>
        </div>
      </div>
    );
  }

  const { meta, destinations, trips } = dataset;
  const selectedHub = meta.hubs.find((h) => h.hub_id === selectedHubId) ?? meta.hubs[0];
  const selectedDestination =
    destinations.find((d) => d.destination_id === selectedDestinationId) ?? null;
  const itineraryTrip = itineraryTripId
    ? trips.find((t) => t.trip_id === itineraryTripId) ?? null
    : null;
  const comparedTrips = compareIds
    .map((id) => trips.find((t) => t.trip_id === id))
    .filter((t): t is Trip => Boolean(t));

  return (
    <div className="relative w-full h-full flex flex-col overflow-hidden bg-[#47B6C7]">
      {/* Top Modular HUD Bar (Slots A, B, C) */}
      <TopHudBar
        hubs={meta.hubs}
        selectedMonth={selectedMonth}
        selectedHubId={selectedHubId}
        selectedVibes={selectedVibes}
        bestTimeOnly={bestTimeOnly}
        compareCount={compareIds.length}
        soundEnabled={soundEnabled}
        onChangeMonth={(m) => {
          playSfx('select', soundEnabled);
          setSelectedMonth(m);
        }}
        onChangeHub={(h) => {
          playSfx('select', soundEnabled);
          setSelectedHubId(h);
        }}
        onToggleVibe={handleToggleVibe}
        onToggleBestTimeOnly={() => {
          playSfx('select', soundEnabled);
          setBestTimeOnly((v) => !v);
        }}
        onOpenCompare={() => {
          playSfx('open', soundEnabled);
          setCompareOpen(true);
        }}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        onResetHome={handleResetHome}
      />

      {/* Main Split Workspace: Expandable Map + Right Inspector Rail (Slot E) */}
      <main className="relative flex-1 flex min-h-0 overflow-hidden">
        <div className="relative flex-1 min-w-0 h-full">
          <AtlasMap
            regions={meta.regions}
            hubs={meta.hubs}
            destinations={destinations}
            visibleDestinations={visibleDestinations}
            trips={trips}
            advisories={activeMonthAdvisories}
            selectedMonth={selectedMonth}
            selectedHubId={selectedHubId}
            selectedDestinationId={selectedDestinationId}
            activeCircuitTripId={activeCircuitTripId}
            hoveredTripId={hoveredTripId}
            onSelectDestination={handleSelectDestination}
            onSelectHub={(h) => {
              playSfx('select', soundEnabled);
              setSelectedHubId(h);
            }}
            onHoverSound={() => playSfx('hover', soundEnabled)}
            bestTimeOnly={bestTimeOnly}
            compareActive={compareIds.length > 0}
          />

          {/* SLOT G — Reserved Bottom-Center Floating Compare Tray */}
          {compareIds.length > 0 && (
            <div className="hidden lg:flex absolute bottom-3 left-1/2 -translate-x-1/2 z-40">
              <div className="pixel-panel px-3 py-1.5 flex items-center gap-2.5 bg-[#FBF6E6]">
                <GitCompareArrows className="w-4 h-4 text-[#1C3144]" />
                <span className="text-[11px] font-extrabold tracking-[0.03em] uppercase text-[#1C3144] tabular-nums">
                  {compareIds.length} / {MAX_COMPARE} TRIP{compareIds.length > 1 ? 'S' : ''} SELECTED
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playSfx('open', soundEnabled);
                    setCompareOpen(true);
                  }}
                  className="pixel-btn pixel-btn-blue px-2.5 py-1 text-[11px] uppercase"
                >
                  COMPARE NOW
                </button>
              </div>
            </div>
          )}
        </div>

        <LocationPanel
          regions={meta.regions}
          destinations={destinations}
          selectedDestination={selectedDestination}
          selectedHub={selectedHub}
          selectedMonth={selectedMonth}
          trips={trips}
          operators={meta.operators}
          advisories={activeMonthAdvisories}
          compareIds={compareIds}
          onSelectDestination={handleSelectDestination}
          onHoverCircuit={setActiveCircuitTripId}
          onHoverTrip={setHoveredTripId}
          onToggleCompare={handleToggleCompare}
          onOpenItinerary={(tripId) => {
            playSfx('open', soundEnabled);
            setItineraryTripId(tripId);
          }}
        />
      </main>

      {/* Single Trip Itinerary Modal */}
      <ItineraryModal
        trip={itineraryTrip}
        operator={itineraryTrip ? meta.operators.find((o) => o.operator_id === itineraryTrip.operator_id) : undefined}
        destinations={destinations}
        selectedHub={selectedHub}
        isCompared={itineraryTrip ? compareIds.includes(itineraryTrip.trip_id) : false}
        onToggleCompare={handleToggleCompare}
        onClose={() => setItineraryTripId(null)}
      />

      {/* Multi-Trip Compare Modal */}
      <CompareModal
        open={compareOpen}
        trips={comparedTrips}
        operators={meta.operators}
        destinations={destinations}
        selectedHub={selectedHub}
        onRemoveTrip={(id) => setCompareIds((prev) => prev.filter((x) => x !== id))}
        onClearAll={() => setCompareIds([])}
        onClose={() => setCompareOpen(false)}
      />
    </div>
  );
}
