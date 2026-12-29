/**
 * The only lead data that is ever sent to Claude.
 *
 * Names, emails, phone numbers and addresses are left out, and broker notes are scrubbed of
 * them before they go, so a summary can't leak a client's personal details to the API.
 * Figures are worked out here, so the model never has to calculate them.
 */
import { daysBetween } from '../../shared/dates';
import { typicalCovers } from '../../shared/industries';
import { STALE_AFTER_DAYS, isOpenStage, type Lead } from '../../shared/types';
import { money, moneyShort } from '../../src/lib/format';
import { revenueBand } from '../../src/lib/summary';

export interface LeadFacts {
  industry: string;
  entityType: string;
  state: string;
  employees: number;
  annualRevenue: number;
  /** Amounts written the way the app shows them, for the model to copy. */
  annualRevenueText: string;
  revenueBand: string;
  stage: Lead['status'];
  daysInStage: number;
  daysSinceCreated: number;
  /** Open leads only: how long this stage can go without a follow-up. */
  followUpLimitDays: number | null;
  overdue: boolean;
  /** Days past the follow-up limit; null when the lead isn't overdue. */
  daysOverdue: number | null;
  insuranceType: string | null;
  premium: number | null;
  premiumText: string | null;
  premiumKind: 'quoted' | 'bound' | null;
  lostFrom: string | null;
  lostReason: string | null;
  coversTypicalForIndustry: string[];
  /** Broker notes, newest first, with personal details removed. */
  notes: string[];
}

const MAX_NOTES = 10;
const MAX_NOTE_LENGTH = 500;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Removes the lead's names, emails, phone numbers, web addresses and street address from a note. */
export function scrub(text: string, lead: Lead): string {
  let out = text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '[link]')
    // Phone numbers: 8 or more digits, allowing spaces, dashes, dots, brackets and a leading +.
    .replace(/\+?\(?\d[\d\s().-]{6,}\d/g, (m) => (m.replace(/\D/g, '').length >= 8 ? '[phone]' : m));

  const names: [string, string][] = [
    [lead.clientName, '[client]'],
    [lead.clientName.replace(/\s+Pty\.?\s*Ltd\.?$/i, ''), '[client]'],
    [lead.contactName, '[contact]'],
    [lead.address, '[address]'],
    // Each part of the contact's name, so "Jo" or "Rivera" alone is caught too.
    ...lead.contactName.split(/\s+/).filter((p) => p.length >= 2).map((p): [string, string] => [p, '[contact]']),
  ];
  for (const [name, label] of names) {
    if (name.trim().length < 2) continue;
    out = out.replace(new RegExp(`\\b${escapeRegex(name.trim())}\\b`, 'gi'), label);
  }
  return out.slice(0, MAX_NOTE_LENGTH);
}

export function leadFacts(lead: Lead, today: Date): LeadFacts {
  const daysInStage = daysBetween(lead.statusChangedDate, today);
  const open = isOpenStage(lead.status);
  const limit = open ? STALE_AFTER_DAYS[lead.status as keyof typeof STALE_AFTER_DAYS] : null;
  const overdue = limit != null && daysInStage > limit;
  const quoted = lead.status === 'Quote Sent' || lead.lostFrom === 'Quote Sent';
  return {
    industry: lead.industry,
    entityType: lead.entityType,
    state: lead.state,
    employees: lead.employees,
    annualRevenue: lead.annualRevenue,
    annualRevenueText: moneyShort(lead.annualRevenue),
    revenueBand: revenueBand(lead.annualRevenue),
    stage: lead.status,
    daysInStage,
    daysSinceCreated: daysBetween(lead.createdDate, today),
    followUpLimitDays: limit,
    overdue,
    daysOverdue: overdue ? daysInStage - limit : null,
    insuranceType: lead.insuranceType,
    premium: lead.premium,
    premiumText: lead.premium == null ? null : money(lead.premium),
    premiumKind: lead.premium == null ? null : lead.status === 'Signed' ? 'bound' : quoted ? 'quoted' : null,
    lostFrom: lead.status === 'Lost' ? lead.lostFrom ?? null : null,
    lostReason: lead.status === 'Lost' ? lead.lostReason ?? null : null,
    coversTypicalForIndustry: typicalCovers(lead.industry),
    notes: (lead.activity ?? [])
      .filter((a) => a.kind === 'note')
      .slice(0, MAX_NOTES)
      .map((a) => scrub(a.text, lead)),
  };
}
