/** The stages a lead moves through in order, from first contact to a bound policy. */
export const PIPELINE_STAGES = ['Cold', 'Outbound Sent', 'Quote Sent', 'Signed'] as const;
/** Every status a lead can have. Lost sits outside the order: a lead can be lost from any open stage. */
export const STAGES = [...PIPELINE_STAGES, 'Lost'] as const;
export type Stage = (typeof STAGES)[number];
/** Stages where the lead is still being worked. */
export const OPEN_STAGES = ['Cold', 'Outbound Sent', 'Quote Sent'] as const;
export type OpenStage = (typeof OPEN_STAGES)[number];
export const isOpenStage = (s: Stage): s is OpenStage => (OPEN_STAGES as readonly Stage[]).includes(s);

export const LOST_REASONS = ['No response', 'Price', 'Went with another broker', 'Already covered', 'Not a fit'] as const;

export const INSURANCE_TYPES = [
  'Professional Indemnity',
  'Public & Products Liability',
  'General Property',
] as const;

export interface Activity {
  id: string;
  date: string; // ISO timestamp
  kind: 'note' | 'status' | 'broker' | 'created';
  text: string;
}

export interface Lead {
  id: string;
  clientName: string;
  entityType: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  address: string;
  city: string;
  state: string;
  industry: string;
  annualRevenue: number;
  employees: number;
  broker: string;
  status: Stage;
  createdDate: string; // YYYY-MM-DD
  statusChangedDate: string; // YYYY-MM-DD
  signedDate: string | null;
  insuranceType: string | null;
  premium: number | null; // quoted premium for Quote Sent, bound premium for Signed
  /** Lost leads only: the stage the lead was in when it was lost (null if unknown, e.g. an imported file). */
  lostFrom?: OpenStage | null;
  /** Lost leads only: why the lead was lost. */
  lostReason?: string | null;
  activity?: Activity[];
}

/** "all" = management view; otherwise a broker's name. */
export type Viewer = 'all' | string;

/**
 * How long a lead can sit in a stage before it needs a follow-up.
 * Open quotes go stale fastest, because that is where premium is most at risk.
 */
export const STALE_AFTER_DAYS: Record<OpenStage, number> = {
  Cold: 30,
  'Outbound Sent': 21,
  'Quote Sent': 14,
};
