import { useStore } from '../store';
import { STAGES } from '../types';
import { brokerStats } from '../lib/metrics';
import { money, moneyShort, pct } from '../lib/format';
import { navigate } from '../lib/router';
import { BrokerAvatar, STAGE_STYLE } from '../components/ui';
import { PageHeader } from './Dashboard';

export function Brokers() {
  const { leads, brokers, viewer, dispatch, today } = useStore();
  const stats = brokerStats(leads, today);
  const teamConversion = leads.length ? leads.filter((l) => l.status === 'Signed').length / leads.length : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Brokers"
        sub={`Ranked by bound premium · team conversion ${pct(teamConversion)}`}
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {stats.map((b, rank) => {
          const isMe = viewer === b.broker;
          return (
            <article key={b.broker} className={`card flex flex-col p-5 ${isMe ? 'ring-2 ring-brand/40' : ''}`}>
              <header className="flex items-center gap-3">
                <BrokerAvatar name={b.broker} brokers={brokers} size="lg" />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-semibold">{b.broker}{isMe && <span className="ml-2 text-xs font-medium text-brand">You</span>}</h2>
                  <p className="text-xs text-muted">#{rank + 1} by bound premium · {b.total} leads</p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-semibold">{moneyShort(b.boundPremium)}</p>
                  <p className="text-xs text-muted">bound</p>
                </div>
              </header>

              {/* Stage mix */}
              <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-canvas" aria-label="Leads by stage">
                {STAGES.map((s) => (
                  <div key={s} title={`${s}: ${b.byStage[s]}`} style={{ width: `${(b.byStage[s] / Math.max(1, b.total)) * 100}%`, background: STAGE_STYLE[s].bar }} />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                {STAGES.map((s) => (
                  <span key={s} className="flex items-center gap-1">
                    <span className={`size-1.5 rounded-full ${STAGE_STYLE[s].dot}`} />
                    {s} {b.byStage[s]}
                  </span>
                ))}
              </div>

              <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-line pt-4 text-sm">
                <Stat label="Conversion" value={pct(b.conversionRate)} hint={b.conversionRate >= teamConversion ? 'above team' : 'below team'} good={b.conversionRate >= teamConversion} />
                <Stat label="Open quotes" value={moneyShort(b.openPipeline)} hint={`${b.byStage['Quote Sent']} quotes`} />
                <Stat label="Avg premium" value={b.avgPremium == null ? '—' : moneyShort(b.avgPremium)} />
                <Stat label="Days to sign" value={b.avgDaysToSign == null ? '—' : String(Math.round(b.avgDaysToSign))} />
                <Stat label="Quote win rate" value={pct(b.quoteWinRate)} />
                <Stat label="Follow-ups" value={String(b.stale)} alert={b.stale > 0} />
              </dl>

              <div className="mt-4 flex gap-2 border-t border-line pt-4">
                <button className="btn btn-ghost flex-1 justify-center" onClick={() => navigate('/leads', { broker: b.broker })}>
                  View leads
                </button>
                <button
                  className="btn btn-ghost flex-1 justify-center"
                  onClick={() => {
                    dispatch({ type: 'viewer', viewer: b.broker });
                    navigate('/pipeline');
                  }}
                  title={`Switch to ${b.broker}'s view`}
                >
                  Their pipeline
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <p className="text-xs text-muted">
        Conversion = signed ÷ all leads. Quote win rate = signed ÷ every lead that got a quote (signed, open quotes and quotes lost). Open quotes = quoted premium not yet signed. Bound premium total {money(stats.reduce((s, b) => s + b.boundPremium, 0))}.
      </p>
    </div>
  );
}

function Stat({ label, value, hint, good, alert }: { label: string; value: string; hint?: string; good?: boolean; alert?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`font-semibold ${alert ? 'text-alert' : ''}`}>{value}</dd>
      {hint && <dd className={`text-[11px] ${good === undefined ? 'text-muted' : good ? 'text-signed' : 'text-alert'}`}>{hint}</dd>}
    </div>
  );
}
