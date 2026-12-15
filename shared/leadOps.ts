/**
 * The rules for changing a lead, shared by the browser and the server.
 *
 * Each function takes a lead and returns the changed lead plus the activity line to record,
 * or an error saying why the change isn't allowed. They never mutate their input, and they
 * take "today" as an argument, so the server stays the authority and the browser can apply
 * the same change straight away without waiting for it.
 */
import { INSURANCE_TYPES, isOpenStage, type Activity, type Lead, type Stage } from './types';

export interface LeadChange {
  lead: Lead;
  activity: { kind: Activity['kind']; text: string };
}

/** `change: null` means the lead is already in that state, so there is nothing to do. */
export type ChangeResult = { ok: true; change: LeadChange | null } | { ok: false; error: string };

const fail = (error: string): ChangeResult => ({ ok: false, error });

export interface MoveInput {
  status: Stage;
  /** Required (here or already on the lead) for Quote Sent and Signed. */
  insuranceType?: string | null;
  premium?: number | null;
  /** Required when moving to Lost. */
  lostReason?: string;
}

export function moveLead(lead: Lead, input: MoveInput, today: string): ChangeResult {
  const { status } = input;
  if (lead.status === status) return { ok: true, change: null };
  // A signed client who leaves is a cancellation, not a lost lead.
  if (status === 'Lost' && !isOpenStage(lead.status)) return fail(`A ${lead.status} lead can't be marked as lost.`);

  const insuranceType = input.insuranceType !== undefined ? input.insuranceType : lead.insuranceType;
  const premium = input.premium !== undefined ? input.premium : lead.premium;
  if (status === 'Quote Sent' || status === 'Signed') {
    if (!insuranceType || !(INSURANCE_TYPES as readonly string[]).includes(insuranceType)) {
      return fail(`Moving to ${status} needs an insurance type.`);
    }
    if (premium == null || !(premium > 0)) return fail(`Moving to ${status} needs a premium above zero.`);
  }

  const { lostFrom: _lostFrom, lostReason: _lostReason, ...rest } = lead;
  const base = { ...rest, statusChangedDate: today, insuranceType, premium };

  if (status === 'Lost') {
    const reason = input.lostReason?.trim();
    if (!reason) return fail('Marking a lead as lost needs a reason.');
    return {
      ok: true,
      change: {
        lead: { ...base, status, signedDate: null, lostFrom: isOpenStage(lead.status) ? lead.status : null, lostReason: reason },
        activity: { kind: 'status', text: `Marked as lost at ${lead.status}: ${reason}` },
      },
    };
  }
  return {
    ok: true,
    change: {
      lead: { ...base, status, signedDate: status === 'Signed' ? today : null },
      activity: { kind: 'status', text: lead.status === 'Lost' ? `Reopened at ${status}` : `Moved from ${lead.status} to ${status}` },
    },
  };
}

export function reassignLead(lead: Lead, broker: string): ChangeResult {
  const to = broker.trim();
  if (!to) return fail('A lead needs a broker.');
  if (lead.broker === to) return { ok: true, change: null };
  return { ok: true, change: { lead: { ...lead, broker: to }, activity: { kind: 'broker', text: `Reassigned from ${lead.broker} to ${to}` } } };
}

/** The fields a person fills in for a new lead; everything else is set here. */
export type NewLeadInput = Pick<
  Lead,
  'clientName' | 'entityType' | 'contactName' | 'contactEmail' | 'contactPhone' | 'address' | 'city' | 'state' | 'industry' | 'annualRevenue' | 'employees' | 'broker'
>;

/** New leads always start as Cold, with no policy yet. */
export function newLead(input: NewLeadInput, id: string, today: string): Lead {
  return {
    ...input,
    id,
    status: 'Cold',
    createdDate: today,
    statusChangedDate: today,
    signedDate: null,
    insuranceType: null,
    premium: null,
  };
}

/** The next free ID in the LD-0001 pattern, after the highest number already used. */
export function nextLeadId(ids: Iterable<string>): string {
  let max = 0;
  for (const id of ids) {
    const n = /^LD-(\d+)$/.exec(id)?.[1];
    if (n) max = Math.max(max, Number(n));
  }
  return `LD-${String(max + 1).padStart(4, '0')}`;
}
