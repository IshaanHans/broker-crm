import { useEffect, useState } from 'react';
import type { AiSummaryResult } from '../../server/ai/service';
import { useStore } from '../store';
import { PIPELINE_STAGES, isOpenStage, type Lead } from '../types';
import { dateLabel, money } from '../lib/format';
import { STALE_AFTER_DAYS, daysInStage, furthestStage, isStale } from '../lib/metrics';
import { REVENUE_BANDS, summariseLead, type ClientSummary, type CoverSuggestion, type SummaryFlag } from '../lib/summary';
import { EmailDraftModal } from './EmailDraft';
import { useLeadActions } from './LeadActions';
import { AiDataNote, BrokerAvatar, Icon, STAGE_STYLE, StageBadge } from './ui';

function nextStep(lead: Lead, days: number): string {
  switch (lead.status) {
    case 'Cold':
      return 'Send an introductory outbound email and log the response.';
    case 'Outbound Sent':
      return days > STALE_AFTER_DAYS['Outbound Sent']
        ? `No movement for ${days} days. Follow up by phone before this lead goes cold.`
        : 'Gather the details needed to go to market for a quote.';
    case 'Quote Sent':
      return days > STALE_AFTER_DAYS['Quote Sent']
        ? `Quote sent ${days} days ago with no decision. Chase the client this week.`
        : 'Follow up on the quote and answer any questions on cover.';
    case 'Signed':
      return 'Policy bound. Diarise the renewal and look for cross-sell opportunities.';
    case 'Lost':
      return lead.lostReason === 'Already covered' || lead.lostReason === 'Went with another broker'
        ? 'Lost to existing cover. Diarise a check-in before their current policy renews.'
        : 'No further action. Move the lead back to a stage if the client gets in touch again.';
  }
}

export function LeadDrawer({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const { brokers, reassign, addNote, today, ai, can } = useStore();
  const { requestMove } = useLeadActions();
  const [note, setNote] = useState('');
  const [drafting, setDrafting] = useState(false);
  const days = daysInStage(lead, today);
  const stale = isStale(lead, today);
  const lost = lead.status === 'Lost';
  // A lost lead shows how far it got, with no stage marked as current.
  const stageIndex = PIPELINE_STAGES.indexOf(furthestStage(lead));

  useEffect(() => {
    // While the email draft is open, Escape closes only the draft.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !drafting && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, drafting]);

  return (
    <div className="animate-fade-in fixed inset-0 z-40 flex justify-end bg-shade/40" onMouseDown={onClose}>
      <aside
        role="dialog"
        aria-label={lead.clientName}
        className="animate-slide-in thin-scroll flex h-full w-full max-w-xl flex-col overflow-y-auto bg-panel shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="eyebrow">{lead.id} · {lead.entityType}</p>
              <h2 className="mt-0.5 truncate text-xl font-semibold">{lead.clientName}</h2>
              <p className="mt-0.5 text-sm text-muted">{lead.industry} · {lead.city}, {lead.state}</p>
            </div>
            <button onClick={onClose} className="rounded p-1.5 text-muted hover:bg-canvas hover:text-ink" aria-label="Close">
              <Icon name="x" className="size-5" />
            </button>
          </div>

          {/* Stage stepper: click a stage to move the lead */}
          <ol className="mt-4 grid grid-cols-4 gap-1.5">
            {PIPELINE_STAGES.map((s, i) => {
              const done = i <= stageIndex;
              const current = i === stageIndex && !lost;
              return (
                <li key={s}>
                  <button
                    onClick={() => requestMove(lead, s)}
                    className={`w-full rounded-md px-2 py-1.5 text-xs font-medium transition ${
                      done ? `${STAGE_STYLE[s].bg} ${STAGE_STYLE[s].text} ${lost ? 'opacity-60' : ''}` : 'bg-canvas text-muted hover:bg-line/60'
                    } ${current ? 'ring-1 ring-current' : ''}`}
                    title={current ? 'Current stage' : lost ? `Reopen at ${s}` : `Move to ${s}`}
                  >
                    {s}
                  </button>
                </li>
              );
            })}
          </ol>
          {lost ? (
            <p className="mt-2 flex items-center justify-between gap-2 rounded-md bg-lost-50 px-3 py-1.5 text-xs text-lost">
              <span>
                <span className="font-semibold">Lost</span>
                {lead.lostFrom && ` at ${lead.lostFrom}`}
                {lead.lostReason && ` · ${lead.lostReason}`} · {dateLabel(lead.statusChangedDate)}
              </span>
              <span className="text-lost/80">Pick a stage to reopen</span>
            </p>
          ) : (
            isOpenStage(lead.status) && (
              <div className="mt-2 flex justify-end">
                <button onClick={() => requestMove(lead, 'Lost')} className="text-xs font-medium text-muted hover:text-lost hover:underline">
                  Mark as lost
                </button>
              </div>
            )
          )}
        </header>

        <div className="space-y-6 px-6 py-5">
          <ClientSummaryCard lead={lead} summary={summariseLead(lead, today)} />

          <div className={`flex gap-3 rounded-lg p-3 text-sm ${stale ? 'bg-alert-50 text-alert' : 'bg-brand-50 text-brand'}`}>
            <Icon name={stale ? 'alert' : 'arrow'} className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-semibold">Next step</p>
              <p className="mt-0.5 opacity-90">{nextStep(lead, days)}</p>
            </div>
          </div>

          <Section title="Contact">
            <p className="font-medium">{lead.contactName}</p>
            <a href={`mailto:${lead.contactEmail}`} className="flex items-center gap-2 text-brand hover:underline">
              <Icon name="mail" className="size-4 text-muted" /> {lead.contactEmail}
            </a>
            <a href={`tel:${lead.contactPhone.replace(/[^\d+]/g, '')}`} className="flex items-center gap-2 text-brand hover:underline">
              <Icon name="phone" className="size-4 text-muted" /> {lead.contactPhone}
            </a>
            <p className="flex items-center gap-2 text-muted">
              <Icon name="pin" className="size-4" /> {lead.address}, {lead.city} {lead.state}
            </p>
            {ai && (
              <button className="btn btn-ghost mt-1 px-2.5 py-1.5 text-xs" onClick={() => setDrafting(true)}>
                <Icon name="mail" className="size-4" /> Draft follow-up email
                <span className="rounded bg-accent/25 px-1.5 py-px text-[10px] font-semibold tracking-wide text-ink">AI</span>
              </button>
            )}
          </Section>

          <div className="grid grid-cols-2 gap-x-6 gap-y-6">
            <Section title="Business">
              <Field label="Annual revenue" value={money(lead.annualRevenue)} />
              <Field label="Employees" value={String(lead.employees)} />
            </Section>
            <Section title="Policy">
              <Field label="Insurance type" value={lead.insuranceType ?? 'Not quoted yet'} />
              <Field
                label={lead.status === 'Signed' ? 'Bound premium' : lead.status === 'Quote Sent' || lead.lostFrom === 'Quote Sent' ? 'Quoted premium' : 'Premium'}
                value={money(lead.premium)}
              />
            </Section>
            <Section title="Timeline">
              <Field label="Created" value={dateLabel(lead.createdDate)} />
              <Field label={lost ? 'Lost' : 'Stage changed'} value={dateLabel(lead.statusChangedDate)} />
              {lead.signedDate && <Field label="Signed" value={dateLabel(lead.signedDate)} />}
            </Section>
            <Section title="Status">
              <div className="flex flex-wrap items-center gap-2">
                <StageBadge stage={lead.status} />
                {stale && <span className="rounded-full bg-alert-50 px-2 py-0.5 text-xs font-medium text-alert">Needs follow-up</span>}
              </div>
              <p className="flex items-center gap-1.5 text-muted">
                <Icon name="clock" className="size-4" /> {days} days in this stage
              </p>
            </Section>
          </div>

          <Section title="Broker">
            <div className="flex items-center gap-3">
              <BrokerAvatar name={lead.broker} brokers={brokers} />
              {can.reassign ? (
                <select
                  aria-label="Assigned broker"
                  className="field max-w-60"
                  value={lead.broker}
                  onChange={(e) => reassign(lead.id, e.target.value)}
                >
                  {brokers.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              ) : (
                <span className="text-sm font-medium" title="Only a manager can reassign leads">
                  {lead.broker}
                </span>
              )}
            </div>
          </Section>

          <Section title="Notes & activity">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!note.trim()) return;
                addNote(lead.id, note.trim());
                setNote('');
              }}
            >
              <input className="field" placeholder="Add a note, e.g. Called, asked for revenue breakdown" value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn btn-primary" disabled={!note.trim()}>Add</button>
            </form>
            <p className="text-xs text-muted">
              Use fictional details only, and never record health or other sensitive information. With AI on, notes are sent to Claude with names and
              contact details removed.
            </p>
            <ul className="mt-3 space-y-3">
              {(lead.activity ?? []).map((a) => (
                <li key={a.id} className="flex gap-3">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${a.kind === 'note' ? 'bg-accent' : 'bg-brand/40'}`} />
                  <div>
                    <p className="text-ink">{a.text}</p>
                    <p className="text-xs text-muted">
                      {new Date(a.date).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    </p>
                  </div>
                </li>
              ))}
              {!lead.activity?.some((a) => a.kind === 'created') && <li className="flex gap-3">
                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-line" />
                <div>
                  <p className="text-ink">Lead imported{lead.status !== 'Cold' ? ` at ${lead.status}` : ''}</p>
                  <p className="text-xs text-muted">Created {dateLabel(lead.createdDate)}</p>
                </div>
              </li>}
            </ul>
          </Section>
        </div>
      </aside>
      {drafting && <EmailDraftModal lead={lead} onClose={() => setDrafting(false)} />}
    </div>
  );
}

const COVER_CHIP: Record<CoverSuggestion['status'], { className: string; suffix: string }> = {
  held: { className: 'border-signed/30 bg-signed-50 text-signed', suffix: 'Held' },
  quoted: { className: 'border-quote/30 bg-quote-50 text-quote', suffix: 'Quoted' },
  suggested: { className: 'border-line bg-canvas text-muted', suffix: 'Suggested' },
};

const FLAG_STYLE: Record<SummaryFlag['tone'] | 'warning', { className: string; icon: string }> = {
  positive: { className: 'text-signed', icon: 'arrow' },
  info: { className: 'text-brand', icon: 'arrow' },
  warning: { className: 'text-alert', icon: 'alert' },
};

type AiState = { phase: 'idle' | 'loading' | 'generating' } | { phase: 'result'; result: AiSummaryResult };

/** API mode: loads a saved AI summary for the lead, and generates one on request. */
function useAiSummary(lead: Lead) {
  const { ai } = useStore();
  const [state, setState] = useState<AiState>({ phase: 'idle' });
  const [showRules, setShowRules] = useState(false);

  // Any change to the lead may make the saved summary out of date, so look again.
  useEffect(() => {
    if (!ai) return;
    let current = true;
    setState({ phase: 'loading' });
    ai.saved(lead.id).then(
      (result) => current && setState({ phase: 'result', result }),
      () => current && setState({ phase: 'idle' }),
    );
    return () => {
      current = false;
    };
  }, [ai, lead]);

  const generate = async () => {
    if (!ai) return;
    setState({ phase: 'generating' });
    setShowRules(false);
    try {
      setState({ phase: 'result', result: await ai.generate(lead.id) });
    } catch (e) {
      setState({ phase: 'result', result: { status: 'unavailable', reason: 'failed', message: e instanceof Error ? e.message : String(e) } });
    }
  };
  return { enabled: !!ai, state, generate, showRules, setShowRules };
}

const MODEL_NAME: Record<string, string> = { 'claude-haiku-5-5': 'Claude Haiku 5.5' };

function ClientSummaryCard({ lead, summary }: { lead: Lead; summary: ClientSummary }) {
  const band = REVENUE_BANDS.find((b) => b.band === summary.revenueBand)!;
  const ai = useAiSummary(lead);
  const result = ai.state.phase === 'result' ? ai.state.result : null;
  const aiSummary = result?.status === 'ready' && !ai.showRules ? result : null;
  const flags = aiSummary ? aiSummary.summary.flags : summary.flags;

  return (
    <section className="rounded-lg border border-line p-4" aria-label="Client summary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="eyebrow flex items-center gap-2">
          Client summary
          {aiSummary && <span className="rounded bg-accent/25 px-1.5 py-px text-[10px] font-semibold tracking-wide text-ink normal-case">AI</span>}
        </h3>
        <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand">
          {summary.revenueBand} revenue · {band.label}
        </span>
      </div>

      <p className="mt-2 text-sm text-ink">{aiSummary ? aiSummary.summary.summary : summary.text}</p>
      {aiSummary && (
        <p className="mt-2 text-sm">
          <span className="font-medium">Suggested next step:</span> {aiSummary.summary.nextStep}
        </p>
      )}

      <div className="mt-3">
        <p className="text-xs text-muted">Covers for this industry</p>
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {summary.covers.map((c) => (
            <li key={c.cover} className={`rounded-full border px-2 py-0.5 text-xs font-medium ${COVER_CHIP[c.status].className}`}>
              {c.cover} <span className="opacity-75">· {COVER_CHIP[c.status].suffix}</span>
            </li>
          ))}
        </ul>
      </div>

      <ul className="mt-3 space-y-1">
        {flags.map((f) => (
          <li key={f.text} className={`flex items-start gap-2 text-sm font-medium ${FLAG_STYLE[f.tone].className}`}>
            <Icon name={FLAG_STYLE[f.tone].icon} className="mt-0.5 size-4 shrink-0" />
            {f.text}
          </li>
        ))}
      </ul>

      <div className="mt-3 space-y-1.5 border-t border-line pt-2 text-xs text-muted">
        {aiSummary ? (
          <p>
            Written by {MODEL_NAME[aiSummary.model] ?? aiSummary.model} from the lead&rsquo;s details, with no names or contact details sent. Check it
            before relying on it.{' '}
            <button className="font-medium text-brand hover:underline" onClick={() => ai.setShowRules(true)}>
              Show the rule-based summary
            </button>
          </p>
        ) : (
          <>
            <p>
              Generated from lead data with rules.
              {!ai.enabled && (
                <>
                  {' '}
                  The{' '}
                  <a href="https://crm.ishaanhans.dev" target="_blank" rel="noreferrer" className="font-medium text-brand hover:underline">
                    live app
                  </a>{' '}
                  uses the Claude API here.
                </>
              )}
            </p>
            {ai.enabled && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {result?.status === 'ready' ? (
                  <button className="font-medium text-brand hover:underline" onClick={() => ai.setShowRules(false)}>
                    Show the AI summary
                  </button>
                ) : (
                  <button
                    className="btn btn-ghost px-2.5 py-1 text-xs"
                    onClick={() => void ai.generate()}
                    disabled={ai.state.phase === 'generating' || ai.state.phase === 'loading'}
                  >
                    {ai.state.phase === 'generating' ? 'Writing the summary…' : 'Generate AI summary'}
                  </button>
                )}
                {result?.status === 'unavailable' && <span className="text-alert">{result.message}</span>}
              </div>
            )}
          </>
        )}
        {ai.enabled && <AiDataNote sent="the lead’s business details and notes, with names and contact details removed." />}
      </div>
    </section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="eyebrow mb-2">{title}</h3>
      <div className="space-y-1.5 text-sm">{children}</div>
    </section>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}
