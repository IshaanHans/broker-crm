import { useEffect, type ReactNode } from 'react';
import { brokerHue, initials } from '../lib/format';
import type { Stage } from '../types';

export const STAGE_STYLE: Record<Stage, { text: string; bg: string; dot: string; bar: string }> = {
  Cold: { text: 'text-cold', bg: 'bg-cold-50', dot: 'bg-cold', bar: 'var(--color-cold)' },
  'Outbound Sent': { text: 'text-outbound', bg: 'bg-outbound-50', dot: 'bg-outbound', bar: 'var(--color-outbound)' },
  'Quote Sent': { text: 'text-quote', bg: 'bg-quote-50', dot: 'bg-quote', bar: 'var(--color-quote)' },
  Signed: { text: 'text-signed', bg: 'bg-signed-50', dot: 'bg-signed', bar: 'var(--color-signed)' },
  Lost: { text: 'text-lost', bg: 'bg-lost-50', dot: 'bg-lost', bar: 'var(--color-lost)' },
};

export function StageBadge({ stage }: { stage: Stage }) {
  const s = STAGE_STYLE[stage];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${s.bg} ${s.text}`}>
      <span className={`size-1.5 rounded-full ${s.dot}`} />
      {stage}
    </span>
  );
}

export function BrokerAvatar({ name, brokers, size = 'md' }: { name: string; brokers: string[]; size?: 'sm' | 'md' | 'lg' }) {
  const hue = brokerHue(name, brokers);
  const dims = size === 'sm' ? 'size-6 text-[10px]' : size === 'lg' ? 'size-11 text-sm' : 'size-8 text-xs';
  return (
    <span
      title={name}
      className={`avatar inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${dims}`}
      style={{ '--hue': hue } as React.CSSProperties}
    >
      {initials(name)}
    </span>
  );
}

export function Kpi({
  label,
  value,
  sub,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  tone?: 'default' | 'alert';
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={`card flex flex-col gap-1 p-4 text-left ${onClick ? 'transition hover:border-brand/40 hover:shadow-sm' : ''}`}
    >
      <span className="eyebrow">{label}</span>
      <span className={`text-2xl font-semibold tracking-tight ${tone === 'alert' ? 'text-alert' : 'text-ink'}`}>{value}</span>
      {sub && <span className="text-xs text-muted">{sub}</span>}
    </Tag>
  );
}

export function Panel({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card flex flex-col ${className}`}>
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {action}
      </header>
      <div className="flex-1 p-4">{children}</div>
    </section>
  );
}

export function Modal({ title, onClose, children, width = 'max-w-md' }: { title: string; onClose: () => void; children: ReactNode; width?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-shade/40 p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`card w-full ${width} shadow-xl`} onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-muted hover:bg-canvas hover:text-ink" aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{children}</div>;
}

const ICONS: Record<string, string> = {
  sun: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4M12 16a4 4 0 100-8 4 4 0 000 8z',
  moon: 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z',
  monitor: 'M3 5h18v11H3zM8 20h8M12 16v4',
  dashboard: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  pipeline: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v6h-4z',
  leads: 'M4 6h16M4 12h16M4 18h10',
  brokers: 'M16 11a3 3 0 100-6 3 3 0 000 6zM8 11a3 3 0 100-6 3 3 0 000 6zM2 20c0-3 3-5 6-5s6 2 6 5M14 15c3 0 8 1 8 5',
  users: 'M12 3l7 3v5c0 4.5-3 7.7-7 10-4-2.3-7-5.5-7-10V6l7-3zM9.5 12l1.8 1.8 3.4-3.6',
  x: 'M6 6l12 12M18 6L6 18',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.3-4.3',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 4v11m0 0l-4-4m4 4l4-4M5 20h14',
  upload: 'M12 15V4m0 0L8 8m4-4l4 4M5 20h14',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11zM12 12a2 2 0 100-4 2 2 0 000 4z',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  alert: 'M12 9v4M12 17h.01M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
  reset: 'M4 4v6h6M20 20v-6h-6M5.5 15a7 7 0 0011.9 2.5M18.5 9A7 7 0 006.6 6.5',
  arrow: 'M5 12h14m-6-6l6 6-6 6',
  note: 'M5 4h14v12l-4 4H5zM15 20v-4h4',
  menu: 'M4 6h16M4 12h16M4 18h16',
};

export function Icon({ name, className = 'size-4' }: { name: keyof typeof ICONS | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

/** PRIVACY.md on GitHub: what's stored where, what goes to Claude, and the Australian Privacy Principles. */
export const PRIVACY_URL = 'https://github.com/IshaanHans/broker-crm/blob/main/PRIVACY.md';

export function PrivacyLink({ className = 'font-medium text-brand hover:underline', children = 'How data is handled' }: { className?: string; children?: ReactNode }) {
  return (
    <a href={PRIVACY_URL} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  );
}

/** Tells the user what an AI feature sends to Claude, and what Anthropic does with it. */
export function AiDataNote({ sent, className = '' }: { sent: ReactNode; className?: string }) {
  return (
    <p className={`text-xs text-muted ${className}`}>
      Sent to Claude (Anthropic), processed outside Australia: {sent} Anthropic keeps it for up to 30 days and doesn&rsquo;t train on it.{' '}
      <PrivacyLink />
    </p>
  );
}
