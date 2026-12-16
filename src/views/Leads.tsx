import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { INSURANCE_TYPES, STAGES, type Lead } from '../types';
import { daysInStage, isStale, toISODate } from '../lib/metrics';
import { dateLabel, money, moneyShort } from '../lib/format';
import { navigate, type Route } from '../lib/router';
import { useLeadActions } from '../components/LeadActions';
import { BrokerAvatar, Empty, Icon, Modal, StageBadge } from '../components/ui';
import { PageHeader } from './Dashboard';
import { leadsToCsv, parseLeadsCsv, readLeadsFile, type CsvImportResult } from '../../shared/csv';

type SortKey = 'clientName' | 'industry' | 'state' | 'broker' | 'status' | 'premium' | 'createdDate' | 'days';

export function Leads({ route }: { route: Route }) {
  const { visibleLeads, viewer, brokers, today, can } = useStore();
  const { openLead } = useLeadActions();
  const p = route.params;
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'createdDate', dir: -1 });

  // Filters live in the URL so dashboard links can deep-link into a filtered list.
  const filters = {
    stage: p.get('stage') ?? '',
    broker: p.get('broker') ?? '',
    state: p.get('state') ?? '',
    industry: p.get('industry') ?? '',
    insurance: p.get('insurance') ?? '',
    followup: p.get('followup') === '1',
  };
  const setFilter = (key: string, value: string) => {
    const next = Object.fromEntries([...p.entries()].filter(([k]) => k !== key));
    if (value) next[key] = value;
    navigate('/leads', next);
  };

  useEffect(() => setQuery(''), [viewer]);

  const options = useMemo(
    () => ({
      states: [...new Set(visibleLeads.map((l) => l.state))].sort(),
      industries: [...new Set(visibleLeads.map((l) => l.industry))].sort(),
    }),
    [visibleLeads],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = visibleLeads.filter(
      (l) =>
        (!filters.stage || l.status === filters.stage) &&
        (!filters.broker || l.broker === filters.broker) &&
        (!filters.state || l.state === filters.state) &&
        (!filters.industry || l.industry === filters.industry) &&
        (!filters.insurance || l.insuranceType === filters.insurance) &&
        (!filters.followup || isStale(l, today)) &&
        (!q || [l.clientName, l.contactName, l.contactEmail, l.id, l.city].some((v) => v.toLowerCase().includes(q))),
    );
    const value = (l: Lead): string | number =>
      sort.key === 'days' ? daysInStage(l, today) : sort.key === 'status' ? STAGES.indexOf(l.status) : sort.key === 'premium' ? l.premium ?? -1 : l[sort.key];
    return filtered.sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
    });
  }, [visibleLeads, query, filters.stage, filters.broker, filters.state, filters.industry, filters.insurance, filters.followup, sort, today]);

  const activeFilters = [filters.stage, filters.broker, filters.state, filters.industry, filters.insurance, filters.followup ? '1' : ''].filter(Boolean).length;
  const totalPremium = rows.filter((l) => l.status === 'Signed').reduce((s, l) => s + (l.premium ?? 0), 0);

  const header = (key: SortKey, label: string, align: 'left' | 'right' = 'left') => (
    <th className={`px-3 py-2.5 font-medium ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button
        className={`inline-flex items-center gap-1 hover:text-ink ${sort.key === key ? 'text-ink' : ''}`}
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'clientName' ? 1 : -1 }))}
      >
        {label}
        {sort.key === key && <span aria-hidden>{sort.dir === 1 ? '↑' : '↓'}</span>}
      </button>
    </th>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Leads"
        sub={`${rows.length} of ${visibleLeads.length} leads${totalPremium ? ` · ${money(totalPremium)} bound` : ''}`}
        actions={
          <>
            <button className="btn btn-ghost" onClick={() => exportCsv(rows)}>
              <Icon name="download" /> Export CSV
            </button>
            {can.importLeads && (
              <button className="btn btn-ghost" onClick={() => setImporting(true)}>
                <Icon name="upload" /> Import
              </button>
            )}
            <button className="btn btn-primary" onClick={() => setAdding(true)}>
              <Icon name="plus" /> New lead
            </button>
          </>
        }
      />

      <div className="card flex flex-wrap items-center gap-2 p-3">
        <label className="relative min-w-52 flex-1">
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" />
          <input className="field pl-8" placeholder="Search client, contact, email or ID" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <FilterSelect label="Stage" value={filters.stage} onChange={(v) => setFilter('stage', v)} options={[...STAGES]} />
        {viewer === 'all' && <FilterSelect label="Broker" value={filters.broker} onChange={(v) => setFilter('broker', v)} options={brokers} />}
        <FilterSelect label="State" value={filters.state} onChange={(v) => setFilter('state', v)} options={options.states} />
        <FilterSelect label="Industry" value={filters.industry} onChange={(v) => setFilter('industry', v)} options={options.industries} />
        <FilterSelect label="Insurance type" value={filters.insurance} onChange={(v) => setFilter('insurance', v)} options={[...INSURANCE_TYPES]} />
        <button
          className={`btn ${filters.followup ? 'border border-alert/30 bg-alert-50 text-alert' : 'btn-ghost'}`}
          onClick={() => setFilter('followup', filters.followup ? '' : '1')}
          aria-pressed={filters.followup}
        >
          <Icon name="alert" /> Needs follow-up
        </button>
        {activeFilters > 0 && (
          <button className="text-sm font-medium text-brand hover:underline" onClick={() => navigate('/leads')}>
            Clear filters
          </button>
        )}
      </div>

      <div className="card overflow-x-auto">
        {rows.length === 0 ? (
          <div className="p-4">
            <Empty>No leads match these filters.</Empty>
          </div>
        ) : (
          <table className="w-full min-w-[900px] text-sm">
            <thead className="sticky top-0 bg-panel">
              <tr className="border-b border-line text-xs text-muted">
                {header('clientName', 'Client')}
                {header('industry', 'Industry')}
                {header('state', 'Location')}
                {header('broker', 'Broker')}
                {header('status', 'Stage')}
                {header('premium', 'Premium', 'right')}
                {header('createdDate', 'Created')}
                {header('days', 'In stage', 'right')}
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => {
                const days = daysInStage(l, today);
                const stale = isStale(l, today);
                return (
                  <tr key={l.id} onClick={() => openLead(l.id)} className="cursor-pointer border-b border-line last:border-0 hover:bg-canvas">
                    <td className="px-3 py-2.5">
                      <p className="font-medium">{l.clientName}</p>
                      <p className="text-xs text-muted">{l.contactName !== l.clientName ? l.contactName : l.entityType} · {l.id}</p>
                    </td>
                    <td className="px-3 py-2.5 text-muted">{l.industry}</td>
                    <td className="px-3 py-2.5 text-muted">{l.city}, {l.state}</td>
                    <td className="px-3 py-2.5">
                      <span className="flex items-center gap-2">
                        <BrokerAvatar name={l.broker} brokers={brokers} size="sm" />
                        <span className="whitespace-nowrap">{l.broker}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2.5"><StageBadge stage={l.status} /></td>
                    <td className="px-3 py-2.5 text-right">
                      {l.premium != null ? (
                        <span title={l.insuranceType ?? undefined}>
                          <span className={l.status === 'Lost' ? 'text-muted line-through' : 'font-medium'}>{moneyShort(l.premium)}</span>
                          {l.status === 'Quote Sent' && <span className="ml-1 text-xs text-muted">quoted</span>}
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted">{dateLabel(l.createdDate)}</td>
                    <td className="px-3 py-2.5 text-right">
                      {l.status === 'Signed' || l.status === 'Lost' ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <span className={stale ? 'rounded-full bg-alert-50 px-2 py-0.5 text-xs font-medium text-alert' : 'text-muted'}>{days}d</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {adding && <NewLeadDialog onClose={() => setAdding(false)} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </div>
  );
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <select
      aria-label={label}
      className={`field w-auto max-w-48 ${value ? 'border-brand/50 bg-brand-50 font-medium' : ''}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{label}: All</option>
      {options.map((o) => (
        <option key={o} value={o}>{o}</option>
      ))}
    </select>
  );
}

function exportCsv(rows: Lead[]) {
  const url = URL.createObjectURL(new Blob([leadsToCsv(rows)], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `leads-${toISODate(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Reads a CSV, shows what will be loaded and which rows were skipped, then replaces the data on confirm. */
function ImportDialog({ onClose }: { onClose: () => void }) {
  const { importCsv, leads, sync } = useStore();
  // The preview is parsed here with the same code the server uses, so it matches what gets imported.
  // An Excel workbook is converted to CSV here first, so the server always receives CSV.
  const [file, setFile] = useState<{ name: string; sheet: string | null; text: string; result: CsvImportResult } | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const read = async (f: File | undefined) => {
    if (!f) return;
    setFailed(null);
    setFile(null);
    setReading(true);
    try {
      const { csv, sheet } = await readLeadsFile(new Uint8Array(await f.arrayBuffer()));
      setFile({ name: f.name, sheet, text: csv, result: parseLeadsCsv(csv) });
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
    }
  };

  const result = file?.result;
  const brokerCount = result ? new Set(result.leads.map((l) => l.broker)).size : 0;

  return (
    <Modal title="Import leads" onClose={onClose} width="max-w-lg">
      <div className="space-y-4 text-sm">
        <p className="text-muted">
          Replaces all {leads.length} current leads{sync.mode === 'api' ? ' on the server, for everyone' : ''} with the leads in the file: a CSV or an Excel workbook (.xlsx),
          with the same columns as Export CSV. For a workbook, the first sheet is read. Dates can be DD/MM/YYYY or YYYY-MM-DD.
          Reset demo data brings the sample back.
        </p>
        <p className="text-xs text-muted">Use fictional data only. Don&rsquo;t import real clients&rsquo; details.</p>
        <input
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          aria-label="CSV or Excel file"
          className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:font-medium file:text-brand"
          onChange={(e) => read(e.target.files?.[0])}
        />
        {reading && <p className="text-muted">Reading the file…</p>}
        {result && (
          <div className="space-y-2">
            <p>
              <span className="font-semibold">{result.leads.length}</span> leads from {file!.name}
              {file!.sheet && <span className="text-muted"> (Excel sheet &lsquo;{file!.sheet}&rsquo;)</span>}
              {result.leads.length > 0 && ` · ${brokerCount} broker${brokerCount === 1 ? '' : 's'}`}
            </p>
            {result.errors.length > 0 && (
              <div className="rounded-lg border border-quote/40 bg-quote-50 p-3 text-ink">
                <p className="font-medium">
                  {result.errors.length} problem{result.errors.length === 1 ? '' : 's'}
                  {result.leads.length > 0 ? ', these rows will be skipped:' : ':'}
                </p>
                <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5">
                  {result.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {failed && <p className="rounded-lg bg-alert-50 p-3 text-alert">{file ? 'Import failed: ' : "Can't read this file. "}{failed}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!result?.leads.length || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await importCsv(file!.text);
                onClose();
              } catch (e) {
                setFailed(e instanceof Error ? e.message : String(e));
                setBusy(false);
              }
            }}
          >
            {busy ? 'Importing…' : `Replace ${result?.leads.length || ''} leads`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

const STATES = ['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA'];

function NewLeadDialog({ onClose }: { onClose: () => void }) {
  const { brokers, viewer, createLead, leads, can } = useStore();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const { openLead } = useLeadActions();
  const industries = [...new Set(leads.map((l) => l.industry))].sort();
  const [form, setForm] = useState({
    clientName: '',
    entityType: 'Pty Ltd',
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    address: '',
    city: '',
    state: 'VIC',
    industry: industries[0] ?? '',
    annualRevenue: '',
    employees: '',
    broker: viewer !== 'all' ? viewer : brokers[0],
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const valid = form.clientName.trim() && form.contactName.trim() && form.contactEmail.includes('@') && form.city.trim();

  return (
    <Modal title="New lead" onClose={onClose} width="max-w-2xl">
      <form
        className="grid grid-cols-2 gap-x-4 gap-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid || busy) return;
          setBusy(true);
          try {
            const lead = await createLead({ ...form, annualRevenue: Number(form.annualRevenue) || 0, employees: Number(form.employees) || 0 });
            onClose();
            openLead(lead.id);
          } catch (err) {
            setFailed(err instanceof Error ? err.message : String(err));
            setBusy(false);
          }
        }}
      >
        <Input label="Client name" value={form.clientName} onChange={set('clientName')} required autoFocus />
        <Select label="Entity type" value={form.entityType} onChange={set('entityType')} options={['Pty Ltd', 'Sole Trader']} />
        <Input label="Contact name" value={form.contactName} onChange={set('contactName')} required />
        <Input label="Contact email" type="email" value={form.contactEmail} onChange={set('contactEmail')} required />
        <Input label="Contact phone" value={form.contactPhone} onChange={set('contactPhone')} />
        <Input label="Street address" value={form.address} onChange={set('address')} />
        <Input label="City" value={form.city} onChange={set('city')} required />
        <Select label="State" value={form.state} onChange={set('state')} options={STATES} />
        <Select label="Industry" value={form.industry} onChange={set('industry')} options={industries} />
        <Select label="Broker" value={form.broker} onChange={set('broker')} options={brokers} disabled={!can.switchView} />
        <Input label="Annual revenue (AUD)" inputMode="numeric" value={form.annualRevenue} onChange={set('annualRevenue')} />
        <Input label="Employees" inputMode="numeric" value={form.employees} onChange={set('employees')} />
        <p className="col-span-2 text-xs text-muted">Use fictional details only. Don&rsquo;t enter a real client. New leads start as Cold. Insurance type and premium are captured when you send a quote ({INSURANCE_TYPES.length} cover types available).</p>
        {failed && <p className="col-span-2 rounded-lg bg-alert-50 p-3 text-sm text-alert">Couldn't create the lead: {failed}</p>}
        <div className="col-span-2 flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!valid || busy}>{busy ? 'Creating…' : 'Create lead'}</button>
        </div>
      </form>
    </Modal>
  );
}

function Input({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input className="field" {...props} />
    </label>
  );
}

function Select({ label, options, ...props }: { label: string; options: string[] } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select className="field" {...props}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}
