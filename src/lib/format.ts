const aud0 = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 });

export const money = (n: number | null | undefined) => (n == null ? '—' : aud0.format(n));

/** $1.2M, $56k, $660 — for tight spaces like cards and axes. */
export function moneyShort(n: number | null | undefined): string {
  if (n == null) return '—';
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 10_000) return `$${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `$${(n / 1000).toFixed(1)}k`;
  return `$${Math.round(n)}`;
}

export const pct = (n: number | null | undefined, digits = 0) =>
  n == null ? '—' : `${(n * 100).toFixed(digits)}%`;

export function dateLabel(d: string | null | undefined): string {
  if (!d) return '—';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function initials(name: string): string {
  return name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

const BROKER_HUES = [172, 24, 262, 205, 340, 95, 45, 300];
export function brokerHue(name: string, all: string[]): number {
  const i = [...all].sort().indexOf(name);
  return BROKER_HUES[(i < 0 ? 0 : i) % BROKER_HUES.length];
}
