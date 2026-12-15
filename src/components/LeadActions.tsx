import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useStore } from '../store';
import { INSURANCE_TYPES, LOST_REASONS, isOpenStage, type Lead, type Stage } from '../types';
import { money } from '../lib/format';
import { LeadDrawer } from './LeadDrawer';
import { Modal, StageBadge } from './ui';

interface LeadActions {
  openLead: (id: string) => void;
  /** Move a lead, asking for policy details first when moving to Quote Sent or Signed, and for a reason when it's lost. */
  requestMove: (lead: Lead, to: Stage) => void;
}

const Ctx = createContext<LeadActions | null>(null);

export function LeadActionsProvider({ children }: { children: ReactNode }) {
  const { leads, dispatch } = useStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ lead: Lead; to: Stage } | null>(null);

  const requestMove = useCallback(
    (lead: Lead, to: Stage) => {
      if (lead.status === to) return;
      // Only open leads can be lost.
      if (to === 'Lost' && !isOpenStage(lead.status)) return;
      if (to === 'Quote Sent' || to === 'Signed' || to === 'Lost') setPending({ lead, to });
      else dispatch({ type: 'move', id: lead.id, status: to });
    },
    [dispatch],
  );

  const openLead = useCallback((id: string) => setOpenId(id), []);
  const lead = openId ? leads.find((l) => l.id === openId) : undefined;

  return (
    <Ctx.Provider value={{ openLead, requestMove }}>
      {children}
      {lead && <LeadDrawer lead={lead} onClose={() => setOpenId(null)} />}
      {pending?.to === 'Lost' && (
        <LostDialog
          lead={pending.lead}
          onCancel={() => setPending(null)}
          onConfirm={(lostReason) => {
            dispatch({ type: 'move', id: pending.lead.id, status: 'Lost', lostReason });
            setPending(null);
          }}
        />
      )}
      {pending && pending.to !== 'Lost' && (
        <PolicyDialog
          lead={pending.lead}
          to={pending.to}
          onCancel={() => setPending(null)}
          onConfirm={(insuranceType, premium) => {
            dispatch({ type: 'move', id: pending.lead.id, status: pending.to, insuranceType, premium });
            setPending(null);
          }}
        />
      )}
    </Ctx.Provider>
  );
}

export function useLeadActions() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useLeadActions must be used inside LeadActionsProvider');
  return ctx;
}

function PolicyDialog({
  lead,
  to,
  onCancel,
  onConfirm,
}: {
  lead: Lead;
  to: Stage;
  onCancel: () => void;
  onConfirm: (insuranceType: string, premium: number) => void;
}) {
  const [type, setType] = useState(lead.insuranceType ?? '');
  const [premium, setPremium] = useState(lead.premium != null ? String(lead.premium) : '');
  const value = Number(premium.replace(/[^\d.]/g, ''));
  const valid = type !== '' && value > 0;
  const signing = to === 'Signed';

  return (
    <Modal title={signing ? 'Mark as signed' : 'Record the quote'} onClose={onCancel}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onConfirm(type, value);
        }}
      >
        <div className="flex items-center gap-2 text-sm text-muted">
          <span className="font-medium text-ink">{lead.clientName}</span>
          <StageBadge stage={lead.status} />
          <span>→</span>
          <StageBadge stage={to} />
        </div>
        <div>
          <label className="label" htmlFor="policy-type">Insurance type</label>
          <select id="policy-type" className="field" value={type} onChange={(e) => setType(e.target.value)} required>
            <option value="">Select a type…</option>
            {INSURANCE_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="policy-premium">{signing ? 'Bound annual premium (AUD)' : 'Quoted annual premium (AUD)'}</label>
          <input
            id="policy-premium"
            className="field"
            inputMode="decimal"
            placeholder="e.g. 4500"
            value={premium}
            onChange={(e) => setPremium(e.target.value)}
            autoFocus
            required
          />
          {signing && lead.status === 'Quote Sent' && lead.premium != null && (
            <p className="mt-1 text-xs text-muted">Quoted at {money(lead.premium)}. Change it if the bound premium differs.</p>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!valid}>
            {signing ? 'Mark as signed' : 'Save quote'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LostDialog({ lead, onCancel, onConfirm }: { lead: Lead; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title="Mark as lost" onClose={onCancel}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason) onConfirm(reason);
        }}
      >
        <div className="flex items-center gap-2 text-sm text-muted">
          <span className="font-medium text-ink">{lead.clientName}</span>
          <StageBadge stage={lead.status} />
          <span>→</span>
          <StageBadge stage="Lost" />
        </div>
        <fieldset>
          <legend className="label">Why was it lost?</legend>
          <div className="mt-1 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {LOST_REASONS.map((r) => (
              <label
                key={r}
                className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition ${
                  reason === r ? 'border-lost/40 bg-lost-50 font-medium text-lost' : 'border-line hover:bg-canvas'
                }`}
              >
                <input type="radio" name="lost-reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="accent-current" />
                {r}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-xs text-muted">Lost leads leave the pipeline but stay in the data. Move one back to any stage to reopen it.</p>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!reason}>Mark as lost</button>
        </div>
      </form>
    </Modal>
  );
}
