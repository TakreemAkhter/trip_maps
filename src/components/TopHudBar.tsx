import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  GitCompareArrows,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { DepartureHub } from '../types/atlas';
import { MONTHS } from '../lib/format';

const VIBE_OPTIONS = [
  { id: 'solo', label: 'SOLO' },
  { id: 'adventure', label: 'ADVENTURE' },
  { id: 'friends', label: 'FRIENDS' },
  { id: 'coast', label: 'COAST' },
  { id: 'peaks', label: 'PEAKS' },
  { id: 'road_trip', label: 'ROAD TRIP' },
  { id: 'island', label: 'ISLANDS' },
  { id: 'offbeat', label: 'OFFBEAT' },
] as const;

interface TopHudBarProps {
  hubs: DepartureHub[];
  selectedMonth: number;
  selectedHubId: string;
  selectedVibes: string[];
  bestTimeOnly: boolean;
  compareCount: number;
  soundEnabled: boolean;
  onChangeMonth: (month: number) => void;
  onChangeHub: (hubId: string) => void;
  onToggleVibe: (vibe: string) => void;
  onToggleBestTimeOnly: () => void;
  onOpenCompare: () => void;
  onToggleSound: () => void;
  onResetHome: () => void;
}

export const TopHudBar: React.FC<TopHudBarProps> = ({
  hubs,
  selectedMonth,
  selectedHubId,
  selectedVibes,
  bestTimeOnly,
  compareCount,
  soundEnabled,
  onChangeMonth,
  onChangeHub,
  onToggleVibe,
  onToggleBestTimeOnly,
  onOpenCompare,
  onToggleSound,
  onResetHome,
}) => {
  const prevMonth = () => onChangeMonth(selectedMonth === 1 ? 12 : selectedMonth - 1);
  const nextMonth = () => onChangeMonth(selectedMonth === 12 ? 1 : selectedMonth + 1);

  return (
    <header className="relative z-40 w-full px-2 pt-2 pb-1 lg:px-2.5 lg:pt-2.5 lg:pb-1.5 pointer-events-none">
      {/* MOBILE COMPACT 2-ROW + SLIM CHIPS LAYOUT (< lg) */}
      <div className="lg:hidden flex flex-col gap-1.5 pointer-events-auto">
        <div className="pixel-panel px-2 py-1.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onResetHome}
            className="flex items-center gap-1.5 cursor-pointer shrink-0"
            title="Reset Wayfarer's Atlas map"
          >
            <img src="/assets/compass-icon.svg" alt="" className="pixelated w-7 h-7 shrink-0" />
            <div className="text-left leading-none">
              <div className="font-display font-bold text-[15px] text-[#1C3144] whitespace-nowrap">
                WAYFARER&apos;S
              </div>
              <div className="text-[9.5px] font-bold text-[#4C6275] tracking-[0.12em] uppercase">
                ATLAS · INDIA
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onOpenCompare}
              className={`pixel-btn px-2 py-1 text-[11px] uppercase ${
                compareCount > 0 ? 'pixel-btn-blue' : 'pixel-btn-cream'
              }`}
              aria-label={`Compare ${compareCount} trips`}
            >
              <GitCompareArrows className="w-3.5 h-3.5" />
              <span className="tabular-nums">{compareCount}</span>
            </button>
            <button
              type="button"
              onClick={onToggleSound}
              className="pixel-btn pixel-btn-cream w-7 h-7"
              aria-label={soundEnabled ? 'Mute sound effects' : 'Enable subtle RPG sound effects'}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-[#4C6275]" />}
            </button>
          </div>
        </div>

        <div className="pixel-panel px-2 py-1.5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <div className="inline-flex items-center border-[1.75px] border-[#1C3144] rounded-[2px] bg-[#FBF6E6] shrink-0">
              <button
                type="button"
                onClick={prevMonth}
                className="px-1.5 py-1 hover:bg-[#FCE9B0] cursor-pointer border-r-[1.75px] border-[#1C3144]"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-bold text-[11.5px] tracking-wide px-2 min-w-[44px] text-center tabular-nums">
                {MONTHS[selectedMonth - 1]}
              </span>
              <button
                type="button"
                onClick={nextMonth}
                className="px-1.5 py-1 hover:bg-[#FCE9B0] cursor-pointer border-l-[1.75px] border-[#1C3144]"
                aria-label="Next month"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <label className="inline-flex items-center border-[1.75px] border-[#1C3144] rounded-[2px] bg-[#FBF6E6] px-1.5 py-0.5 flex-1 min-w-0 justify-center">
              <select
                value={selectedHubId}
                onChange={(e) => onChangeHub(e.target.value)}
                className="font-bold text-[11.5px] bg-transparent text-[#1C3144] focus:outline-none cursor-pointer truncate w-full text-center"
                aria-label="Starting city hub"
              >
                {hubs.map((hub) => (
                  <option key={hub.hub_id} value={hub.hub_id}>
                    FROM {hub.code}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={onToggleBestTimeOnly}
              className={`pixel-chip px-2 py-1 text-[10.5px] font-bold uppercase cursor-pointer inline-flex items-center gap-1 shrink-0 ${
                bestTimeOnly ? 'pixel-chip-active' : ''
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span>BEST</span>
            </button>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {VIBE_OPTIONS.map((v) => {
              const active = selectedVibes.includes(v.id);
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onToggleVibe(v.id)}
                  className={`pixel-chip px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap shrink-0 ${
                    active ? 'pixel-chip-active' : ''
                  }`}
                >
                  {v.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* DESKTOP 3-SLOT MODULAR BAR (>= lg) */}
      <div className="hidden lg:flex items-stretch gap-2">
        {/* SLOT A — Brand Crest */}
        <button
          type="button"
          onClick={onResetHome}
          className="pointer-events-auto pixel-panel shrink-0 px-3 py-1.5 flex items-center gap-2.5 cursor-pointer hover:brightness-[1.03] transition"
          title="Reset Wayfarer's Atlas map"
        >
          <img
            src="/assets/compass-icon.svg"
            alt="Compass emblem"
            className="pixelated w-8 h-8 shrink-0"
          />
          <div className="text-left leading-none">
            <div className="font-display font-bold text-[18px] text-[#1C3144] tracking-wide whitespace-nowrap">
              WAYFARER&apos;S
            </div>
            <div className="text-[10px] font-bold text-[#4C6275] tracking-[0.14em] uppercase whitespace-nowrap mt-0.5">
              ATLAS · INDIA
            </div>
          </div>
        </button>

        {/* SLOT B — Primary Control Bar */}
        <div className="pointer-events-auto pixel-panel flex-1 min-w-0 px-3 py-1.5 flex flex-col justify-center gap-1.5">
          <div className="flex items-center justify-center gap-2">
            {/* Month switcher */}
            <div className="inline-flex items-center border-2 border-[#1C3144] rounded-[2px] bg-[#FBF6E6] shadow-[inset_1px_1px_0_#fff]">
              <button
                type="button"
                onClick={prevMonth}
                className="px-1.5 py-1 hover:bg-[#FCE9B0] cursor-pointer border-r-2 border-[#1C3144]"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-bold text-[12px] tracking-[0.06em] px-2.5 min-w-[52px] text-center tabular-nums">
                {MONTHS[selectedMonth - 1]}
              </span>
              <button
                type="button"
                onClick={nextMonth}
                className="px-1.5 py-1 hover:bg-[#FCE9B0] cursor-pointer border-l-2 border-[#1C3144]"
                aria-label="Next month"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Starting From Hub dropdown */}
            <label className="inline-flex items-center gap-1.5 border-2 border-[#1C3144] rounded-[2px] bg-[#FBF6E6] px-2.5 py-0.5 shadow-[inset_1px_1px_0_#fff]">
              <span className="text-[10.5px] font-bold text-[#4C6275] uppercase tracking-[0.06em]">
                FROM:
              </span>
              <select
                value={selectedHubId}
                onChange={(e) => onChangeHub(e.target.value)}
                className="font-bold text-[12px] tracking-[0.02em] bg-transparent text-[#1C3144] focus:outline-none cursor-pointer pr-1"
                aria-label="Starting city hub"
              >
                {hubs.map((hub) => (
                  <option key={hub.hub_id} value={hub.hub_id}>
                    {hub.name.toUpperCase()} ({hub.code})
                  </option>
                ))}
              </select>
            </label>

            {/* Best time filter toggle */}
            <button
              type="button"
              onClick={onToggleBestTimeOnly}
              className={`pixel-chip px-2.5 py-1 text-[11px] font-bold uppercase cursor-pointer inline-flex items-center gap-1 ${
                bestTimeOnly ? 'pixel-chip-active' : ''
              }`}
              title="Show only destinations ideal or open in selected month"
            >
              <Sparkles className="w-3 h-3" />
              <span>BEST TIME</span>
            </button>
          </div>

          {/* Crisp single-line Vibe Chips Row */}
          <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar">
            <SlidersHorizontal className="w-3 h-3 text-[#4C6275] shrink-0 mr-0.5" />
            {VIBE_OPTIONS.map((v) => {
              const active = selectedVibes.includes(v.id);
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onToggleVibe(v.id)}
                  className={`pixel-chip px-2 py-0.5 text-[10.5px] font-bold uppercase cursor-pointer whitespace-nowrap shrink-0 ${
                    active ? 'pixel-chip-active' : ''
                  }`}
                >
                  {v.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* SLOT C — Utility Slot (Reserved for Future Friends/Shortlist Social) */}
        <div className="pointer-events-auto pixel-panel shrink-0 px-2.5 py-1.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenCompare}
            className={`pixel-btn px-2.5 py-1.5 text-[11.5px] uppercase ${
              compareCount > 0 ? 'pixel-btn-blue' : 'pixel-btn-cream'
            }`}
            title="Compare shortlisted trips side-by-side"
          >
            <GitCompareArrows className="w-3.5 h-3.5" />
            <span>COMPARE</span>
            <span className="px-1.5 py-0.5 bg-[#1C3144] text-[#F6EED5] text-[10px] rounded-[2px] leading-none tabular-nums">
              {compareCount}
            </span>
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            className="pixel-btn pixel-btn-cream w-8 h-8"
            aria-label={soundEnabled ? 'Mute sound effects' : 'Enable subtle RPG sound effects'}
            title={soundEnabled ? 'Sound ON (click to mute)' : 'Sound muted (opt-in)'}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-[#4C6275]" />}
          </button>
        </div>
      </div>
    </header>
  );
};
