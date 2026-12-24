import type { CrowdLevel, WeatherStatus } from '../types/atlas';

export const MONTHS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatCompactINR(amount: number): string {
  if (amount >= 1000) {
    const k = amount / 1000;
    return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `₹${amount}`;
}

export function formatMonthRange(months: number[]): string {
  if (months.length === 0) return 'TBD';
  if (months.length === 12) return 'YEAR-ROUND';
  const sorted = [...new Set(months)].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i <= sorted.length; i++) {
    const curr = sorted[i];
    if (curr === prev + 1) {
      prev = curr;
      continue;
    }
    ranges.push(start === prev ? MONTHS[start - 1] : `${MONTHS[start - 1]}–${MONTHS[prev - 1]}`);
    start = curr;
    prev = curr;
  }
  return ranges.join(', ');
}

export function weatherLabel(status: WeatherStatus): string {
  switch (status) {
    case 'peak':
      return 'PEAK';
    case 'shoulder':
      return 'OK / MIXED';
    case 'off':
      return 'OFF-SEASON';
  }
}

export function crowdLabel(crowd: CrowdLevel): string {
  switch (crowd) {
    case 'quiet':
      return 'QUIET';
    case 'moderate':
      return 'MODERATE';
    case 'packed':
      return 'CROWDED';
  }
}

export function shortPlaceName(name: string): string {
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

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (monthIdx < 0 || monthIdx > 11 || Number.isNaN(day)) return isoDate;
  return `${day} ${MONTHS[monthIdx][0]}${MONTHS[monthIdx].slice(1).toLowerCase()}`;
}

export function relativeAge(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const hrs = Math.floor(diffMs / (1000 * 60 * 60));
  if (hrs < 1) return 'just now';
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}
