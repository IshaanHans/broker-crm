import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useStore } from '../store';
import { brokerStats, daysInStage, funnel, groupSigned, isStale, monthly, summarise } from '../lib/metrics';
import { money, moneyShort, pct } from '../lib/format';
import { navigate } from '../lib/router';
import { AskPipeline } from '../components/AskPipeline';
import { useLeadActions } from '../components/LeadActions';
import { BrokerAvatar, Empty, Kpi, Panel, STAGE_STYLE, StageBadge } from '../components/ui';

export function Dashboard() {
  const { visibleLeads: leads, leads: allLeads, viewer, brokers, today } = useStore();
  const { openLead } = useLeadActions();
  const s = summarise(leads, today);
  // Bars narrower than this can't fit the "X here now" label, so it goes beside the bar instead.
  const LABEL_INSIDE_MIN_WIDTH = 35;
  const f = funnel(leads).map((row) => {
    const width = s.total ? Math.max(4, (row.reached / s.total) * 100) : 0;
    return { ...row, width, labelInside: width >= LABEL_INSIDE_MIN_WIDTH };
  });
  const months = monthly(leads);
  const firstYear = months[0]?.month.slice(0, 4);
  const lastYear = months[months.length - 1]?.month.slice(0, 4);
  const monthsSub = !firstYear ? 'By month' : firstYear === lastYear ? `By month, ${firstYear}` : `By month, ${firstYear}–${lastYear}`;
  const team = brokerStats(allLeads, today);
  const byType = groupSigned(leads.filter((l) => l.status === 'Signed'), 'insuranceType');
  const byIndustry = groupSigned(leads, 'industry').slice(0, 6);
  const followUps = leads
    .filter((l) => isStale(l, today))
    .map((l) => ({ lead: l, days: daysInStage(l, today) }))
    .sort((a, b) => (a.lead.status === 'Quote Sent' ? -1 : 0) - (b.lead.status === 'Quote Sent' ? -1 : 0) || b.days - a.days)
    .slice(0, 6);
  const isManager = viewer === 'all';
  const maxType = Math.max(1, ...byType.map((t) => t.premium));
  const maxIndustry = Math.max(1, ...byIndustry.map((t) => t.leads));

  return (
    <div className="space-y-5">
      <PageHeader
        title={isManager ? 'Team overview' : `${viewer.split(' ')[0]}'s overview`}
        sub={isManager ? `All ${brokers.length} brokers · ${s.total} leads` : `Your ${s.total} leads`}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Total leads" value={String(s.total)} sub={`${s.byStage.Cold} cold, ${s.byStage['Outbound Sent'] + s.byStage['Quote Sent']} in progress${s.lost ? `, ${s.lost} lost` : ''}`} />
        <Kpi label="Signed" value={String(s.signed)} sub={`${pct(s.conversionRate)} of all leads`} />
        <Kpi label="Bound premium" value={moneyShort(s.boundPremium)} sub={`Avg ${money(s.avgPremium)} per policy`} />
        <Kpi label="Open quotes" value={moneyShort(s.openPipeline)} sub={`${s.byStage['Quote Sent']} quotes awaiting a decision`} />
        <Kpi label="Avg days to sign" value={s.avgDaysToSign == null ? '—' : String(Math.round(s.avgDaysToSign))} sub={`Quote win rate ${pct(s.quoteWinRate)}`} />
        <Kpi
          label="Needs follow-up"
          value={String(s.stale)}
          tone={s.stale ? 'alert' : 'default'}
          sub={`${s.stale} of ${s.open} open leads overdue →`}
          onClick={() => navigate('/leads', { followup: '1' })}
        />
      </div>

      <AskPipeline />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Panel title="Pipeline funnel" className="lg:col-span-2" action={<span className="text-xs text-muted">Leads reaching each stage</span>}>
          <div className="space-y-3">
            {f.map((row) => (
              <button key={row.stage} onClick={() => navigate('/leads', { stage: row.stage })} className="group block w-full text-left">
                <div className="mb-1 flex items-baseline justify-between text-sm">
                  <span className="font-medium">{row.stage}</span>
                  <span className="text-muted">
                    <span className="font-semibold text-ink">{row.reached}</span>
                    {row.fromPrevious != null && <span className="ml-2 text-xs">{pct(row.fromPrevious)} of previous</span>}
                  </span>
                </div>
                <div className="flex h-7 items-center overflow-hidden rounded-md bg-canvas">
                  <div
                    className="flex h-full shrink-0 items-center rounded-md px-2 text-xs font-medium text-panel transition-all group-hover:brightness-110"
                    style={{ width: `${row.width}%`, background: STAGE_STYLE[row.stage].bar }}
                  >
                    {row.current > 0 && row.labelInside && <span className="whitespace-nowrap">{row.current} here now</span>}
                  </div>
                  {row.current > 0 && !row.labelInside && (
                    <span className="whitespace-nowrap px-2 text-xs font-medium text-ink">{row.current} here now</span>
                  )}
                </div>
                {row.lost > 0 && <p className="mt-0.5 text-right text-xs text-lost">{row.lost} lost at this stage</p>}
              </button>
            ))}
          </div>
        </Panel>

        <Panel title="Leads created vs signed" className="lg:col-span-3" action={<span className="text-xs text-muted">{monthsSub}</span>}>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={months} barGap={2} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-line)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--color-muted)' }} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--color-muted)' }} />
                <Tooltip
                  cursor={{ fill: 'var(--color-brand)', fillOpacity: 0.06 }}
                  contentStyle={{ borderRadius: 8, border: '1px solid var(--color-line)', background: 'var(--color-panel)', color: 'var(--color-ink)', fontSize: 12 }}
                  formatter={(v: number, name: string, item) =>
                    name === 'Signed' ? [`${v} (${moneyShort(item.payload.premium)} bound)`, name] : [v, name]
                  }
                />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="created" name="Created" fill="var(--color-chart-created)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="signed" name="Signed" fill="var(--color-signed)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      {isManager && (
        <Panel
          title="Broker performance"
          action={
            <button className="text-xs font-medium text-brand hover:underline" onClick={() => navigate('/brokers')}>
              Details →
            </button>
          }
        >
          <div className="-mx-4 -my-4 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="px-4 py-2.5 font-medium">Broker</th>
                  <th className="px-3 py-2.5 text-right font-medium">Leads</th>
                  <th className="px-3 py-2.5 text-right font-medium">Signed</th>
                  <th className="px-3 py-2.5 text-right font-medium">Conversion</th>
                  <th className="px-3 py-2.5 font-medium">Bound premium</th>
                  <th className="px-3 py-2.5 text-right font-medium">Open quotes</th>
                  <th className="px-3 py-2.5 text-right font-medium">Avg days to sign</th>
                  <th className="px-4 py-2.5 text-right font-medium">Follow-ups</th>
                </tr>
              </thead>
              <tbody>
                {team.map((b) => (
                  <tr key={b.broker} className="cursor-pointer border-b border-line last:border-0 hover:bg-canvas" onClick={() => navigate('/leads', { broker: b.broker })}>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2.5 font-medium">
                        <BrokerAvatar name={b.broker} brokers={brokers} size="sm" /> {b.broker}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">{b.total}</td>
                    <td className="px-3 py-2.5 text-right">{b.signed}</td>
                    <td className="px-3 py-2.5 text-right">{pct(b.conversionRate)}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-28 overflow-hidden rounded-full bg-canvas">
                          <div className="h-full rounded-full bg-signed" style={{ width: `${(b.boundPremium / Math.max(1, team[0].boundPremium)) * 100}%` }} />
                        </div>
                        <span className="font-medium">{moneyShort(b.boundPremium)}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">{moneyShort(b.openPipeline)}</td>
                    <td className="px-3 py-2.5 text-right">{b.avgDaysToSign == null ? '—' : Math.round(b.avgDaysToSign)}</td>
                    <td className={`px-4 py-2.5 text-right font-medium ${b.stale ? 'text-alert' : 'text-muted'}`}>{b.stale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Panel
          title="Follow up first"
          action={
            <button className="text-xs font-medium text-brand hover:underline" onClick={() => navigate('/leads', { followup: '1' })}>
              All {s.stale} →
            </button>
          }
        >
          {followUps.length === 0 ? (
            <Empty>Nothing overdue. Nice work.</Empty>
          ) : (
            <ul className="-my-1 divide-y divide-line">
              {followUps.map(({ lead, days }) => (
                <li key={lead.id}>
                  <button onClick={() => openLead(lead.id)} className="flex w-full items-center gap-3 py-2.5 text-left hover:opacity-80">
                    <BrokerAvatar name={lead.broker} brokers={brokers} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{lead.clientName}</p>
                      <p className="text-xs text-alert">
                        {days} days in stage
                        {lead.premium != null && lead.status === 'Quote Sent' ? ` · ${moneyShort(lead.premium)} at risk` : ''}
                      </p>
                    </div>
                    <StageBadge stage={lead.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Bound premium by cover">
          {byType.length === 0 ? (
            <Empty>No signed policies yet.</Empty>
          ) : (
            <ul className="space-y-4">
              {byType.map((t) => (
                <li key={t.name}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="font-medium">{t.name}</span>
                    <span className="font-semibold">{moneyShort(t.premium)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-canvas">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${(t.premium / maxType) * 100}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-muted">{t.signed} {t.signed === 1 ? 'policy' : 'policies'} · avg {money(t.premium / t.signed)}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Top industries">
          <ul className="space-y-3">
            {byIndustry.map((g) => (
              <li key={g.name}>
                <div className="mb-1 flex justify-between gap-2 text-sm">
                  <span className="truncate font-medium">{g.name}</span>
                  <span className="shrink-0 text-muted">
                    {g.signed}/{g.leads} signed · <span className="font-medium text-ink">{moneyShort(g.premium)}</span>
                  </span>
                </div>
                <div className="flex h-2 overflow-hidden rounded-full bg-canvas">
                  <div className="h-full bg-signed" style={{ width: `${(g.signed / maxIndustry) * 100}%` }} />
                  <div className="h-full bg-brand/25" style={{ width: `${((g.leads - g.signed) / maxIndustry) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
