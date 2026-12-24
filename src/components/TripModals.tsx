import React from 'react';
import {
  Check,
  ExternalLink,
  GitCompareArrows,
  Minus,
  Trash2,
  Users,
  X,
  Calendar,
  Star,
} from 'lucide-react';
import type { DepartureHub, Destination, Operator, Trip } from '../types/atlas';
import { formatCompactINR, formatINR, formatMonthRange, relativeAge } from '../lib/format';
import { PixelBadge, PixelPanel } from './PixelUI';
import { TripStyleIcon } from './PixelSprites';

/* ============================================================
   SINGLE TRIP ITINERARY MODAL
   ============================================================ */
interface ItineraryModalProps {
  trip: Trip | null;
  operator: Operator | undefined;
  destinations: Destination[];
  selectedHub: DepartureHub;
  isCompared: boolean;
  onToggleCompare: (tripId: string) => void;
  onClose: () => void;
}

export const ItineraryModal: React.FC<ItineraryModalProps> = ({
  trip,
  operator,
  destinations,
  selectedHub,
  isCompared,
  onToggleCompare,
  onClose,
}) => {
  if (!trip) return null;

  const destMap = new Map(destinations.map((d) => [d.destination_id, d]));
  const firstStop = [...trip.stops].sort((a, b) => a.stop_order - b.stop_order)[0];
  const reach = firstStop ? destMap.get(firstStop.destination_id)?.reachability[selectedHub.hub_id] : undefined;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1C3144]/65 flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${trip.title} itinerary`}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <PixelPanel
          wrapperClassName="max-h-[90vh] flex flex-col min-h-0"
          className="max-h-[90vh] flex flex-col overflow-hidden min-h-0"
        >
          {/* Header */}
          <div className="p-4 border-b-2 border-[#1C3144] bg-[#EFE5C6] flex items-start justify-between gap-3 shrink-0">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-12 h-12 shrink-0 bg-[#FBF6E6] border-2 border-[#1C3144] flex items-center justify-center">
                <TripStyleIcon style={trip.style_sprite} size={38} />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  {operator && (
                    <span
                      className="font-display text-[10.5px] font-bold px-1.5 py-0.5 text-white border border-[#1C3144]"
                      style={{ backgroundColor: operator.brand_accent }}
                    >
                      {operator.name}
                    </span>
                  )}
                  <PixelBadge tone="gold">{trip.days}D / {trip.nights}N</PixelBadge>
                  {trip.edition_label && <PixelBadge tone="blue">{trip.edition_label}</PixelBadge>}
                </div>
                <h3 className="font-display font-bold text-[20px] leading-tight uppercase text-[#1C3144] mt-1">
                  {trip.title}
                </h3>
                <p className="text-[11.5px] text-[#4C6275] mt-0.5">
                  {trip.start_type === 'major_hub'
                    ? `Starts from hub: ${trip.start_location_name}`
                    : `Gateway start: ${trip.start_location_name}`}{' '}
                  · Active {formatMonthRange(trip.active_months)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="pixel-btn pixel-btn-cream w-8 h-8 shrink-0"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="overflow-y-auto pixel-scroll p-4 flex flex-col gap-3.5 text-[12.5px]">
            {/* True Cost Box */}
            <div className="grid sm:grid-cols-2 gap-2">
              <div className="pixel-card p-3">
                <div className="font-display text-[10.5px] font-bold uppercase text-[#4C6275]">
                  EST. TRUE TOUR TOTAL
                </div>
                <div className="font-extrabold text-[22px] text-[#1C3144] tabular-nums leading-tight mt-0.5 tracking-tight">
                  {formatINR(trip.est_total_price)}
                </div>
                <div className="text-[11px] text-[#4C6275] mt-0.5">
                  Base {formatINR(trip.headline_price)} ({trip.sharing_tier}) ·{' '}
                  {trip.gst_included === true
                    ? 'GST included'
                    : trip.gst_included === false
                      ? '5% GST extra'
                      : 'GST unverified'}
                </div>
              </div>
              <div className="pixel-card p-3">
                <div className="font-display text-[10.5px] font-bold uppercase text-[#4C6275]">
                  TRANSIT &amp; GROUP REALITY
                </div>
                <div className="text-[12px] font-semibold text-[#1C3144] mt-1">{trip.transit_summary}</div>
                <div className="text-[11px] text-[#4C6275] mt-1 flex items-center gap-2">
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    {trip.group_size_min ? `${trip.group_size_min}–${trip.group_size_max}` : 'Size TBD'} pax
                  </span>
                  <span>•</span>
                  <span>{trip.meals_summary}</span>
                </div>
                {trip.start_location_id !== selectedHub.hub_id && reach && (
                  <div className="mt-1.5 text-[10.5px] text-[#7D440D] bg-[#FCE9CC] border border-[#1C3144] px-1.5 py-0.5">
                    Reach from {selectedHub.code} extra: ~{formatCompactINR(reach.cost_min)}–{formatCompactINR(reach.cost_max)} RT
                  </div>
                )}
              </div>
            </div>

            {trip.pickup_note && (
              <div className="bg-[#E9DEC1] border-[1.5px] border-[#1C3144] px-3 py-1.5 text-[11.5px]">
                <strong>Pickup / Meet-up:</strong> {trip.pickup_note}
              </div>
            )}

            {/* Day-by-Day Itinerary */}
            <div>
              <h4 className="font-display font-bold text-[13px] uppercase text-[#1C3144] mb-2">
                Day-by-Day Itinerary
              </h4>
              <div className="flex flex-col gap-1.5">
                {trip.itinerary.map((d) => (
                  <div key={d.day} className="pixel-card p-2.5 flex items-start gap-2.5">
                    <span className="font-display font-bold text-[11px] bg-[#1C3144] text-[#F6EED5] px-2 py-0.5 shrink-0">
                      D{d.day}
                    </span>
                    <div>
                      <div className="font-semibold text-[#1C3144]">{d.title}</div>
                      <p className="text-[11.5px] text-[#4C6275] leading-snug mt-0.5">{d.summary}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Inclusions vs Exclusions */}
            <div className="grid sm:grid-cols-2 gap-2.5">
              <div className="pixel-card p-3">
                <div className="font-display font-bold text-[11.5px] uppercase text-[#1B5130] mb-1.5">
                  Included
                </div>
                <ul className="space-y-1 text-[11.5px]">
                  {trip.inclusions.map((item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <Check className="w-3.5 h-3.5 text-[#3D9A5C] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="pixel-card p-3">
                <div className="font-display font-bold text-[11.5px] uppercase text-[#84231C] mb-1.5">
                  Excluded / Fine Print
                </div>
                <ul className="space-y-1 text-[11.5px]">
                  {trip.exclusions.map((item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <Minus className="w-3.5 h-3.5 text-[#C9463C] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Batches & Review Signal */}
            <div className="grid sm:grid-cols-2 gap-2.5">
              <div className="pixel-card p-3">
                <div className="font-display font-bold text-[11.5px] uppercase mb-1.5 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" /> Next Batches
                </div>
                {trip.next_batches.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    {trip.next_batches.map((b) => (
                      <div key={b.date} className="flex items-center justify-between text-[11.5px]">
                        <span className="font-semibold tabular-nums">{b.date}</span>
                        <span className="flex items-center gap-1.5">
                          {b.price_override && (
                            <span className="text-[10.5px] font-bold text-[#7D440D] tabular-nums">
                              {formatINR(b.price_override)}
                            </span>
                          )}
                          <PixelBadge tone={b.status === 'filling_fast' ? 'warn' : 'good'}>
                            {b.status === 'filling_fast' ? 'FAST' : b.status.toUpperCase()}
                          </PixelBadge>
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11.5px] text-[#4C6275]">Check operator site for dates.</p>
                )}
              </div>

              <div className="pixel-card p-3">
                <div className="font-display font-bold text-[11.5px] uppercase mb-1.5 flex items-center gap-1">
                  <Star className="w-3.5 h-3.5" /> Review Signal
                </div>
                {trip.review_signal ? (
                  <div className="text-[11.5px]">
                    <div className="font-bold text-[#1C3144]">
                      {trip.review_signal.rating ?? '—'} / 5{' '}
                      <span className="font-normal text-[#4C6275]">
                        ({trip.review_signal.sample_size ?? 0} sample reviews)
                      </span>
                    </div>
                    <p className="text-[#4C6275] mt-1">{trip.review_signal.summary}</p>
                  </div>
                ) : (
                  <p className="text-[11.5px] text-[#4C6275]">Not yet rated — no fabricated stars.</p>
                )}
              </div>
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="p-3 border-t-2 border-[#1C3144] bg-[#EFE5C6] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <span className="text-[10.5px] text-[#4C6275]">
              Updated {relativeAge(trip.scraped_at)}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleCompare(trip.trip_id)}
                className={`pixel-btn px-3 py-1.5 text-[12px] uppercase ${
                  isCompared ? 'pixel-btn-blue' : 'pixel-btn-cream'
                }`}
              >
                <GitCompareArrows className="w-3.5 h-3.5" />
                {isCompared ? 'IN COMPARE' : 'ADD TO COMPARE'}
              </button>
              <a
                href={trip.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="pixel-btn pixel-btn-gold px-3.5 py-1.5 text-[12px] uppercase"
              >
                OPEN OPERATOR SITE
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </PixelPanel>
      </div>
    </div>
  );
};

/* ============================================================
   SIDE-BY-SIDE COMPARE MODAL (2–3 TRIPS)
   ============================================================ */
interface CompareModalProps {
  open: boolean;
  trips: Trip[];
  operators: Operator[];
  destinations: Destination[];
  selectedHub: DepartureHub;
  onRemoveTrip: (tripId: string) => void;
  onClearAll: () => void;
  onClose: () => void;
}

export const CompareModal: React.FC<CompareModalProps> = ({
  open,
  trips,
  operators,
  destinations,
  selectedHub,
  onRemoveTrip,
  onClearAll,
  onClose,
}) => {
  if (!open) return null;

  const opMap = new Map(operators.map((o) => [o.operator_id, o]));
  const destMap = new Map(destinations.map((d) => [d.destination_id, d]));

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1C3144]/70 flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Compare selected trips"
    >
      <div className="w-full max-w-5xl max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
        <PixelPanel
          wrapperClassName="max-h-[90vh] flex flex-col min-h-0"
          className="max-h-[90vh] flex flex-col overflow-hidden min-h-0"
        >
          <div className="p-4 border-b-2 border-[#1C3144] bg-[#EFE5C6] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <GitCompareArrows className="w-5 h-5 text-[#1C3144]" />
              <h3 className="font-display font-bold text-[18px] uppercase">
                Side-by-Side Trip Compare ({trips.length}/3)
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {trips.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAll}
                  className="pixel-btn pixel-btn-cream px-2.5 py-1 text-[11px] uppercase"
                >
                  CLEAR
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="pixel-btn pixel-btn-cream w-8 h-8"
                aria-label="Close compare modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-auto pixel-scroll p-4">
            {trips.length === 0 ? (
              <div className="pixel-card p-8 text-center">
                <p className="font-display font-bold text-[15px] uppercase text-[#1C3144]">
                  No trips shortlisted yet
                </p>
                <p className="text-xs text-[#4C6275] mt-1.5 max-w-md mx-auto">
                  Click a destination pin on the map and tap <strong>+ COMPARE</strong> on up to 3 trips to inspect true total costs, exclusions, group size, and itineraries side-by-side.
                </p>
              </div>
            ) : (
              <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.max(trips.length, 1)}, minmax(240px, 1fr))` }}>
                {trips.map((trip) => {
                  const op = opMap.get(trip.operator_id);
                  const firstStop = [...trip.stops].sort((a, b) => a.stop_order - b.stop_order)[0];
                  const reach = firstStop ? destMap.get(firstStop.destination_id)?.reachability[selectedHub.hub_id] : undefined;
                  const needsTravelToStart = trip.start_location_id !== selectedHub.hub_id;
                  const estimatedDoorToDoor =
                    needsTravelToStart && reach
                      ? `${formatCompactINR(trip.est_total_price + reach.cost_min)}–${formatCompactINR(trip.est_total_price + reach.cost_max)}`
                      : formatINR(trip.est_total_price);

                  return (
                    <div key={trip.trip_id} className="pixel-card p-3 flex flex-col gap-2.5 text-[11.5px]">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          {op && (
                            <span
                              className="font-display text-[10px] font-bold px-1.5 py-0.5 text-white border border-[#1C3144]"
                              style={{ backgroundColor: op.brand_accent }}
                            >
                              {op.name}
                            </span>
                          )}
                          <h4 className="font-display font-bold text-[15px] uppercase mt-1 leading-tight">
                            {trip.title}
                          </h4>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveTrip(trip.trip_id)}
                          className="pixel-btn pixel-btn-cream w-7 h-7 shrink-0"
                          title="Remove from compare"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <dl className="space-y-1.5 border-t border-[#E3D7B4] pt-2">
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#4C6275]">Tour Total (est.)</dt>
                          <dd className="font-extrabold tabular-nums">{formatINR(trip.est_total_price)}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#4C6275]">Incl. reach from {selectedHub.code}</dt>
                          <dd className="font-extrabold tabular-nums text-[#7D440D]">{estimatedDoorToDoor}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#4C6275]">Duration</dt>
                          <dd className="font-semibold">{trip.days}D / {trip.nights}N</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#4C6275]">Start Type</dt>
                          <dd className="font-semibold">
                            {trip.start_type === 'major_hub' ? `Hub: ${trip.start_location_name}` : `Gateway: ${trip.start_location_name}`}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#4C6275]">GST &amp; Tier</dt>
                          <dd className="font-semibold text-right">
                            {trip.gst_included === true ? 'GST incl.' : '+5% GST'} · {trip.sharing_tier}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#4C6275]">Group Size</dt>
                          <dd className="font-semibold">
                            {trip.group_size_min ? `${trip.group_size_min}–${trip.group_size_max}` : 'TBD'} pax
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#4C6275]">Meals</dt>
                          <dd className="font-semibold">{trip.meals_summary}</dd>
                        </div>
                      </dl>

                      <div className="border-t border-[#E3D7B4] pt-2">
                        <div className="font-display font-bold text-[10.5px] uppercase text-[#84231C] mb-1">
                          Key Exclusions
                        </div>
                        <ul className="space-y-0.5 text-[11px] text-[#4C6275]">
                          {trip.exclusions.slice(0, 3).map((ex) => (
                            <li key={ex}>• {ex}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="border-t border-[#E3D7B4] pt-2">
                        <div className="font-display font-bold text-[10.5px] uppercase text-[#1C3144] mb-1">
                          Itinerary Pace ({trip.itinerary.length}d)
                        </div>
                        <ul className="space-y-0.5 text-[11px]">
                          {trip.itinerary.slice(0, 4).map((d) => (
                            <li key={d.day} className="truncate">
                              <strong>D{d.day}:</strong> {d.title}
                            </li>
                          ))}
                          {trip.itinerary.length > 4 && (
                            <li className="text-[#4C6275] italic">+{trip.itinerary.length - 4} more days…</li>
                          )}
                        </ul>
                      </div>

                      <a
                        href={trip.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="pixel-btn pixel-btn-gold mt-auto py-1.5 text-[11.5px] uppercase"
                      >
                        OPEN SITE <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </PixelPanel>
      </div>
    </div>
  );
};
