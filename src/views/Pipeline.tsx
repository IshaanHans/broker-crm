import { useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { useStore } from '../store';
import { PIPELINE_STAGES, isOpenStage, type Lead, type Stage } from '../types';
import { daysInStage, isStale } from '../lib/metrics';
import { moneyShort } from '../lib/format';
import { useLeadActions } from '../components/LeadActions';
import { navigate } from '../lib/router';
import { BrokerAvatar, Icon, STAGE_STYLE } from '../components/ui';
import { PageHeader } from './Dashboard';

const COVER_SHORT: Record<string, string> = {
  'Professional Indemnity': 'PI',
  'Public & Products Liability': 'PL',
  'General Property': 'Property',
};

export function Pipeline() {
  const { visibleLeads, viewer, brokers } = useStore();
  const { requestMove } = useLeadActions();
  const [query, setQuery] = useState('');
  const [broker, setBroker] = useState('');
  const [followUpOnly, setFollowUpOnly] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const { today } = useStore();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const leads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibleLeads.filter(
      (l) =>
        (!broker || l.broker === broker) &&
        (!followUpOnly || isStale(l, today)) &&
        (!q || `${l.clientName} ${l.contactName} ${l.industry} ${l.city}`.toLowerCase().includes(q)),
    );
  }, [visibleLeads, broker, query, followUpOnly, today]);

  const columns = PIPELINE_STAGES.map((stage) => {
    const items = leads
      .filter((l) => l.status === stage)
      .sort((a, b) => (stage === 'Signed' ? b.statusChangedDate.localeCompare(a.statusChangedDate) : a.statusChangedDate.localeCompare(b.statusChangedDate)));
    return { stage, items, premium: items.reduce((s, l) => s + (l.premium ?? 0), 0) };
  });

  const active = activeId ? leads.find((l) => l.id === activeId) : undefined;
  const lostCount = leads.filter((l) => l.status === 'Lost').length;

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const lead = leads.find((l) => l.id === e.active.id);
    const to = e.over?.id as Stage | undefined;
    if (lead && to && lead.status !== to) requestMove(lead, to);
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <PageHeader
        title="Pipeline"
        sub={
          <>
            Drag a lead to move it to the next stage. Oldest leads sit at the top of each column.
            {lostCount > 0 && (
              <>
                {' '}
                <button className="font-medium text-brand hover:underline" onClick={() => navigate('/leads', { stage: 'Lost' })}>
                  {lostCount} lost →
                </button>
              </>
            )}
          </>
        }
        actions={
          <>
            <label className="relative">
              <Icon name="search" className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" />
              <input className="field w-56 pl-8" placeholder="Search leads" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            {viewer === 'all' && (
              <select className="field w-44" value={broker} onChange={(e) => setBroker(e.target.value)} aria-label="Filter by broker">
                <option value="">All brokers</option>
                {brokers.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            )}
            <button
              className={`btn ${followUpOnly ? 'border border-alert/30 bg-alert-50 text-alert' : 'btn-ghost'}`}
              onClick={() => setFollowUpOnly((v) => !v)}
              aria-pressed={followUpOnly}
            >
              <Icon name="alert" /> Needs follow-up
            </button>
          </>
        }
      />

      <DndContext sensors={sensors} onDragStart={(e) => setActiveId(String(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {columns.map((c) => (
            <Column key={c.stage} stage={c.stage} count={c.items.length} premium={c.premium}>
              {c.items.map((l) => (
                <DraggableCard key={l.id} lead={l} brokers={brokers} today={today} />
              ))}
            </Column>
          ))}
        </div>
        {active && isOpenStage(active.status) && <LostDropZone />}
        <DragOverlay dropAnimation={null}>{active && <Card lead={active} brokers={brokers} today={today} lifted />}</DragOverlay>
      </DndContext>
    </div>
  );
}

function Column({ stage, count, premium, children }: { stage: Stage; count: number; premium: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const s = STAGE_STYLE[stage];
  const premiumLabel = stage === 'Signed' ? 'bound' : stage === 'Quote Sent' ? 'quoted' : null;
  return (
    <section
      ref={setNodeRef}
      className={`flex min-h-64 flex-col rounded-xl border bg-canvas/60 transition xl:max-h-[calc(100vh-190px)] ${
        isOver ? 'border-brand/50 bg-brand-50/60' : 'border-line'
      }`}
    >
      <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className={`size-2 rounded-full ${s.dot}`} />
          <h2 className="text-sm font-semibold">{stage}</h2>
          <span className="rounded-full bg-panel px-1.5 text-xs font-medium text-muted">{count}</span>
        </div>
        {premiumLabel && premium > 0 && (
          <span className="text-xs text-muted">
            <span className="font-semibold text-ink">{moneyShort(premium)}</span> {premiumLabel}
          </span>
        )}
      </header>
      <div className="thin-scroll flex-1 space-y-2 overflow-y-auto p-2">
        {count === 0 ? <p className="px-2 py-6 text-center text-xs text-muted">Drop a lead here</p> : children}
      </div>
    </section>
  );
}

/** Shown while dragging an open lead: drop it here to mark it as lost. */
function LostDropZone() {
  const { setNodeRef, isOver } = useDroppable({ id: 'Lost' });
  return (
    <div
      ref={setNodeRef}
      className={`animate-fade-in fixed inset-x-4 bottom-4 z-30 flex items-center justify-center rounded-xl border-2 border-dashed py-5 text-sm font-medium shadow-lg transition lg:left-[calc(15rem+1rem)] ${
        isOver ? 'border-lost bg-lost-50 text-lost' : 'border-lost/40 bg-panel/95 text-lost/80'
      }`}
    >
      Drop here to mark as lost
    </div>
  );
}

function DraggableCard({ lead, brokers, today }: { lead: Lead; brokers: string[]; today: Date }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: lead.id });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} className={isDragging ? 'opacity-30' : ''}>
      <Card lead={lead} brokers={brokers} today={today} />
    </div>
  );
}

function Card({ lead, brokers, today, lifted }: { lead: Lead; brokers: string[]; today: Date; lifted?: boolean }) {
  const { openLead } = useLeadActions();
  const days = daysInStage(lead, today);
  const stale = isStale(lead, today);
  return (
    <article
      onClick={() => openLead(lead.id)}
      className={`cursor-grab rounded-lg border bg-panel p-3 text-sm transition active:cursor-grabbing ${
        lifted ? 'rotate-1 border-brand/40 shadow-lg' : 'border-line hover:border-brand/30 hover:shadow-sm'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium">{lead.clientName}</p>
          <p className="truncate text-xs text-muted">{lead.industry} · {lead.city}</p>
        </div>
        <BrokerAvatar name={lead.broker} brokers={brokers} size="sm" />
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
        <span className={`flex items-center gap-1 ${stale ? 'font-medium text-alert' : 'text-muted'}`}>
          <Icon name="clock" className="size-3.5" />
          {lead.status === 'Signed' ? `Signed ${days}d ago` : `${days}d in stage`}
        </span>
        {lead.premium != null && (lead.status === 'Quote Sent' || lead.status === 'Signed') && (
          <span className="rounded bg-canvas px-1.5 py-0.5 font-medium text-ink">
            {moneyShort(lead.premium)} {lead.insuranceType ? COVER_SHORT[lead.insuranceType] ?? '' : ''}
          </span>
        )}
      </div>
    </article>
  );
}
