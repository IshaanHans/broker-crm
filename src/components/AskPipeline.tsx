import { useEffect, useRef, useState } from 'react';
import type { Answer, BasisNoun, MetricFormat } from '../../server/ai/questions';
import type { AiAnswerResult } from '../../server/ai/service';
import { useStore } from '../store';
import { money, pct } from '../lib/format';
import { useLeadActions } from './LeadActions';
import { Icon, Panel, StageBadge } from './ui';

const EXAMPLES = [
  'Which broker has the best quote win rate?',
  'Why are we losing leads?',
  'Biggest open quotes that are overdue',
  'Bound premium by cover this year',
];

const MODEL_NAME: Record<string, string> = { 'claude-haiku-5-5': 'Claude Haiku 5.5' };

function formatValue(value: number | null, format: MetricFormat): string {
  if (value == null) return '—';
  switch (format) {
    case 'money':
      return money(value);
    case 'percent':
      return pct(value);
    case 'days':
      return `${Math.round(value)} days`;
    default:
      return value.toLocaleString('en-AU');
  }
}

const PLURAL: Record<string, string> = { policy: 'policies', 'open quote': 'open quotes', 'quoted lead': 'quoted leads', lead: 'leads' };
const basisText = (n: number, noun: BasisNoun) => (noun ? `${n} ${n === 1 ? noun : PLURAL[noun]}` : null);

type AskState = { phase: 'idle' } | { phase: 'asking'; question: string } | { phase: 'done'; question: string; result: AiAnswerResult };

/** API mode: answers questions about the pipeline. Claude reads the question; the server works out the answer. */
export function AskPipeline() {
  const { ai, viewer } = useStore();
  const [question, setQuestion] = useState('');
  const [state, setState] = useState<AskState>({ phase: 'idle' });
  const latest = useRef(0);

  // A different view means different leads, so an earlier answer no longer applies.
  useEffect(() => {
    latest.current++;
    setState({ phase: 'idle' });
  }, [viewer]);

  if (!ai) return null;

  const ask = async (text: string) => {
    const q = text.trim();
    if (q.length < 3 || state.phase === 'asking') return;
    setQuestion(q);
    const request = ++latest.current;
    setState({ phase: 'asking', question: q });
    let result: AiAnswerResult;
    try {
      result = await ai.ask(q, viewer === 'all' ? null : viewer);
    } catch (e) {
      result = { status: 'unavailable', reason: 'failed', message: e instanceof Error ? e.message : String(e) };
    }
    if (request === latest.current) setState({ phase: 'done', question: q, result });
  };

  return (
    <Panel
      title="Ask about the pipeline"
      action={<span className="rounded bg-accent/25 px-1.5 py-px text-[10px] font-semibold tracking-wide text-ink">AI</span>}
    >
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <div className="relative flex-1">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            className="field pl-9"
            value={question}
            maxLength={300}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Which broker signed the most premium this year?"
            aria-label="Question about the pipeline"
          />
        </div>
        <button className="btn btn-primary" disabled={question.trim().length < 3 || state.phase === 'asking'}>
          {state.phase === 'asking' ? 'Working it out…' : 'Ask'}
        </button>
      </form>

      {state.phase === 'idle' && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => (
            <button key={ex} className="rounded-full border border-line px-2.5 py-1 text-xs text-muted hover:border-brand hover:text-brand" onClick={() => void ask(ex)}>
              {ex}
            </button>
          ))}
        </div>
      )}

      {state.phase === 'done' && <AnswerView result={state.result} />}

      <p className="mt-3 text-xs text-muted">
        Only your question is sent to Claude, which turns it into a query. The figures are worked out on the server from the current data, the same
        way as the dashboard.
      </p>
    </Panel>
  );
}

function AnswerView({ result }: { result: AiAnswerResult }) {
  if (result.status === 'unavailable') return <p className="mt-4 rounded-lg bg-alert-50 px-3 py-2 text-sm text-alert">{result.message}</p>;
  if (result.status === 'unanswerable')
    return <p className="mt-4 rounded-lg bg-canvas px-3 py-2 text-sm text-muted">I can&rsquo;t answer that from the pipeline data. {result.reason}</p>;

  return (
    <div className="mt-4 rounded-lg border border-line p-4">
      <h3 className="font-semibold">{result.title}</h3>
      <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="How the question was read">
        {result.readAs.map((r) => (
          <li key={r} className="rounded bg-canvas px-2 py-0.5 text-xs text-muted">
            {r}
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <AnswerBody answer={result.answer} format={result.format} />
      </div>
      <p className="mt-3 text-xs text-muted">
        Question read by {MODEL_NAME[result.model] ?? result.model}
        {result.cached ? ' (saved from earlier today)' : ''}. Check the filters above match what you meant.
      </p>
    </div>
  );
}

function AnswerBody({ answer, format }: { answer: Answer; format: MetricFormat }) {
  const { openLead } = useLeadActions();

  if (answer.kind === 'value') {
    return (
      <p>
        <span className="text-3xl font-semibold tracking-tight">{formatValue(answer.value, format)}</span>
        {answer.basisNoun && <span className="ml-2 text-sm text-muted">from {basisText(answer.basis, answer.basisNoun)}</span>}
      </p>
    );
  }

  if (answer.kind === 'groups') {
    if (answer.rows.length === 0) return <p className="text-sm text-muted">No leads match.</p>;
    const max = Math.max(1, ...answer.rows.map((r) => Math.abs(r.value ?? 0)));
    return (
      <>
        <ul className="space-y-2.5">
          {answer.rows.map((r) => (
            <li key={r.label}>
              <div className="mb-1 flex justify-between gap-2 text-sm">
                <span className="truncate font-medium">{r.label}</span>
                <span className="shrink-0">
                  <span className="font-semibold">{formatValue(r.value, format)}</span>
                  {answer.basisNoun && <span className="text-muted"> · {basisText(r.basis, answer.basisNoun)}</span>}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-canvas">
                <div className="h-full rounded-full bg-brand" style={{ width: `${(Math.abs(r.value ?? 0) / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
        {answer.more > 0 && <p className="mt-2 text-xs text-muted">and {answer.more} more</p>}
      </>
    );
  }

  if (answer.leads.length === 0) return <p className="text-sm text-muted">No leads match.</p>;
  return (
    <>
      <ul className="-my-1 divide-y divide-line">
        {answer.leads.map((l) => (
          <li key={l.id}>
            <button onClick={() => openLead(l.id)} className="flex w-full items-center gap-3 py-2 text-left hover:opacity-80">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{l.clientName}</p>
                <p className={`text-xs ${l.overdue ? 'text-alert' : 'text-muted'}`}>
                  {l.broker} · {l.daysInStage} days in stage{l.overdue ? ' (overdue)' : ''}
                  {l.insuranceType ? ` · ${l.insuranceType}` : ''}
                </p>
              </div>
              {l.premium != null && <span className="text-sm font-semibold">{money(l.premium)}</span>}
              <StageBadge stage={l.status} />
            </button>
          </li>
        ))}
      </ul>
      {answer.total > answer.leads.length && (
        <p className="mt-2 text-xs text-muted">
          Showing {answer.leads.length} of {answer.total} matching leads.
        </p>
      )}
    </>
  );
}
