import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Compass,
  ExternalLink,
  MapPin,
  Navigation,
  Plus,
  Route,
  ShieldAlert,
  Utensils,
  Users,
  X,
  ChevronUp,
  ChevronDown,
  Clock,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  Advisory,
  DepartureHub,
  Destination,
  Operator,
  Region,
  Trip,
} from '../types/atlas';
import {
  MONTHS,
  crowdLabel,
  formatCompactINR,
  formatINR,
  formatMonthRange,
  formatShortDate,
  relativeAge,
  shortPlaceName,
  weatherLabel,
} from '../lib/format';
import { PixelBadge, PixelPanel } from './PixelUI';
import { TripStyleIcon } from './PixelSprites';

interface LocationPanelProps {
  regions: Region[];
  destinations: Destination[];
  selectedDestination: Destination | null;
  selectedHub: DepartureHub;
  selectedMonth: number;
  trips: Trip[];
  operators: Operator[];
  advisories: Advisory[];
  compareIds: string[];
  onSelectDestination: (destId: string | null) => void;
  onHoverCircuit: (tripId: string | null) => void;
  onHoverTrip?: (tripId: string | null) => void;
  onToggleCompare: (tripId: string) => void;
  onOpenItinerary: (tripId: string) => void;
  onCloseMobile?: () => void;
}

type PanelTab = 'trips' | 'info' | 'seasons';

export const LocationPanel: React.FC<LocationPanelProps> = ({
  regions,
  destinations,
  selectedDestination,
  selectedHub,
  selectedMonth,
  trips,
  operators,
  advisories,
  compareIds,
  onSelectDestination,
  onHoverCircuit,
  onHoverTrip,
  onToggleCompare,
  onOpenItinerary,
}) => {
  const [activeTab, setActiveTab] = useState<PanelTab>('trips');
  const [mobileExpanded, setMobileExpanded] = useState(false);

  const operatorMap = useMemo(
    () => new Map(operators.map((o) => [o.operator_id, o])),
    [operators]
  );

  const destMap = useMemo(
    () => new Map(destinations.map((d) => [d.destination_id, d])),
    [destinations]
  );

  // Trips touching the selected destination
  const { singleTrips, circuitTrips, priceRange, bestMonths } = useMemo(() => {
    if (!selectedDestination) {
      return { singleTrips: [], circuitTrips: [], priceRange: null, bestMonths: [] };
    }
    const matching = trips.filter((t) =>
      t.stops.some((s) => s.destination_id === selectedDestination.destination_id)
    );
    const single = matching.filter((t) => t.trip_scope === 'single_spot');
    const circuit = matching.filter((t) => t.trip_scope === 'multi_spot_circuit');
    const prices = matching.map((t) => t.est_total_price);
    const range =
      prices.length > 0 ? { min: Math.min(...prices), max: Math.max(...prices) } : null;
    const peak = Object.entries(selectedDestination.seasons)
      .filter(([, s]) => s.weather_status === 'peak')
      .map(([m]) => Number(m));
    return {
      singleTrips: single,
      circuitTrips: circuit,
      priceRange: range,
      bestMonths: peak,
    };
  }, [selectedDestination, trips]);

  const activeAdvisories = useMemo(() => {
    if (!selectedDestination) return [];
    return advisories.filter(
      (a) =>
        a.affected_destinations.includes(selectedDestination.destination_id) ||
        a.affected_regions.includes(selectedDestination.region_id)
    );
  }, [selectedDestination, advisories]);

  const currentSeason = selectedDestination?.seasons[String(selectedMonth)];
  const reach = selectedDestination?.reachability[selectedHub.hub_id];

  const weatherTone =
    currentSeason?.weather_status === 'peak'
      ? 'good'
      : currentSeason?.weather_status === 'shoulder'
        ? 'warn'
        : 'off';

  const crowdTone =
    currentSeason?.crowd_level === 'quiet'
      ? 'good'
      : currentSeason?.crowd_level === 'moderate'
        ? 'cream'
        : 'warn';

  const renderTripCard = (trip: Trip) => {
    const op = operatorMap.get(trip.operator_id);
    const isCompared = compareIds.includes(trip.trip_id);
    const isActiveMonth = trip.active_months.includes(selectedMonth);
    const isCircuit = trip.trip_scope === 'multi_spot_circuit';
    const sortedStops = [...trip.stops].sort((a, b) => a.stop_order - b.stop_order);

    return (
      <div
        key={trip.trip_id}
        className={`pixel-card pixel-card-interactive p-2.5 flex flex-col gap-2 ${
          !isActiveMonth ? 'opacity-78 border-dashed' : ''
        }`}
        onMouseEnter={() => {
          onHoverTrip?.(trip.trip_id);
          if (isCircuit) onHoverCircuit(trip.trip_id);
        }}
        onMouseLeave={() => {
          onHoverTrip?.(null);
          if (isCircuit) onHoverCircuit(null);
        }}
      >
        {/* Top row: sprite + title + operator */}
        <div className="flex items-start gap-2.5">
          <div className="w-10 h-10 shrink-0 bg-[#F6EED5] border-[1.5px] border-[#1C3144] flex items-center justify-center">
            <TripStyleIcon style={trip.style_sprite} size={32} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1">
              <span className="font-bold text-[13px] leading-tight text-[#1C3144] truncate">
                {trip.title}
              </span>
              {op && (
                <span
                  className="text-[10px] font-extrabold px-1.5 py-0.5 text-white border border-[#1C3144] rounded-[2px] shrink-0"
                  style={{ backgroundColor: op.brand_accent }}
                  title={op.name}
                >
                  {op.short_badge}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1 mt-0.5">
              <span className="text-[11px] font-semibold text-[#1C3144] tabular-nums">
                {trip.days}D/{trip.nights}N
              </span>
              <span className="text-[#4C6275] text-[10px]">•</span>
              <span className="text-[11px] text-[#4C6275] truncate">
                {trip.start_type === 'major_hub'
                  ? `ex-${trip.start_location_name.replace(/^Bangalore$/i, 'Bengaluru')}`
                  : `Gateway: ${trip.start_location_name.replace(/^Bangalore$/i, 'Bengaluru')}`}
              </span>
              {trip.edition_label && trip.edition_label.toUpperCase() !== 'LIVE EXTRACT' && (
                <PixelBadge tone="blue" className="text-[9.5px] py-0 px-1">
                  {trip.edition_label}
                </PixelBadge>
              )}
              {!isActiveMonth && (
                <PixelBadge tone="off" className="text-[9.5px] py-0 px-1">
                  NOT IN {MONTHS[selectedMonth - 1]}
                </PixelBadge>
              )}
            </div>
          </div>
        </div>

        {/* Circuit stops strip */}
        {isCircuit && sortedStops.length > 1 && (
          <div className="flex flex-wrap items-center gap-1 bg-[#F6EED5] border border-[#BFA97A] px-2 py-1 text-[10.5px]">
            <Route className="w-3 h-3 text-[#7D440D] shrink-0" />
            {sortedStops.map((s, idx) => (
              <React.Fragment key={s.destination_id}>
                <span
                  className={`font-semibold ${
                    s.destination_id === selectedDestination?.destination_id
                      ? 'text-[#1C3144] underline'
                      : 'text-[#4C6275]'
                  }`}
                >
                  {shortPlaceName(destMap.get(s.destination_id)?.name ?? s.destination_id)}
                </span>
                {idx < sortedStops.length - 1 && <span className="text-[#9F8A5E]">→</span>}
              </React.Fragment>
            ))}
          </div>
        )}

        {/* Upcoming dates + pickup strip right on the card! */}
        {(trip.next_batches.length > 0 || (trip.pickup_note && !trip.pickup_note.startsWith('Auto-extracted'))) && (
          <div className="flex flex-col gap-0.5 text-[10.5px] bg-[#F2E9CF] border border-[#CBB88A] px-2 py-1">
            {trip.next_batches.length > 0 && (
              <div className="flex items-center gap-1 text-[#1C3144] font-semibold tabular-nums truncate">
                <Calendar className="w-3 h-3 shrink-0 text-[#3D9A5C]" />
                <span className="truncate">
                  {trip.next_batches
                    .slice(0, 3)
                    .map((b) => formatShortDate(b.date))
                    .join(' · ')}
                  {trip.next_batches.length > 3 ? ` +${trip.next_batches.length - 3}` : ''}
                </span>
              </div>
            )}
            {trip.pickup_note && !trip.pickup_note.startsWith('Auto-extracted') && (
              <div className="text-[10px] text-[#4C6275] truncate" title={trip.pickup_note}>
                <strong className="text-[#1C3144]">Pickup:</strong> {trip.pickup_note}
              </div>
            )}
          </div>
        )}

        {/* Pricing reality row */}
        <div className="flex items-end justify-between gap-2 pt-0.5 border-t border-[#E3D7B4]">
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-extrabold text-[15px] text-[#1C3144] tabular-nums tracking-tight">
                {formatINR(trip.est_total_price)}
              </span>
              <span className="text-[10px] font-medium text-[#4C6275]">est. total</span>
              {trip.price_changed_delta !== null && trip.price_changed_delta !== 0 && (
                <span
                  className={`inline-flex items-center text-[10px] font-bold tabular-nums ${
                    trip.price_changed_delta < 0 ? 'text-[#1B5130]' : 'text-[#84231C]'
                  }`}
                  title="Snapshot price change vs previous scrape"
                >
                  {trip.price_changed_delta < 0 ? (
                    <TrendingDown className="w-3 h-3 mr-0.5" />
                  ) : (
                    <TrendingUp className="w-3 h-3 mr-0.5" />
                  )}
                  {formatCompactINR(Math.abs(trip.price_changed_delta))}
                </span>
              )}
            </div>
            <div className="text-[10px] text-[#4C6275] leading-tight">
              Base {formatINR(trip.headline_price)} · {trip.sharing_tier} ·{' '}
              {trip.gst_included === true
                ? 'GST incl.'
                : trip.gst_included === false
                  ? '+5% GST'
                  : 'GST unverified'}
            </div>
          </div>

          {trip.group_size_max && (
            <div className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-[#4C6275] shrink-0">
              <Users className="w-3 h-3" />
              <span>
                {trip.group_size_min ? `${trip.group_size_min}–` : '≤'}
                {trip.group_size_max}
              </span>
            </div>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenItinerary(trip.trip_id)}
            className="pixel-btn pixel-btn-gold flex-1 py-1 px-2 text-[11px] uppercase"
          >
            ITINERARY
          </button>
          <button
            type="button"
            onClick={() => onToggleCompare(trip.trip_id)}
            className={`pixel-btn py-1 px-2 text-[11px] uppercase ${
              isCompared ? 'pixel-btn-blue' : 'pixel-btn-cream'
            }`}
            title={isCompared ? 'Remove from compare' : 'Add to side-by-side compare'}
          >
            {isCompared ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            <span>{isCompared ? 'ADDED' : 'COMPARE'}</span>
          </button>
          <a
            href={trip.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="pixel-btn pixel-btn-cream w-7 h-7 shrink-0"
            title={`Open ${op?.name ?? 'operator'} site`}
            aria-label={`Open ${op?.name ?? 'operator'} site`}
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    );
  };

  const panelBody = selectedDestination ? (
    <div key={selectedDestination.destination_id} className="anim-panel-in flex flex-col gap-2.5">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display font-bold text-[20px] leading-none text-[#1C3144] uppercase truncate">
            {selectedDestination.name}
          </h2>
          <p className="text-[11px] font-bold text-[#4C6275] uppercase tracking-[0.08em] mt-1">
            {selectedDestination.state}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSelectDestination(null)}
          className="pixel-btn pixel-btn-cream w-7 h-7 shrink-0"
          aria-label="Back to Atlas overview"
          title="Back to Atlas overview"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Quick Pulse Pills */}
      <div className="flex flex-wrap gap-1">
        <PixelBadge tone="cream">
          <Clock className="w-2.5 h-2.5" />
          IDEAL {selectedDestination.ideal_days_min}–{selectedDestination.ideal_days_max}D
        </PixelBadge>
        {priceRange && (
          <PixelBadge tone="cream" className="tabular-nums">
            {formatCompactINR(priceRange.min)}–{formatCompactINR(priceRange.max)}
          </PixelBadge>
        )}
        <PixelBadge tone="gold">BEST: {formatMonthRange(bestMonths)}</PixelBadge>
      </div>

      {/* Postcard Banner */}
      <div className="relative border-2 border-[#1C3144] overflow-hidden bg-[#69CBD9] shadow-[inset_0_0_0_1px_#fff]">
        <img
          src={selectedDestination.postcard_asset ?? '/assets/postcards/kerala.jpg'}
          alt={`${selectedDestination.name} pixel art postcard`}
          className="w-full h-[132px] object-cover block"
        />
        <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1">
          {currentSeason && (
            <PixelBadge tone={weatherTone}>
              {MONTHS[selectedMonth - 1]}: {weatherLabel(currentSeason.weather_status)}
            </PixelBadge>
          )}
          {currentSeason && (
            <PixelBadge tone={crowdTone}>{crowdLabel(currentSeason.crowd_level)}</PixelBadge>
          )}
        </div>
        {selectedDestination.food.is_famous && (
          <div className="absolute top-1.5 right-1.5">
            <PixelBadge tone="gold" title={`Famous for ${selectedDestination.food.style}`}>
              <Utensils className="w-2.5 h-2.5" /> FOOD
            </PixelBadge>
          </div>
        )}
      </div>

      {/* Live Advisory Banner (if any active) */}
      {activeAdvisories.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {activeAdvisories.map((adv) => (
            <div
              key={adv.advisory_id}
              className={`border-2 border-[#1C3144] px-2.5 py-1.5 text-[11.5px] leading-snug ${
                adv.severity === 'warning'
                  ? 'bg-[#FADAD7] text-[#5B1712]'
                  : 'bg-[#FCE9CC] text-[#5B3108]'
              }`}
            >
              <div className="flex items-start gap-1.5 font-display font-bold uppercase text-[11px]">
                {adv.severity === 'warning' ? (
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#C9463C]" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#D9822B]" />
                )}
                <span>{adv.title}</span>
              </div>
              <p className="mt-0.5 text-[11px]">{adv.summary}</p>
              <div className="mt-1 flex items-center justify-between text-[10px] opacity-80">
                <a
                  href={adv.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:opacity-100"
                >
                  {adv.source_name}
                </a>
                <span>{relativeAge(adv.observed_at)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Reachability Strip from Selected Hub */}
      {reach && (
        <div className="flex items-center justify-between gap-2 bg-[#E9DEC1] border-[1.5px] border-[#1C3144] px-2.5 py-1.5 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <Navigation className="w-3.5 h-3.5 text-[#1C3144] shrink-0" />
            <span className="font-semibold truncate">
              From {selectedHub.code}: {reach.approx_hours}
            </span>
          </div>
          <span className="font-extrabold text-[10.5px] text-[#1C3144] tabular-nums shrink-0 uppercase">
            {reach.mode === 'flight+ferry' ? 'AIR+FERRY · ' : ''}
            {formatCompactINR(reach.cost_min)}–{formatCompactINR(reach.cost_max)} RT
          </span>
        </div>
      )}

      {/* Modular Inspector Rail Tabs */}
      <div className="grid grid-cols-3 border-2 border-[#1C3144] bg-[#E3D7B4]">
        {(
          [
            { id: 'trips', label: `TRIPS (${singleTrips.length + circuitTrips.length})` },
            { id: 'info', label: 'INFO & FOOD' },
            { id: 'seasons', label: 'SEASONS' },
          ] as const
        ).map((tab, idx) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`font-bold tracking-[0.03em] text-[10.5px] py-1.5 cursor-pointer transition-colors ${
              idx > 0 ? 'border-l-2 border-[#1C3144]' : ''
            } ${
              activeTab === tab.id
                ? 'bg-[#FBF6E6] text-[#1C3144]'
                : 'text-[#4C6275] hover:bg-[#EFE6CB]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB: TRIPS */}
      {activeTab === 'trips' && (
        <div className="flex flex-col gap-3">
          {singleTrips.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="font-bold text-[10.5px] uppercase text-[#4C6275] tracking-[0.06em] flex items-center gap-1">
                <MapPin className="w-3 h-3" /> SINGLE-SPOT / WEEKEND ({singleTrips.length})
              </div>
              {singleTrips.map(renderTripCard)}
            </div>
          )}

          {circuitTrips.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="font-bold text-[10.5px] uppercase text-[#4C6275] tracking-[0.06em] flex items-center gap-1">
                <Route className="w-3 h-3" /> CIRCUITS INCLUDING {shortPlaceName(selectedDestination.name).toUpperCase()} ({circuitTrips.length})
              </div>
              <p className="text-[10.5px] text-[#4C6275] -mt-1">
                Hover a circuit card to trace its multi-stop route on the map.
              </p>
              {circuitTrips.map(renderTripCard)}
            </div>
          )}

          {singleTrips.length === 0 && circuitTrips.length === 0 && (
            <div className="pixel-card p-3 text-center text-xs text-[#4C6275]">
              No trips match current filters for this destination.
            </div>
          )}
        </div>
      )}

      {/* TAB: INFO & FOOD */}
      {activeTab === 'info' && (
        <div className="flex flex-col gap-2.5 text-[12px]">
          <div className="pixel-card p-2.5">
            <div className="font-display font-bold text-[11.5px] uppercase mb-1">Field Guide</div>
            <p className="text-[#1C3144] leading-relaxed">{selectedDestination.summary}</p>
            {selectedDestination.permits_note && (
              <div className="mt-2 bg-[#FCE9CC] border border-[#1C3144] px-2 py-1 text-[11px] text-[#5B3108]">
                <strong>Permit note:</strong> {selectedDestination.permits_note}
              </div>
            )}
          </div>

          <div className="pixel-card p-2.5">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-display font-bold text-[11.5px] uppercase inline-flex items-center gap-1">
                <Utensils className="w-3.5 h-3.5" /> Local Food Style
              </span>
              <PixelBadge tone={selectedDestination.food.is_famous ? 'gold' : 'cream'}>
                {selectedDestination.food.is_famous ? 'FOOD FAMOUS' : 'CASUAL FARE'}
              </PixelBadge>
            </div>
            <p className="text-[11.5px] font-semibold text-[#1C3144]">
              {selectedDestination.food.style ?? 'Simple regional meals'}
            </p>
            {selectedDestination.food.signature_dishes.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1.5">
                {selectedDestination.food.signature_dishes.map((dish) => (
                  <span
                    key={dish}
                    className="px-1.5 py-0.5 bg-[#F6EED5] border border-[#1C3144] text-[10.5px] font-medium"
                  >
                    {dish}
                  </span>
                ))}
              </div>
            )}
          </div>

          {currentSeason && (
            <div className="pixel-card p-2.5">
              <div className="font-display font-bold text-[11.5px] uppercase mb-1">
                {MONTHS[selectedMonth - 1]} Conditions
              </div>
              <p className="text-[11.5px] text-[#1C3144] leading-relaxed">{currentSeason.note}</p>
            </div>
          )}
        </div>
      )}

      {/* TAB: SEASONS (12-Month Matrix) */}
      {activeTab === 'seasons' && (
        <div className="pixel-card p-2.5 flex flex-col gap-2">
          <div className="font-display font-bold text-[11.5px] uppercase">12-Month Travel Calendar</div>
          <div className="grid grid-cols-3 gap-1.5">
            {MONTHS.map((m, i) => {
              const num = i + 1;
              const entry = selectedDestination.seasons[String(num)];
              const isSelected = num === selectedMonth;
              const bg =
                entry?.weather_status === 'peak'
                  ? 'bg-[#D6F0DF] text-[#1B5130]'
                  : entry?.weather_status === 'shoulder'
                    ? 'bg-[#FCE9CC] text-[#7D440D]'
                    : 'bg-[#E1E7EC] text-[#4C6275]';
              return (
                <div
                  key={m}
                  className={`border-[1.5px] border-[#1C3144] px-2 py-1 text-center ${bg} ${
                    isSelected ? 'ring-2 ring-[#F28C28] font-bold' : ''
                  }`}
                  title={entry?.note}
                >
                  <div className="font-display text-[11px] font-bold">{m}</div>
                  <div className="text-[9.5px] uppercase leading-tight">
                    {entry?.weather_status === 'peak'
                      ? 'PEAK'
                      : entry?.weather_status === 'shoulder'
                        ? 'MIXED'
                        : 'OFF'}
                  </div>
                </div>
              );
            })}
          </div>
          {currentSeason && (
            <p className="text-[11px] text-[#4C6275] border-t border-[#E3D7B4] pt-1.5">
              <strong>{MONTHS[selectedMonth - 1]}:</strong> {currentSeason.note}
            </p>
          )}
        </div>
      )}
    </div>
  ) : (
    /* OVERWORLD EMPTY STATE — Field Guide & Quick-Jump Regions */
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2.5">
        <div className="w-10 h-10 shrink-0 bg-[#E8B949] border-2 border-[#1C3144] flex items-center justify-center">
          <Compass className="w-5 h-5 text-[#1C3144]" strokeWidth={2.5} />
        </div>
        <div>
          <h2 className="font-display font-bold text-[18px] leading-tight uppercase">
            Pick Your Route
          </h2>
          <p className="text-[11.5px] text-[#4C6275] mt-0.5 leading-snug">
            Solo &amp; friends group trips across India for your 20s &amp; early 30s — zero family tours, zero pilgrimage runs.
          </p>
        </div>
      </div>

      {/* Live Advisory Ticker */}
      {advisories.length > 0 && (
        <div className="border-2 border-[#1C3144] bg-[#FCE9CC] px-2.5 py-2">
          <div className="font-display font-bold text-[11px] uppercase text-[#7D440D] flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" /> {advisories.length} ACTIVE ADVISORIES ({MONTHS[selectedMonth - 1]})
          </div>
          <ul className="mt-1 space-y-1 text-[11px] text-[#5B3108]">
            {advisories.slice(0, 2).map((a) => (
              <li key={a.advisory_id} className="leading-snug">
                • <strong>{a.title}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Region Quick-Jump List */}
      <div className="flex flex-col gap-1.5">
        <div className="font-display font-bold text-[11px] uppercase text-[#4C6275] tracking-wider">
          JUMP TO REGION
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {regions.map((reg) => {
            const regDests = destinations.filter((d) => d.region_id === reg.region_id);
            const firstDest = regDests[0];
            if (!firstDest) return null;
            const peakCount = regDests.filter(
              (d) => d.seasons[String(selectedMonth)]?.weather_status === 'peak'
            ).length;
            return (
              <button
                key={reg.region_id}
                type="button"
                onClick={() => onSelectDestination(firstDest.destination_id)}
                className="pixel-card pixel-card-interactive p-2 text-left cursor-pointer"
              >
                <div className="font-display font-bold text-[12px] uppercase leading-tight text-[#1C3144]">
                  {reg.name}
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px]">
                  <span className="text-[#4C6275]">
                    {regDests.length} {regDests.length === 1 ? 'spot' : 'spots'}
                  </span>
                  <span
                    className={`font-extrabold tabular-nums ${
                      peakCount > 0 ? 'text-[#1B5130]' : 'text-[#6A7884]'
                    }`}
                  >
                    {peakCount > 0 ? `${peakCount} PEAK` : 'OFF'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Operator Roster Strip */}
      <div className="pixel-card p-2.5">
        <div className="font-bold text-[10.5px] uppercase text-[#4C6275] mb-1.5">
          ACTIVE OPERATORS ({operators.length})
        </div>
        <div className="flex flex-wrap gap-1">
          {operators.map((op) => (
            <span
              key={op.operator_id}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#F6EED5] border border-[#1C3144] text-[10.5px] font-semibold"
              title={op.trust_notes}
            >
              <span
                className="w-2 h-2 border border-[#1C3144]"
                style={{ backgroundColor: op.brand_accent }}
              />
              {op.name.replace(' (Zostel)', '')}
            </span>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Right Rail (Slot E) */}
      <aside className="hidden lg:flex lg:flex-col w-[364px] shrink-0 h-full min-h-0 pr-2.5 pb-2.5 pt-1 z-30">
        <PixelPanel
          wrapperClassName="h-full flex-1 flex flex-col min-h-0"
          className="h-full flex-1 min-h-0 flex flex-col overflow-hidden"
        >
          <div className="flex-1 min-h-0 overflow-y-auto pixel-scroll p-3">{panelBody}</div>
        </PixelPanel>
      </aside>

      {/* Mobile Bottom Sheet (compact handle when collapsed, never covers top header!) */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 px-2 pb-2 pointer-events-none">
        <div className="pointer-events-auto pixel-panel flex flex-col overflow-hidden">
          <button
            type="button"
            onClick={() => setMobileExpanded((v) => !v)}
            className="w-full h-10 px-3 flex items-center justify-between gap-2 border-b border-[#E3D7B4] bg-[#EFE5C6] cursor-pointer shrink-0"
            aria-label={mobileExpanded ? 'Collapse trip card' : 'Expand trip card'}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-1 bg-[#1C3144]/40 rounded-full shrink-0" />
              <span className="text-[11px] font-extrabold tracking-[0.03em] uppercase text-[#1C3144] truncate">
                {mobileExpanded
                  ? `CLOSE · ${selectedDestination ? selectedDestination.name : 'REGIONS'}`
                  : selectedDestination
                    ? `${selectedDestination.name} · ${singleTrips.length + circuitTrips.length} TRIPS`
                    : 'BROWSE REGIONS'}
              </span>
            </div>
            {mobileExpanded ? (
              <ChevronDown className="w-4 h-4 shrink-0 text-[#1C3144]" />
            ) : (
              <ChevronUp className="w-4 h-4 shrink-0 text-[#1C3144]" />
            )}
          </button>

          {mobileExpanded && (
            <div
              className="overflow-y-auto pixel-scroll p-3 bg-[#F6EED5]"
              style={{ maxHeight: 'calc(100dvh - 188px)' }}
            >
              {panelBody}
            </div>
          )}
        </div>
      </div>
    </>
  );
};
