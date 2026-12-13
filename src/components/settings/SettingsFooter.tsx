import React from 'react';
import {
  SETTINGS_FOOTER_PRIMARY_LINKS,
  SETTINGS_FOOTER_SECONDARY_LINKS,
  WAVECHORD_APP_NAME,
  WAVECHORD_APP_VERSION,
  type SettingsFooterLinkEntry,
} from '../../lib/appMeta';

const FooterLinkRow: React.FC<{
  items: readonly SettingsFooterLinkEntry[];
  textSizeClass: string;
}> = ({ items, textSizeClass }) => (
  <div
    className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 ${textSizeClass} leading-relaxed`}
  >
    {items.map((item, index) => (
      <React.Fragment key={item.id}>
        {index > 0 && (
          <span
            aria-hidden="true"
            className="text-zinc-400/75 dark:text-zinc-500/75 select-none"
          >
            &middot;
          </span>
        )}
        {item.url ? (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-zinc-600 dark:text-zinc-300/85 hover:text-zinc-950 dark:hover:text-white underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/30 dark:focus-visible:ring-white/40 rounded-sm transition-colors"
          >
            {item.label}
          </a>
        ) : (
          <span
            aria-disabled="true"
            className="text-zinc-500/80 dark:text-zinc-400/75 cursor-default select-none"
          >
            {item.label}
          </span>
        )}
      </React.Fragment>
    ))}
  </div>
);

export const SettingsFooter: React.FC = () => {
  return (
    <footer
      aria-label="About WaveChord and developer information"
      className="pt-5 pb-2 px-4 text-center space-y-2"
    >
      <p className="text-[13px] font-medium tracking-[-0.005em] text-zinc-500 dark:text-zinc-400 tabular-nums">
        {WAVECHORD_APP_NAME} {WAVECHORD_APP_VERSION}
      </p>

      <FooterLinkRow
        items={SETTINGS_FOOTER_PRIMARY_LINKS}
        textSizeClass="text-[12.5px]"
      />

      <FooterLinkRow
        items={SETTINGS_FOOTER_SECONDARY_LINKS}
        textSizeClass="text-[12px]"
      />
    </footer>
  );
};
