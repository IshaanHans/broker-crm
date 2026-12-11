export const STAGES = ['Cold', 'Outbound Sent', 'Quote Sent', 'Signed'] as const;
export type Stage = (typeof STAGES)[number];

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
  activity?: Activity[];
}

/** "all" = management view; otherwise a broker's name. */
export type Viewer = 'all' | string;
