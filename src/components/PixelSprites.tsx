import React from 'react';
import type { StyleSprite, WeatherStatus } from '../types/atlas';

export const HubCastleSprite: React.FC<{ flagColor: string; size?: number; selected?: boolean }> = ({
  flagColor,
  size = 40,
  selected = false,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    shapeRendering="crispEdges"
    className="overflow-visible select-none"
    aria-hidden="true"
  >
    {/* Ground shadow */}
    <ellipse cx="12" cy="21" rx="9" ry="2.2" fill="rgba(28,49,68,0.28)" />
    {/* Center flagpole + animated waving flag */}
    <rect x="11" y="2" width="1.5" height="6" fill="#1C3144" />
    <g className="anim-flag" style={{ transformOrigin: '12.5px 3.5px' }}>
      <rect x="12.5" y="2" width="5" height="3.2" fill={flagColor} stroke="#1C3144" strokeWidth="0.6" />
      <rect x="16.5" y="2.8" width="1.8" height="2" fill={flagColor} />
    </g>
    {/* Side towers */}
    <rect x="3" y="9" width="5" height="11" fill="#E9DEC1" stroke="#1C3144" strokeWidth="1.2" />
    <rect x="16" y="9" width="5" height="11" fill="#E9DEC1" stroke="#1C3144" strokeWidth="1.2" />
    {/* Side roofs */}
    <polygon points="2.2,9 5.5,5.5 8.8,9" fill={selected ? '#F28C28' : '#C94E41'} stroke="#1C3144" strokeWidth="1" />
    <polygon points="15.2,9 18.5,5.5 21.8,9" fill={selected ? '#F28C28' : '#C94E41'} stroke="#1C3144" strokeWidth="1" />
    {/* Main keep */}
    <rect x="7" y="10" width="10" height="10" fill="#FBF6E6" stroke="#1C3144" strokeWidth="1.2" />
    <polygon points="6.5,10 12,5.8 17.5,10" fill={flagColor} stroke="#1C3144" strokeWidth="1.1" />
    {/* Arch gate */}
    <rect x="10" y="14.5" width="4" height="5.5" fill="#1C3144" />
    <rect x="10.8" y="15.2" width="2.4" height="4.5" fill="#6F4E37" />
    {/* Windows */}
    <rect x="4.7" y="11.5" width="1.8" height="2.4" fill="#1C3144" />
    <rect x="17.5" y="11.5" width="1.8" height="2.4" fill="#1C3144" />
    <rect x="8.6" y="11.5" width="1.5" height="1.8" fill="#4A89C7" />
    <rect x="13.9" y="11.5" width="1.5" height="1.8" fill="#4A89C7" />
  </svg>
);

export const DestinationPinSprite: React.FC<{
  weather: WeatherStatus;
  selected?: boolean;
  hasWarning?: boolean;
  isCircuitStop?: boolean;
  size?: number;
}> = ({ weather, selected = false, hasWarning = false, isCircuitStop = false, size = 26 }) => {
  const fill =
    weather === 'peak' ? '#F28C28' : weather === 'shoulder' ? '#E8B949' : '#7F8C96';
  const inner =
    weather === 'peak' ? '#FFF1B8' : weather === 'shoulder' ? '#FFF9E0' : '#DCE4EA';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 22"
      shapeRendering="crispEdges"
      className="overflow-visible select-none"
      aria-hidden="true"
    >
      {/* Shadow */}
      <ellipse cx="10" cy="20" rx="5" ry="1.6" fill="rgba(28,49,68,0.32)" />
      {/* Ring glow if selected or part of active circuit */}
      {(selected || isCircuitStop) && (
        <ellipse
          cx="10"
          cy="19.5"
          rx="7.5"
          ry="2.6"
          fill="none"
          stroke={isCircuitStop ? '#FFF6DC' : '#F28C28'}
          strokeWidth="1.5"
        />
      )}
      {/* Pin body */}
      <path
        d="M6 2h8v2h2v8h-2v2h-2v2h-1v3H9v-3H8v-2H6v-2H4V4h2V2z"
        fill={fill}
        stroke="#1C3144"
        strokeWidth="1.6"
      />
      {/* Highlight dot */}
      <rect x="7" y="5" width="6" height="5" fill={inner} />
      <rect x="8" y="6" width="3" height="2" fill="#FFFFFF" />
      {/* Tiny warning pip */}
      {hasWarning && (
        <g>
          <rect x="13" y="0" width="7" height="7" fill="#C9463C" stroke="#1C3144" strokeWidth="1" />
          <rect x="16" y="1.5" width="1.2" height="2.4" fill="#FFF" />
          <rect x="16" y="4.5" width="1.2" height="1.2" fill="#FFF" />
        </g>
      )}
    </svg>
  );
};

export const SailboatSprite: React.FC<{ size?: number; flip?: boolean }> = ({ size = 34, flip = false }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 28 24"
    style={{ transform: flip ? 'scaleX(-1)' : undefined }}
    className="select-none pointer-events-none drop-shadow-[0_2px_0_rgba(28,49,68,0.18)]"
    aria-hidden="true"
  >
    {/* Soft curved water wake */}
    <path
      d="M2 18.5c3-1.6 6 1.6 9 0s6 1.6 9 0 4.5 1.2 6 0"
      fill="none"
      stroke="#D4F5FA"
      strokeWidth="1.35"
      strokeLinecap="round"
      opacity="0.9"
    />
    {/* Curved wooden hull */}
    <path
      d="M5 14h18l-2.6 4.2c-.3.5-.9.8-1.5.8H9.1c-.6 0-1.2-.3-1.5-.8L5 14z"
      fill="#8C5230"
      stroke="#1C3144"
      strokeWidth="1.25"
      strokeLinejoin="round"
    />
    <path d="M6.8 15.2h14.4" stroke="#C98A55" strokeWidth="1.2" strokeLinecap="round" />
    {/* Mast */}
    <line x1="13.5" y1="3.5" x2="13.5" y2="14" stroke="#1C3144" strokeWidth="1.35" strokeLinecap="round" />
    {/* Gently curved billowing main sail */}
    <path
      d="M14.2 3.8c4.4 2.2 6.8 5.6 6.8 9.2h-6.8V3.8z"
      fill="#FBF6E6"
      stroke="#1C3144"
      strokeWidth="1.1"
      strokeLinejoin="round"
    />
    {/* Curved jib sail */}
    <path
      d="M12.7 6.2C9.6 8.2 7.5 10.6 7.2 13h5.5V6.2z"
      fill="#F28C28"
      stroke="#1C3144"
      strokeWidth="1.05"
      strokeLinejoin="round"
    />
    {/* Pennant flag */}
    <path d="M13.5 2.5c1.8-.3 2.8.8 4.4.4l-.8 1.5c-1.4.4-2.2-.3-3.6-.1z" fill="#D94E41" />
  </svg>
);

export const CompassRoseSprite: React.FC<{ size?: number }> = ({ size = 56 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    shapeRendering="crispEdges"
    className="select-none pointer-events-none drop-shadow-[2px_2px_0_rgba(28,49,68,0.3)]"
    aria-hidden="true"
  >
    <circle cx="16" cy="16" r="10.5" fill="#F6EED5" stroke="#1C3144" strokeWidth="1.6" />
    <circle cx="16" cy="16" r="8" fill="none" stroke="#BFA97A" strokeWidth="1" />
    {/* Diagonal points */}
    <polygon points="16,16 10,10 14,13" fill="#4C6275" />
    <polygon points="16,16 22,10 19,14" fill="#4C6275" />
    <polygon points="16,16 10,22 13,18" fill="#4C6275" />
    <polygon points="16,16 22,22 18,19" fill="#4C6275" />
    {/* Cardinal points */}
    <polygon points="16,3.5 18.8,14 16,16 13.2,14" fill="#D94E41" stroke="#1C3144" strokeWidth="0.8" />
    <polygon points="16,28.5 18.8,18 16,16 13.2,18" fill="#4A89C7" stroke="#1C3144" strokeWidth="0.8" />
    <polygon points="3.5,16 14,13.2 16,16 14,18.8" fill="#E8B949" stroke="#1C3144" strokeWidth="0.8" />
    <polygon points="28.5,16 18,13.2 16,16 18,18.8" fill="#E8B949" stroke="#1C3144" strokeWidth="0.8" />
    <rect x="14.5" y="14.5" width="3" height="3" fill="#1C3144" />
    <text x="16" y="2.7" textAnchor="middle" fontSize="3.4" fontWeight="700" fill="#1C3144" fontFamily="Pixelify Sans, sans-serif">
      N
    </text>
    <text x="16" y="31.5" textAnchor="middle" fontSize="3.2" fontWeight="700" fill="#1C3144" fontFamily="Pixelify Sans, sans-serif">
      S
    </text>
    <text x="1" y="17.2" textAnchor="start" fontSize="3.2" fontWeight="700" fill="#1C3144" fontFamily="Pixelify Sans, sans-serif">
      W
    </text>
    <text x="31" y="17.2" textAnchor="end" fontSize="3.2" fontWeight="700" fill="#1C3144" fontFamily="Pixelify Sans, sans-serif">
      E
    </text>
  </svg>
);

export const SelectionReticle: React.FC = () => (
  <svg
    width="46"
    height="46"
    viewBox="0 0 24 24"
    shapeRendering="crispEdges"
    className="anim-reticle pointer-events-none"
    aria-hidden="true"
  >
    <path d="M2 8V2h6M16 2h6v6M22 16v6h-6M8 22H2v-6" fill="none" stroke="#1C3144" strokeWidth="3.2" />
    <path d="M2 8V2h6M16 2h6v6M22 16v6h-6M8 22H2v-6" fill="none" stroke="#FFF6DC" strokeWidth="1.6" />
  </svg>
);

export const TripStyleIcon: React.FC<{ style: StyleSprite; size?: number }> = ({ style, size = 34 }) => {
  switch (style) {
    case 'suv':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="11" width="20" height="7" fill="#D5C38A" stroke="#1C3144" strokeWidth="1.4" />
          <path d="M5 11l2-5h9l3 5z" fill="#E8D8A8" stroke="#1C3144" strokeWidth="1.4" />
          <rect x="7" y="7" width="4" height="3.2" fill="#69CBD9" stroke="#1C3144" strokeWidth="0.9" />
          <rect x="12" y="7" width="4.5" height="3.2" fill="#69CBD9" stroke="#1C3144" strokeWidth="0.9" />
          <rect x="1" y="13" width="2" height="2" fill="#F28C28" />
          <rect x="6" y="16" width="4" height="4" fill="#1C3144" />
          <rect x="7" y="17" width="2" height="2" fill="#9FB1BE" />
          <rect x="15" y="16" width="4" height="4" fill="#1C3144" />
          <rect x="16" y="17" width="2" height="2" fill="#9FB1BE" />
          <rect x="6" y="4.2" width="9" height="1.8" fill="#5D8F62" stroke="#1C3144" strokeWidth="0.8" />
        </svg>
      );
    case 'beach':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="16" width="20" height="5" fill="#45B6C9" stroke="#1C3144" strokeWidth="1.2" />
          <rect x="2" y="14" width="12" height="3" fill="#F2CE7D" />
          <rect x="11" y="7" width="2" height="9" fill="#8C5230" stroke="#1C3144" strokeWidth="0.9" />
          <path d="M5 9c2-4 12-4 14 0H5z" fill="#F28C28" stroke="#1C3144" strokeWidth="1.1" />
          <rect x="10" y="6" width="4" height="3" fill="#FBF6E6" />
          <circle cx="19" cy="6" r="2.2" fill="#E8B949" stroke="#1C3144" strokeWidth="0.9" />
        </svg>
      );
    case 'island':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="16" width="20" height="5" fill="#45B6C9" stroke="#1C3144" strokeWidth="1.2" />
          <rect x="5" y="14" width="14" height="3" fill="#F2CE7D" stroke="#1C3144" strokeWidth="0.9" />
          <rect x="11" y="8" width="2.2" height="7" fill="#8C5230" stroke="#1C3144" strokeWidth="0.9" />
          <polygon points="12,8 5,5 8,9" fill="#4FA159" stroke="#1C3144" strokeWidth="0.8" />
          <polygon points="12,8 19,5 16,9" fill="#4FA159" stroke="#1C3144" strokeWidth="0.8" />
          <polygon points="12,7 10,3 14,3" fill="#6EBE6D" stroke="#1C3144" strokeWidth="0.8" />
          <circle cx="5" cy="18.5" r="0.8" fill="#FFF" />
          <circle cx="17" cy="18.5" r="0.8" fill="#FFF" />
        </svg>
      );
    case 'camp':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="17" width="20" height="3" fill="#5D8F62" stroke="#1C3144" strokeWidth="1" />
          <polygon points="12,5 3,18 21,18" fill="#E8B949" stroke="#1C3144" strokeWidth="1.4" />
          <polygon points="12,10 9,18 15,18" fill="#1C3144" />
          <rect x="16" y="14" width="3" height="3" fill="#F28C28" />
          <rect x="17" y="12" width="1.5" height="2" fill="#FFF1B8" />
        </svg>
      );
    case 'trekker':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true">
          <polygon points="2,19 9,8 15,19" fill="#7C9BB0" stroke="#1C3144" strokeWidth="1.2" />
          <polygon points="10,19 16,9 22,19" fill="#5D8F62" stroke="#1C3144" strokeWidth="1.2" />
          <polygon points="9,8 6.5,12 11.5,12" fill="#EAF3F6" />
          <rect x="15.5" y="4" width="1.2" height="6" fill="#1C3144" />
          <rect x="16.7" y="4" width="4" height="2.6" fill="#D94E41" stroke="#1C3144" strokeWidth="0.7" />
        </svg>
      );
    case 'hiker':
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="6" y="7" width="12" height="12" fill="#C96B3B" stroke="#1C3144" strokeWidth="1.4" />
          <rect x="8" y="4" width="8" height="4" fill="#E8B949" stroke="#1C3144" strokeWidth="1.2" />
          <rect x="8" y="11" width="8" height="5" fill="#9E4E28" stroke="#1C3144" strokeWidth="1" />
          <rect x="10.5" y="9" width="3" height="2" fill="#FBF6E6" stroke="#1C3144" strokeWidth="0.8" />
          <rect x="4" y="10" width="2" height="7" fill="#5D8F62" stroke="#1C3144" strokeWidth="1" />
          <rect x="18" y="10" width="2" height="7" fill="#5D8F62" stroke="#1C3144" strokeWidth="1" />
        </svg>
      );
  }
};

export const PixelWaveAccent: React.FC<{ className?: string; delay?: number }> = ({ className = '', delay = 0 }) => (
  <svg
    width="42"
    height="12"
    viewBox="0 0 42 12"
    className={`anim-wave pointer-events-none select-none ${className}`}
    style={{ animationDelay: `${delay}s` }}
    aria-hidden="true"
  >
    <path
      d="M2 7c3.5-3.2 7 3.2 10.5 0s7-3.2 10.5 0 7 3.2 10.5 0c2-1.8 4-1.2 6.5 0"
      fill="none"
      stroke="#CCF3F8"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M11 10c2.6-1.8 5.2 1.8 7.8 0s5.2-1.8 7.8 0"
      fill="none"
      stroke="#96E1EC"
      strokeWidth="1.25"
      strokeLinecap="round"
      opacity="0.85"
    />
  </svg>
);
