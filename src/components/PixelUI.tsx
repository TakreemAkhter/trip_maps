import React from 'react';

interface PixelPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
  wrapperClassName?: string;
}

export const PixelPanel: React.FC<PixelPanelProps> = ({
  children,
  className = '',
  wrapperClassName = '',
  ...rest
}) => (
  <div className={`pixel-panel-wrap min-h-0 ${wrapperClassName}`}>
    <div className={`pixel-panel min-h-0 ${className}`} {...rest}>
      {children}
    </div>
  </div>
);

interface PixelBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  children: React.ReactNode;
  tone?: 'cream' | 'good' | 'warn' | 'off' | 'danger' | 'blue' | 'gold';
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<PixelBadgeProps['tone']>, string> = {
  cream: 'bg-[#FBF6E6] text-[#1C3144] border-[#1C3144]',
  good: 'bg-[#D6F0DF] text-[#1B5130] border-[#1C3144]',
  warn: 'bg-[#FCE9CC] text-[#7D440D] border-[#1C3144]',
  off: 'bg-[#E1E7EC] text-[#3F4E5A] border-[#1C3144]',
  danger: 'bg-[#FADAD7] text-[#84231C] border-[#1C3144]',
  blue: 'bg-[#DCEBF8] text-[#1C4872] border-[#1C3144]',
  gold: 'bg-[#FCE9B0] text-[#5C4100] border-[#1C3144]',
};

export const PixelBadge: React.FC<PixelBadgeProps> = ({
  children,
  tone = 'cream',
  className = '',
  ...rest
}) => (
  <span
    className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-bold tracking-[0.02em] uppercase border-[1.5px] rounded-[2px] leading-tight whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    {...rest}
  >
    {children}
  </span>
);
