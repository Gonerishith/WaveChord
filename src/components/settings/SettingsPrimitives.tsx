import React, { useEffect, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { prefersSystemReducedMotion, triggerHaptic } from '../../lib/haptics';
import { AppIcon } from '../AppIcon';

interface SettingsPageShellProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightSlot?: React.ReactNode;
  titleClassName?: string;
  childrenSpacingClassName?: string;
  children: React.ReactNode;
}

export const SettingsPageShell: React.FC<SettingsPageShellProps> = ({
  title,
  subtitle,
  onBack,
  rightSlot,
  titleClassName,
  childrenSpacingClassName = 'space-y-6',
  children,
}) => {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let rafId = 0;
    const readScroll = () => {
      rafId = 0;
      const next = (window.scrollY || window.pageYOffset || 0) > 6;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(readScroll);
    };
    readScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="min-h-screen bg-white dark:bg-black text-zinc-950 dark:text-white select-none">
      {/* Lightweight progressive Frozen Glass header overlay */}
      {(onBack || rightSlot) && (
        <div
          aria-hidden="true"
          className={`fixed top-0 inset-x-0 z-30 pointer-events-none wc-top-frozen-glass transition-opacity duration-200 ${
            scrolled ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ height: 'calc(env(safe-area-inset-top, 0px) + 72px)' }}
        />
      )}

      {/* Floating circular frosted glass Back button + optional compact right action */}
      {(onBack || rightSlot) && (
        <div
          className="fixed top-0 inset-x-0 z-40 pointer-events-none"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        >
          <div className="max-w-[780px] mx-auto px-4 sm:px-6 flex items-center justify-between">
            {onBack ? (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to Settings"
                className="pointer-events-auto w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white"
              >
                <AppIcon name="back" className="w-5 h-5" />
              </button>
            ) : (
              <div />
            )}
            {rightSlot && <div className="pointer-events-auto">{rightSlot}</div>}
          </div>
        </div>
      )}

      {/* Page Body */}
      <div
        className={`max-w-[780px] mx-auto px-4 sm:px-6 pb-12 ${
          onBack || rightSlot ? 'pt-[72px] sm:pt-[76px]' : 'pt-6 sm:pt-8'
        }`}
      >
        <header className="mb-5">
          <h1
            className={
              titleClassName ||
              'text-[29px] sm:text-[30px] font-bold tracking-tight text-zinc-950 dark:text-white leading-[1.15]'
            }
          >
            {title}
          </h1>
          {subtitle && (
            <p className="mt-1 text-[13px] text-zinc-600 dark:text-zinc-400 leading-snug">{subtitle}</p>
          )}
        </header>

        <div className={childrenSpacingClassName}>{children}</div>
      </div>
    </div>
  );
};

export const SettingsSectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-500 dark:text-zinc-400 px-1 mb-2">
    {children}
  </h2>
);

export const SettingsGroup: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`rounded-[18px] bg-[#f4f4f7] dark:bg-[#141417] border border-black/[0.06] dark:border-white/[0.06] divide-y divide-black/[0.06] dark:divide-white/[0.06] overflow-hidden ${className}`}
  >
    {children}
  </div>
);

interface SettingsRowProps {
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  value?: string;
  onClick?: () => void;
  showChevron?: boolean;
  rightElement?: React.ReactNode;
  destructive?: boolean;
  disabled?: boolean;
}

export const SettingsRow: React.FC<SettingsRowProps> = ({
  icon,
  title,
  subtitle,
  value,
  onClick,
  showChevron = false,
  rightElement,
  destructive = false,
  disabled = false,
}) => {
  const interactive = Boolean(onClick) && !disabled;
  const Wrapper: 'button' | 'div' = interactive ? 'button' : 'div';

  return (
    <Wrapper
      {...(interactive ? { type: 'button' as const, onClick } : {})}
      className={`w-full flex items-center gap-3.5 px-4 py-3.5 text-left transition-colors ${
        interactive ? 'hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.03] dark:active:bg-white/[0.06]' : ''
      } ${disabled ? 'opacity-50' : ''}`}
    >
      {icon && (
        <span
          className={`w-5 h-5 flex items-center justify-center shrink-0 ${
            destructive ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-600 dark:text-zinc-300'
          }`}
        >
          {icon}
        </span>
      )}

      <div className="min-w-0 flex-1">
        <p
          className={`text-[15px] font-medium leading-snug truncate ${
            destructive ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-950 dark:text-zinc-100'
          }`}
        >
          {title}
        </p>
        {subtitle && (
          <p className="mt-0.5 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-snug line-clamp-2">
            {subtitle}
          </p>
        )}
      </div>

      {value && (
        <span className="text-[13px] text-zinc-600 dark:text-zinc-400 shrink-0 max-w-[140px] truncate">{value}</span>
      )}

      {rightElement}

      {showChevron && <ChevronRight className="w-4 h-4 text-zinc-400 dark:text-zinc-500 shrink-0" />}
    </Wrapper>
  );
};

interface SettingsSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label: string;
}

export const SettingsSwitch: React.FC<SettingsSwitchProps> = ({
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
    disabled={disabled}
    onClick={() => {
      triggerHaptic('selection');
      onChange(!checked);
    }}
    className={`relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none ${
      disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
    } ${checked ? 'bg-[#1ed760]' : 'bg-zinc-300 dark:bg-[#393940]'}`}
  >
    <span
      className={`inline-block h-[22px] w-[22px] transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
        checked ? 'translate-x-[23px]' : 'translate-x-[3px]'
      }`}
    />
  </button>
);

interface SettingsToggleRowProps {
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export const SettingsToggleRow: React.FC<SettingsToggleRowProps> = ({
  icon,
  title,
  subtitle,
  checked,
  onChange,
  disabled = false,
}) => (
  <div
    className={`w-full flex items-center gap-3.5 px-4 py-3.5 ${
      disabled ? 'opacity-50' : ''
    }`}
  >
    {icon && (
      <span className="w-5 h-5 flex items-center justify-center shrink-0 text-zinc-600 dark:text-zinc-300">
        {icon}
      </span>
    )}
    <div className="min-w-0 flex-1">
      <p className="text-[15px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">{title}</p>
      {subtitle && (
        <p className="mt-0.5 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-snug">{subtitle}</p>
      )}
    </div>
    <SettingsSwitch checked={checked} onChange={onChange} disabled={disabled} label={title} />
  </div>
);

export interface PickerOption<T extends string | number> {
  value: T;
  label: string;
  subtitle?: string;
}

interface SettingsPickerSheetProps<T extends string | number> {
  open: boolean;
  title: string;
  options: PickerOption<T>[];
  selectedValue: T;
  onSelect: (value: T) => void;
  onClose: () => void;
}

export function SettingsPickerSheet<T extends string | number>({
  open,
  title,
  options,
  selectedValue,
  onSelect,
  onClose,
}: SettingsPickerSheetProps<T>) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const reduceMotion = prefersSystemReducedMotion();

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))]"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.08 : 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/32 dark:bg-black/58 backdrop-blur-[6px]"
          />
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 14 }}
            transition={
              reduceMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }
            }
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-[400px] rounded-[24px] wc-glass-dialog wc-liquid-rim overflow-hidden text-zinc-950 dark:text-white"
          >
            <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between">
              <h3 className="font-display text-[16px] font-bold text-zinc-950 dark:text-white tracking-tight">{title}</h3>
              <button
                type="button"
                onClick={onClose}
                className="text-[13px] font-semibold text-zinc-600 hover:text-zinc-950 dark:text-white/70 dark:hover:text-white transition-colors px-2 py-1 -mr-2"
              >
                Done
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto divide-y divide-black/[0.07] dark:divide-white/[0.07]">
              {options.map((opt) => {
                const active = opt.value === selectedValue;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      onSelect(opt.value);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-black/[0.05] active:bg-black/[0.08] dark:hover:bg-white/[0.06] dark:active:bg-white/[0.1] transition-colors"
                  >
                    <div className="min-w-0">
                      <p className={`text-[15px] font-medium ${active ? 'text-emerald-600 dark:text-[#1ed760]' : 'text-zinc-950 dark:text-white'}`}>
                        {opt.label}
                      </p>
                      {opt.subtitle && (
                        <p className="text-[12.5px] text-zinc-500 dark:text-white/55 mt-0.5">{opt.subtitle}</p>
                      )}
                    </div>
                    {active && <Check className="w-4 h-4 text-emerald-600 dark:text-[#1ed760] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
