import React from 'react';
import { motion } from 'motion/react';
import { prefersSystemReducedMotion, triggerHaptic } from '../lib/haptics';

interface GlassPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'group' | 'card' | 'floating' | 'dialog';
  rim?: boolean;
  refract?: 'none' | 'pill' | 'circle';
}

/**
 * Reusable iOS 26 Liquid Glass container mapping cleanly to centralized CSS optical tokens.
 * Content-flow variants ('group', 'card') omit backdrop-filter to preserve 60fps scrolling.
 */
export const GlassPanel: React.FC<GlassPanelProps> = ({
  variant = 'group',
  rim = false,
  refract = 'none',
  className = '',
  children,
  ...rest
}) => {
  const variantClass =
    variant === 'floating'
      ? 'wc-liquid-glass'
      : variant === 'dialog'
      ? 'wc-glass-dialog'
      : variant === 'card'
      ? 'wc-card-surface'
      : 'wc-glass-group';

  const refractClass =
    refract === 'pill'
      ? 'wc-liquid-refract-pill'
      : refract === 'circle'
      ? 'wc-liquid-refract-circle'
      : '';

  return (
    <div
      className={`${variantClass} ${refractClass} ${rim ? 'wc-liquid-rim' : ''} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
};

interface GlassSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label: string;
}

/**
 * Tactile iOS 26 Liquid Glass toggle switch with translucent recessed track
 * and elongated specular glass thumb pill.
 */
export const GlassSwitch: React.FC<GlassSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    data-checked={checked ? 'true' : 'false'}
    disabled={disabled}
    onClick={() => {
      triggerHaptic('selection');
      onChange(!checked);
    }}
    className={`wc-glass-switch focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
      disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
    }`}
  >
    <span
      className={`wc-glass-switch-thumb ${
        checked ? 'translate-x-[23px]' : 'translate-x-[3px]'
      }`}
    />
  </button>
);

export interface GlassSegmentOption<T extends string> {
  value: T;
  label: string;
}

interface GlassSegmentedControlProps<T extends string> {
  options: ReadonlyArray<GlassSegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  layoutId?: string;
  ariaLabel: string;
  className?: string;
}

/**
 * iOS 26 lens-like segmented control with fluid spring-gliding convex glass thumb.
 */
export function GlassSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId = 'wc-glass-segment',
  ariaLabel,
  className = '',
}: GlassSegmentedControlProps<T>) {
  const reduceMotion = prefersSystemReducedMotion();

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`relative grid p-1 rounded-full wc-glass-segmented ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => {
              if (!active) {
                triggerHaptic('selection');
                onChange(opt.value);
              }
            }}
            className={`relative z-10 h-9 px-3 rounded-full text-[13px] transition-colors whitespace-nowrap select-none cursor-pointer ${
              active
                ? 'font-semibold text-zinc-950 dark:text-white'
                : 'font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={
                  reduceMotion
                    ? { duration: 0.05 }
                    : { type: 'spring', stiffness: 460, damping: 34, mass: 0.72 }
                }
                className="absolute inset-0 rounded-full wc-liquid-resting-bubble -z-10"
              />
            )}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

interface GlassEmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

/**
 * Consistent Liquid Glass empty state with balanced spacing and crisp legibility
 * in both light and dark modes.
 */
export const GlassEmptyState: React.FC<GlassEmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = '',
}) => (
  <div
    className={`rounded-[24px] wc-glass-group px-6 py-10 flex flex-col items-center justify-center text-center gap-3 ${className}`}
  >
    {icon && (
      <div className="w-12 h-12 rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] border border-white/70 dark:border-white/10 flex items-center justify-center text-zinc-600 dark:text-zinc-300 shadow-sm">
        {icon}
      </div>
    )}
    <div className="space-y-1 max-w-sm">
      <p className="font-display text-[15.5px] font-semibold text-zinc-950 dark:text-white tracking-tight">
        {title}
      </p>
      {description && (
        <p className="text-[13px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
          {description}
        </p>
      )}
    </div>
    {action && <div className="pt-1">{action}</div>}
  </div>
);
