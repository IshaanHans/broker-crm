/**
 * Generates a realistic, fictional set of leads for the demo.
 *
 * Seeded, so the same options always give the same leads. Every date is counted back from
 * `asOf` (default: today), so the sample never goes stale. It covers a year of business: leads
 * that didn't sign are marked Lost with a reason, so open leads are recent and only a minority
 * have sat in their stage past the follow-up limit.
 *
 * Phone numbers use the 5550 xxxx range ACMA reserves for fiction, and emails use example.com.
 */
import { addDays } from './dates';
import { INDUSTRIES, typicalCovers, type Cover } from './industries';
import { INSURANCE_TYPES, STALE_AFTER_DAYS, type Lead, type OpenStage, type Stage } from './types';

export const SAMPLE_BROKERS = ['Ava Lindqvist', 'Ben Okafor', 'Chloe Tan', 'Dylan Murphy', 'Grace Whitlock', 'Sam Patel'];

export interface SampleOptions {
  count?: number;
  /** The "today" every date is counted back from. */
  asOf?: Date;
  seed?: number;
}

/** Small deterministic PRNG (mulberry32): the same seed gives the same sequence. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)];
  const weighted = <T,>(pairs: readonly (readonly [T, number])[]) => {
    let r = next() * pairs.reduce((s, [, w]) => s + w, 0);
    for (const [v, w] of pairs) if ((r -= w) < 0) return v;
    return pairs[pairs.length - 1][0];
  };
  /** Log-uniform: as many values between 100k and 1M as between 1M and 10M. */
  const logUniform = (min: number, max: number) => Math.exp(Math.log(min) + next() * (Math.log(max) - Math.log(min)));
  return { next, int, pick, weighted, logUniform };
}

const STATES = [
  ['NSW', 30], ['VIC', 27], ['QLD', 22], ['WA', 10], ['SA', 6], ['TAS', 2], ['ACT', 2], ['NT', 1],
] as const;

const CITIES: Record<string, string[]> = {
  NSW: ['Sydney', 'Parramatta', 'Newcastle', 'Wollongong', 'Penrith', 'Coffs Harbour'],
  VIC: ['Melbourne', 'Geelong', 'Ballarat', 'Bendigo', 'Dandenong'],
  QLD: ['Brisbane', 'Gold Coast', 'Sunshine Coast', 'Townsville', 'Cairns', 'Toowoomba'],
  WA: ['Perth', 'Fremantle', 'Bunbury', 'Joondalup'],
  SA: ['Adelaide', 'Mount Gambier', 'Port Adelaide'],
  TAS: ['Hobart', 'Launceston'],
  ACT: ['Canberra'],
  NT: ['Darwin', 'Alice Springs'],
};

const AREA_CODE: Record<string, string> = { NSW: '02', ACT: '02', VIC: '03', TAS: '03', QLD: '07', SA: '08', WA: '08', NT: '08' };

const FIRST = [
  'Olivia', 'Liam', 'Mia', 'Noah', 'Isla', 'Jack', 'Zoe', 'Lucas', 'Ella', 'Ethan', 'Amelia', 'Oliver', 'Ruby', 'Leo',
  'Aanya', 'Wei', 'Mohammed', 'Sofia', 'Kai', 'Nikhil', 'Hana', 'Tariq', 'Lena', 'Mateo', 'Freya', 'Arjun', 'Matilda', 'Hamish',
];
const LAST = [
  'Anderson', 'Barker', 'Chen', 'Davies', 'Ellis', 'Fitzpatrick', 'Gupta', 'Hughes', 'Ivanova', 'Jones', 'Kowalczyk', 'Lam',
  'Mitchell', 'Nguyen', "O'Connor", 'Papadopoulos', 'Quinn', 'Rahman', 'Singh', 'Taylor', 'Ueda', 'Vu', 'Walsh', 'Young', 'Zhang',
];

const NAME_PREFIX = [
  'Bluewren', 'Ironbark', 'Saltbush', 'Redgum', 'Kestrel', 'Wattlebird', 'Banksia', 'Coolabah', 'Brolga', 'Lyrebird',
  'Quandong', 'Paperbark', 'Tallowwood', 'Spinifex', 'Boronia', 'Waratah', 'Jacaranda', 'Grevillea', 'Yellowbox', 'Riverbend',
];

const INDUSTRY_NOUNS: Record<string, string[]> = {
  'Education & Training': ['Learning', 'Tutoring', 'Training Academy', 'College'],
  'Healthcare & Allied Health': ['Physio', 'Health', 'Dental', 'Allied Health'],
  'Real Estate': ['Realty', 'Property Group', 'Estate Agents'],
  'Beauty & Wellness': ['Beauty', 'Day Spa', 'Wellness'],
  'Professional Services': ['Consulting', 'Advisory', 'Accounting', 'Legal'],
  'IT & Technology': ['Digital', 'Software', 'IT Solutions', 'Systems'],
  'Transport & Logistics': ['Freight', 'Logistics', 'Transport'],
  Agriculture: ['Farms', 'Pastoral Co', 'Orchards', 'Agriculture'],
  Construction: ['Building Group', 'Constructions', 'Builders'],
  'Trades (Plumbing/Electrical)': ['Plumbing', 'Electrical', 'Trade Services'],
  Manufacturing: ['Manufacturing', 'Fabrication', 'Industries'],
  Retail: ['Homewares', 'Outfitters', 'Retail', 'Supplies'],
  'Events & Entertainment': ['Events', 'Productions', 'Entertainment'],
};

const STREETS = ['Acacia', 'Bridge', 'Church', 'Commercial', 'Enterprise', 'Gateway', 'George', 'High', 'King', 'Market', 'Park', 'Queen', 'Railway', 'Station', 'Victoria'];
const STREET_TYPES = ['Street', 'Road', 'Avenue', 'Drive', 'Parade', 'Lane'];

/** Premium as a share of annual revenue, before a ±40% spread. */
const PREMIUM_RATE: Record<Cover, number> = {
  'Professional Indemnity': 0.006,
  'Public & Products Liability': 0.003,
  'General Property': 0.004,
};

/** Why leads are lost, weighted by the stage they were lost at. */
const LOST_REASON_WEIGHTS: Record<OpenStage, [string, number][]> = {
  Cold: [['No response', 6], ['Not a fit', 2], ['Already covered', 2]],
  'Outbound Sent': [['No response', 4], ['Already covered', 3], ['Not a fit', 2], ['Went with another broker', 1]],
  'Quote Sent': [['Price', 5], ['Went with another broker', 4], ['No response', 1]],
};

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function generateSampleLeads({ count = 120, asOf = new Date(), seed = 2026 }: SampleOptions = {}): Lead[] {
  const r = rng(seed);
  const usedNames = new Set<string>();
  const drafts: (Omit<Lead, 'id'> & { createdAgo: number })[] = [];

  while (drafts.length < count) {
    const state = r.weighted(STATES);
    const city = r.pick(CITIES[state]);
    const industry = r.pick(INDUSTRIES);
    const soleTrader = r.next() < 0.35;
    const contactFirst = r.pick(FIRST);
    const contactLast = r.pick(LAST);
    const contactName = `${contactFirst} ${contactLast}`;
    const clientName = soleTrader ? contactName : `${r.pick(NAME_PREFIX)} ${r.pick(INDUSTRY_NOUNS[industry])} Pty Ltd`;
    if (usedNames.has(clientName)) continue;
    usedNames.add(clientName);

    const annualRevenue = Math.round((soleTrader ? r.logUniform(60_000, 450_000) : r.logUniform(300_000, 25_000_000)) / 1000) * 1000;
    const employees = soleTrader ? r.int(1, 3) : Math.max(2, Math.round(annualRevenue / r.int(120_000, 250_000)));
    const domain = soleTrader ? 'mail.example.com' : `${slug(clientName.replace(/ Pty Ltd$/, ''))}.example.com`;

    // Stage mix: about 28% signed and 27% lost; open leads split evenly between the other three stages.
    const roll = r.next();
    const status: Stage = roll < 0.28 ? 'Signed' : roll < 0.55 ? 'Lost' : r.pick(['Cold', 'Outbound Sent', 'Quote Sent'] as const);
    let lostFrom: OpenStage | null = null;
    let lostReason: string | null = null;

    // Days ago each date falls, counted back from asOf.
    let statusAgo: number;
    let createdAgo: number;
    let signedAgo: number | null = null;
    if (status === 'Signed') {
      signedAgo = r.int(0, 330);
      statusAgo = signedAgo;
      createdAgo = signedAgo + r.int(14, 110);
    } else if (status === 'Lost') {
      // Lost at any point in the year; quotes lose on price or to a competitor, early leads go quiet.
      lostFrom = r.weighted<OpenStage>([['Cold', 3], ['Outbound Sent', 3], ['Quote Sent', 4]]);
      lostReason = r.weighted(LOST_REASON_WEIGHTS[lostFrom]);
      statusAgo = r.int(0, 330);
      createdAgo = statusAgo + (lostFrom === 'Cold' ? r.int(31, 60) : lostFrom === 'Outbound Sent' ? r.int(14, 75) : r.int(21, 110));
    } else {
      // Most open leads are within their follow-up limit; about one in six is overdue.
      const limit = STALE_AFTER_DAYS[status];
      statusAgo = r.next() < 0.84 ? r.int(0, limit) : r.int(limit + 1, limit + 35);
      // Leads further along were usually first contacted weeks or months before their last move.
      createdAgo = statusAgo + (status === 'Cold' ? 0 : status === 'Outbound Sent' ? r.int(3, 90) : r.int(14, 150));
    }

    let insuranceType: Cover | null = null;
    let premium: number | null = null;
    if (status === 'Quote Sent' || status === 'Signed' || lostFrom === 'Quote Sent') {
      // Usually a cover that suits the industry; sometimes any of the three.
      insuranceType = r.next() < 0.8 ? r.pick(typicalCovers(industry)) : r.pick(INSURANCE_TYPES);
      const raw = annualRevenue * PREMIUM_RATE[insuranceType] * (0.6 + r.next() * 0.8);
      premium = Math.min(40_000, Math.max(600, Math.round(raw / 10) * 10));
    }

    drafts.push({
      createdAgo,
      clientName,
      entityType: soleTrader ? 'Sole Trader' : 'Pty Ltd',
      contactName,
      contactEmail: `${slug(contactFirst)}.${slug(contactLast)}@${domain}`,
      contactPhone: `(${AREA_CODE[state]}) 5550 ${String(r.int(0, 9999)).padStart(4, '0')}`,
      address: `${r.int(1, 480)} ${r.pick(STREETS)} ${r.pick(STREET_TYPES)}`,
      city,
      state,
      industry,
      annualRevenue,
      employees,
      broker: r.pick(SAMPLE_BROKERS),
      status,
      createdDate: addDays(asOf, -createdAgo),
      statusChangedDate: addDays(asOf, -statusAgo),
      signedDate: signedAgo == null ? null : addDays(asOf, -signedAgo),
      insuranceType,
      premium,
      ...(status === 'Lost' ? { lostFrom, lostReason } : {}),
    });
  }

  // IDs follow creation order, oldest first, like a real CRM.
  return drafts
    .sort((a, b) => b.createdAgo - a.createdAgo)
    .map(({ createdAgo: _createdAgo, ...lead }, i) => ({ id: `LD-${String(i + 1).padStart(4, '0')}`, ...lead }));
}
