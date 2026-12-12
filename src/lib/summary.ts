/**
 * Rule-based client summary for the lead drawer.
 *
 * Everything here is derived from the lead's own fields with fixed rules: there are no API
 * calls. In production this would be generated server-side with the Claude API (see README).
 */
import { INSURANCE_TYPES, type Lead } from '../types';
import { moneyShort } from './format';
import { STALE_AFTER_DAYS, daysBetween, daysInStage } from './metrics';

export type Cover = (typeof INSURANCE_TYPES)[number];
export type RevenueBand = 'Micro' | 'Small' | 'Medium' | 'Large';

export interface CoverSuggestion {
  cover: Cover;
  /** held = bound on a signed lead, quoted = on an open quote, suggested = typical for the industry. */
  status: 'held' | 'quoted' | 'suggested';
}

export interface SummaryFlag {
  tone: 'alert' | 'positive' | 'info';
  text: string;
}

export interface ClientSummary {
  text: string;
  revenueBand: RevenueBand;
  covers: CoverSuggestion[];
  flags: SummaryFlag[];
}

const PI: Cover = 'Professional Indemnity';
const PPL: Cover = 'Public & Products Liability';
const GP: Cover = 'General Property';

/** Revenue bands, lower bound inclusive: Micro <$250k, Small $250k–$2M, Medium $2M–$10M, Large $10M+. */
export const REVENUE_BANDS: { band: RevenueBand; min: number; label: string }[] = [
  { band: 'Large', min: 10_000_000, label: '$10M+' },
  { band: 'Medium', min: 2_000_000, label: '$2M–$10M' },
  { band: 'Small', min: 250_000, label: '$250k–$2M' },
  { band: 'Micro', min: 0, label: 'Under $250k' },
];

export function revenueBand(annualRevenue: number): RevenueBand {
  return REVENUE_BANDS.find((b) => annualRevenue >= b.min)!.band;
}

/** Typical covers for each industry in the data. */
const INDUSTRY_COVERS: Record<string, Cover[]> = {
  // Advice-based work: the main risk is a claim over professional advice or services.
  'Professional Services': [PI],
  'IT & Technology': [PI],
  // Advice plus clients or the public on site.
  'Healthcare & Allied Health': [PI, PPL],
  'Education & Training': [PI, PPL],
  'Real Estate': [PI, PPL],
  // Physical work, stock, equipment or premises.
  Construction: [PPL, GP],
  'Trades (Plumbing/Electrical)': [PPL, GP],
  Manufacturing: [PPL, GP],
  'Transport & Logistics': [PPL, GP],
  Agriculture: [PPL, GP],
  // Retail and hospitality-type: customers on premises, stock and fit-out.
  Retail: [PPL, GP],
  'Beauty & Wellness': [PPL, GP],
  'Events & Entertainment': [PPL, GP],
};

/** Fallback for industries typed into the New lead form that aren't in the map above. */
function coversByKeyword(industry: string): Cover[] {
  const s = industry.toLowerCase();
  if (/(professional|consult|it\b|tech|software|account|legal|financ)/.test(s)) return [PI];
  if (/(health|medical|education|training|real estate)/.test(s)) return [PI, PPL];
  return [PPL, GP];
}

export function suggestedCovers(lead: Lead): CoverSuggestion[] {
  const typical = INDUSTRY_COVERS[lead.industry] ?? coversByKeyword(lead.industry);
  const current = lead.insuranceType as Cover | null;
  const currentStatus = lead.status === 'Signed' ? 'held' : lead.status === 'Quote Sent' ? 'quoted' : null;

  const covers: CoverSuggestion[] = [];
  // The client's current cover comes first, even if it isn't typical for the industry.
  if (current && currentStatus) covers.push({ cover: current, status: currentStatus });
  typical.filter((c) => c !== current || !currentStatus).forEach((cover) => covers.push({ cover, status: 'suggested' }));
  return covers;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const ago = (days: number) => (days === 0 ? 'today' : `${plural(days, 'day', 'days')} ago`);

const SIZE_WORD: Record<RevenueBand, string> = { Micro: 'Micro', Small: 'Small', Medium: 'Mid-sized', Large: 'Large' };

function profileSentence(lead: Lead, band: RevenueBand): string {
  const entity = lead.entityType === 'Sole Trader' ? 'sole trader' : lead.entityType;
  const staff = lead.employees === 1 ? '1 employee' : `${lead.employees} staff`;
  return `${SIZE_WORD[band]} ${entity} in ${lead.industry} (${lead.city}, ${staff}, ~${moneyShort(lead.annualRevenue)} revenue).`;
}

function statusSentence(lead: Lead, days: number, today: Date): string {
  const cover = lead.insuranceType;
  const premium = lead.premium != null ? moneyShort(lead.premium) : null;
  const policy = premium && cover ? `${premium} ${cover}` : premium ?? cover;

  switch (lead.status) {
    case 'Cold':
      return `Not contacted yet; the lead came in ${ago(daysBetween(lead.createdDate, today))}.`;
    case 'Outbound Sent':
      return `Outreach sent ${ago(days)} with no quote yet.`;
    case 'Quote Sent':
      return `Quote sent ${ago(days)}${policy ? ` for ${policy}` : ''} with no decision yet.`;
    case 'Signed': {
      const toSign = lead.signedDate ? daysBetween(lead.createdDate, lead.signedDate) : null;
      const after = toSign == null ? 'Signed' : `Signed ${plural(toSign, 'day', 'days')} after the lead came in`;
      return policy ? `${after}, with ${policy} bound.` : `${after}.`;
    }
  }
}

function flagsFor(lead: Lead, band: RevenueBand, covers: CoverSuggestion[], days: number): SummaryFlag[] {
  const flags: SummaryFlag[] = [];

  // 1. Follow-up risk, using the same stage limits as "Needs follow-up".
  if (lead.status === 'Quote Sent' && days > STALE_AFTER_DAYS['Quote Sent']) {
    flags.push({ tone: 'alert', text: `Quote at risk: ${plural(days, 'day', 'days')} with no decision` });
  } else if (lead.status === 'Outbound Sent' && days > STALE_AFTER_DAYS['Outbound Sent']) {
    flags.push({ tone: 'alert', text: `Follow-up overdue: ${plural(days, 'day', 'days')} since outreach` });
  } else if (lead.status === 'Cold' && days > STALE_AFTER_DAYS.Cold) {
    flags.push({ tone: 'alert', text: `Not contacted: ${plural(days, 'day', 'days')} since the lead came in` });
  }

  // 2. Value.
  if (band === 'Medium' || band === 'Large') {
    flags.push({
      tone: 'positive',
      text: lead.status === 'Signed' ? `Key account: ${band} revenue band` : `High-value prospect: ${band} revenue band`,
    });
  }

  // 3. Cross-sell to existing clients.
  if (lead.status === 'Signed') {
    const missing = covers.filter((c) => c.status === 'suggested').map((c) => c.cover);
    if (missing.length) flags.push({ tone: 'info', text: `Cross-sell: no ${missing.join(' or ')} yet` });
  }

  // Always give the broker at least one line.
  if (!flags.length) {
    const fallback: Record<Lead['status'], string> = {
      Cold: 'New lead: ready for first contact',
      'Outbound Sent': `On track: outreach sent ${ago(days)}`,
      'Quote Sent': `Quote open: within the ${STALE_AFTER_DAYS['Quote Sent']}-day follow-up window`,
      Signed: 'Covered for the typical risks in this industry',
    };
    flags.push({ tone: 'info', text: fallback[lead.status] });
  }

  return flags.slice(0, 3);
}

export function summariseLead(lead: Lead, today: Date): ClientSummary {
  const band = revenueBand(lead.annualRevenue);
  const days = daysInStage(lead, today);
  const covers = suggestedCovers(lead);
  return {
    text: `${profileSentence(lead, band)} ${statusSentence(lead, days, today)}`,
    revenueBand: band,
    covers,
    flags: flagsFor(lead, band, covers, days),
  };
}
