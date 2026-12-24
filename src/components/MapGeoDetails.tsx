import React from 'react';

interface MapGeoDetailsProps {
  zoom: number;
}

interface Landmark {
  id: string;
  name: string;
  x: number;
  y: number;
  kind: 'waterfall' | 'pass';
}

const LANDMARKS: Landmark[] = [
  { id: 'dudhsagar', name: 'Dudhsagar Falls', x: 298, y: 698, kind: 'waterfall' },
  { id: 'jog', name: 'Jog Falls', x: 312, y: 762, kind: 'waterfall' },
  { id: 'athirappilly', name: 'Athirappilly Falls', x: 344, y: 862, kind: 'waterfall' },
  { id: 'soochipara', name: 'Soochipara Falls', x: 326, y: 830, kind: 'waterfall' },
  { id: 'nohkalikai', name: 'Nohkalikai Falls', x: 736, y: 422, kind: 'waterfall' },
  { id: 'krang-suri', name: 'Krang Suri', x: 774, y: 426, kind: 'waterfall' },
  { id: 'khardung-la', name: 'Khardung La', x: 392, y: 132, kind: 'pass' },
  { id: 'kunzum-pass', name: 'Kunzum Pass', x: 400, y: 214, kind: 'pass' },
  { id: 'kolukkumalai', name: 'Kolukkumalai', x: 382, y: 852, kind: 'pass' },
];

/**
 * Infinite-resolution vector landmark overlay (iconic waterfalls & mountain passes)
 * that fades in as the user zooms into a region. Base map artwork already renders
 * India's winding rivers cleanly, so we never draw duplicate SVG river lines on top.
 */
export const MapGeoDetails: React.FC<MapGeoDetailsProps> = ({ zoom }) => {
  if (zoom < 1.55) return null;

  const opacity = Math.min(1, (zoom - 1.55) / 0.35);
  const inv = 1 / Math.pow(zoom, 0.78);

  return (
    <svg
      viewBox="0 0 1000 1000"
      className="absolute inset-0 w-[1000px] h-[1000px] pointer-events-none overflow-visible"
      style={{ opacity, transition: 'opacity 220ms ease-out' }}
      aria-hidden="true"
    >
      {LANDMARKS.map((lm) => (
        <g key={lm.id} transform={`translate(${lm.x}, ${lm.y}) scale(${inv})`}>
          {lm.kind === 'waterfall' ? (
            <g className="anim-waterfall">
              <circle r="4.8" fill="#E8FAFC" stroke="#1C3144" strokeWidth="1.2" />
              <path
                d="M-1.8 -2.2v3.8M0 -2.6v4.6M1.8 -2.2v3.8"
                stroke="#2B9BC2"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </g>
          ) : (
            <g>
              <polygon
                points="0,-5.5 5.2,3.5 -5.2,3.5"
                fill="#EAF3F6"
                stroke="#1C3144"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
              <polygon points="0,-5.5 1.8,-2.2 -1.8,-2.2" fill="#FFFFFF" />
            </g>
          )}
          <text
            y={11.5}
            textAnchor="middle"
            fontSize="7.4"
            fontWeight={700}
            fill="#1C3144"
            stroke="rgba(251,246,230,0.92)"
            strokeWidth="2.2"
            paintOrder="stroke"
            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
          >
            {lm.name}
          </text>
        </g>
      ))}
    </svg>
  );
};
