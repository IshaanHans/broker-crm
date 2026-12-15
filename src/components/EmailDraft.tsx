import { useEffect, useRef, useState } from 'react';
import type { AiEmailResult } from '../../server/ai/service';
import { useStore } from '../store';
import type { Lead } from '../types';
import { AiDataNote, Modal } from './ui';

const MODEL_NAME: Record<string, string> = { 'claude-haiku-5-5': 'Claude Haiku 5.5' };

type DraftState = { phase: 'writing' } | { phase: 'error'; message: string } | { phase: 'ready'; subject: string; body: string; model: string };

const fromResult = (result: AiEmailResult): DraftState =>
  result.status === 'ready'
    ? { phase: 'ready', subject: result.email.subject, body: result.email.body, model: result.model }
    : { phase: 'error', message: result.message };

/** API mode: an AI-written follow-up email the broker can edit, copy or open in their email app. */
export function EmailDraftModal({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const { ai } = useStore();
  const [state, setState] = useState<DraftState>({ phase: 'writing' });
  const [copied, setCopied] = useState(false);
  // Each draft is a paid call, so drafts are only written once per request: not in an effect
  // that React may run twice. Answers to an older request, or after closing, are ignored.
  const latest = useRef(0);
  const open = useRef(true);
  const write = async () => {
    if (!ai) return;
    const request = ++latest.current;
    setState({ phase: 'writing' });
    setCopied(false);
    let next: DraftState;
    try {
      next = fromResult(await ai.draftEmail(lead.id));
    } catch (e) {
      next = { phase: 'error', message: e instanceof Error ? e.message : String(e) };
    }
    if (open.current && request === latest.current) setState(next);
  };
  useEffect(() => {
    open.current = true;
    if (latest.current === 0) void write();
    return () => {
      open.current = false;
    };
    // Runs on open only; "Write another" asks again.
  }, []);

  const edit = (patch: Partial<{ subject: string; body: string }>) => {
    if (state.phase === 'ready') setState({ ...state, ...patch });
    setCopied(false);
  };

  const copy = async () => {
    if (state.phase !== 'ready') return;
    await navigator.clipboard.writeText(`Subject: ${state.subject}\n\n${state.body}`);
    setCopied(true);
  };

  const mailto =
    state.phase === 'ready'
      ? `mailto:${lead.contactEmail}?subject=${encodeURIComponent(state.subject)}&body=${encodeURIComponent(state.body.replace(/\n/g, '\r\n'))}`
      : undefined;

  return (
    <Modal title="Draft follow-up email" onClose={onClose} width="max-w-2xl">
      <p className="text-sm text-muted">
        To {lead.contactName} &lt;{lead.contactEmail}&gt;
      </p>
      <AiDataNote className="mt-1" sent="the lead’s business details, without names or contact details. The server adds those to the draft." />

      {state.phase === 'writing' && <p className="mt-4 rounded-lg bg-canvas px-4 py-10 text-center text-sm text-muted">Writing the draft…</p>}

      {state.phase === 'error' && <p className="mt-4 rounded-lg bg-alert-50 px-4 py-3 text-sm text-alert">{state.message}</p>}

      {state.phase === 'ready' && (
        <div className="mt-3 space-y-3">
          <label className="block">
            <span className="label">Subject</span>
            <input className="field" value={state.subject} onChange={(e) => edit({ subject: e.target.value })} />
          </label>
          <label className="block">
            <span className="label">Message</span>
            <textarea className="field h-64 resize-y leading-relaxed" value={state.body} onChange={(e) => edit({ body: e.target.value })} />
          </label>
          <p className="text-xs text-muted">
            Written by {MODEL_NAME[state.model] ?? state.model} from the lead&rsquo;s details. Names were added afterwards on the server, so none were
            sent. Check it before sending.
          </p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <button className="btn btn-ghost mr-auto" onClick={() => void write()} disabled={state.phase === 'writing'}>
          Write another
        </button>
        <button className="btn btn-ghost" onClick={() => void copy()} disabled={state.phase !== 'ready'}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        {mailto ? (
          <a className="btn btn-primary" href={mailto}>
            Open in email app
          </a>
        ) : (
          <button className="btn btn-primary" disabled>
            Open in email app
          </button>
        )}
      </div>
    </Modal>
  );
}
