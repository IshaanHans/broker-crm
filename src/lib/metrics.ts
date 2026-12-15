import { PIPELINE_STAGES, STAGES, STALE_AFTER_DAYS, isOpenStage, type Lead, type Stage } from '../types';
import { daysBetween, parseDate } from '../../shared/dates';

export { parseDate, toISODate, daysBetween } from '../../shared/dates';
export { STALE_AFTER_DAYS } from '../../shared/types';

export function daysInStage(lead: Lead, today: Date): number {
  return daysBetween(lead.statusChangedDate, today);
}

export function isStale(lead: Lead, today: Date): boolean {
  if (!isOpenStage(lead.status)) return false;
  return daysInStage(lead, today) > STALE_AFTER_DAYS[lead.status];
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);

export interface Summary {
  total: number;
  byStage: Record<Stage, number>;
  signed: number;
  lost: number;
  open: number; // leads still being worked: not signed or lost
  conversionRate: number; // signed / total
  quoteWinRate: number | null; // signed / every lead that got a quote (signed + open quotes + lost after a quote)
  boundPremium: number; // premium on signed leads
  openPipeline: number; // quoted premium on open quotes
  avgPremium: number | null;
  avgDaysToSign: number | null;
  stale: number;
}

export function summarise(leads: Lead[], today: Date): Summary {
  const byStage = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  leads.forEach((l) => byStage[l.status]++);
  const signed = leads.filter((l) => l.status === 'Signed');
  const quotes = leads.filter((l) => l.status === 'Quote Sent');
  const lostAfterQuote = leads.filter((l) => l.status === 'Lost' && l.lostFrom === 'Quote Sent').length;
  const quoted = signed.length + quotes.length + lostAfterQuote;
  const signedPremiums = signed.map((l) => l.premium ?? 0);
  return {
    total: leads.length,
    byStage,
    signed: signed.length,
    lost: byStage.Lost,
    open: leads.filter((l) => isOpenStage(l.status)).length,
    conversionRate: leads.length ? signed.length / leads.length : 0,
    quoteWinRate: quoted ? signed.length / quoted : null,
    boundPremium: sum(signedPremiums),
    openPipeline: sum(quotes.map((l) => l.premium ?? 0)),
    avgPremium: mean(signedPremiums),
    avgDaysToSign: mean(
      signed.filter((l) => l.signedDate).map((l) => daysBetween(l.createdDate, l.signedDate!)),
    ),
    stale: leads.filter((l) => isStale(l, today)).length,
  };
}

/** How far through the pipeline a lead got: a lost lead got as far as the stage it was lost from. */
export function furthestStage(lead: Lead): (typeof PIPELINE_STAGES)[number] {
  return lead.status === 'Lost' ? lead.lostFrom ?? 'Cold' : lead.status;
}

/**
 * Leads that reached at least each stage, assuming leads move through the
 * stages in order (a signed lead was also contacted and quoted). `lost` counts
 * the leads lost at that stage.
 */
export function funnel(leads: Lead[]) {
  return PIPELINE_STAGES.map((stage, i) => {
    const reached = leads.filter((l) => PIPELINE_STAGES.indexOf(furthestStage(l)) >= i).length;
    return {
      stage,
      reached,
      current: leads.filter((l) => l.status === stage).length,
      lost: leads.filter((l) => l.status === 'Lost' && furthestStage(l) === stage).length,
    };
  }).map((row, i, rows) => ({
    ...row,
    fromPrevious: i === 0 || rows[i - 1].reached === 0 ? null : row.reached / rows[i - 1].reached,
  }));
}

export interface BrokerStats extends Summary {
  broker: string;
}

export function brokerStats(leads: Lead[], today: Date): BrokerStats[] {
  const brokers = [...new Set(leads.map((l) => l.broker))];
  return brokers
    .map((broker) => ({ broker, ...summarise(leads.filter((l) => l.broker === broker), today) }))
    .sort((a, b) => b.boundPremium - a.boundPremium);
}

/** Every YYYY-MM from `first` to `last` inclusive. */
function monthRange(first: string, last: string): string[] {
  const out: string[] = [];
  let [y, m] = first.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/**
 * Leads created and signed per calendar month, oldest first.
 * Includes every month from the first to the last in the data, with zeros for empty months.
 */
export function monthly(leads: Lead[]) {
  const keys: string[] = [];
  leads.forEach((l) => {
    keys.push(l.createdDate.slice(0, 7));
    if (l.signedDate) keys.push(l.signedDate.slice(0, 7));
  });
  if (!keys.length) return [];
  keys.sort();
  return monthRange(keys[0], keys[keys.length - 1]).map((month) => {
    const signed = leads.filter((l) => l.status === 'Signed' && l.signedDate?.startsWith(month));
    return {
      month,
      label: parseDate(`${month}-01`).toLocaleString('en-AU', { month: 'short' }),
      created: leads.filter((l) => l.createdDate.startsWith(month)).length,
      signed: signed.length,
      premium: sum(signed.map((l) => l.premium ?? 0)),
    };
  });
}

export function groupSigned(leads: Lead[], key: 'industry' | 'insuranceType' | 'state') {
  const groups = new Map<string, { name: string; leads: number; signed: number; premium: number }>();
  leads.forEach((l) => {
    const name = (l[key] as string | null) ?? 'Unspecified';
    const g = groups.get(name) ?? { name, leads: 0, signed: 0, premium: 0 };
    g.leads++;
    if (l.status === 'Signed') {
      g.signed++;
      g.premium += l.premium ?? 0;
    }
    groups.set(name, g);
  });
  return [...groups.values()].sort((a, b) => b.premium - a.premium || b.leads - a.leads);
}
