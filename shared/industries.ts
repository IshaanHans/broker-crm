import { INSURANCE_TYPES } from './types';

export type Cover = (typeof INSURANCE_TYPES)[number];

const PI: Cover = 'Professional Indemnity';
const PPL: Cover = 'Public & Products Liability';
const GP: Cover = 'General Property';

/** Typical covers for each industry in the data. */
export const INDUSTRY_COVERS: Record<string, Cover[]> = {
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

export const INDUSTRIES = Object.keys(INDUSTRY_COVERS);

/** Fallback for industries typed into the New lead form that aren't in the map above. */
function coversByKeyword(industry: string): Cover[] {
  const s = industry.toLowerCase();
  if (/(professional|consult|it\b|tech|software|account|legal|financ)/.test(s)) return [PI];
  if (/(health|medical|education|training|real estate)/.test(s)) return [PI, PPL];
  return [PPL, GP];
}

export function typicalCovers(industry: string): Cover[] {
  return INDUSTRY_COVERS[industry] ?? coversByKeyword(industry);
}
