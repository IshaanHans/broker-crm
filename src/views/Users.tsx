import { useCallback, useEffect, useState } from 'react';
import { useStore, type AppUser } from '../store';
import { Empty, Panel } from '../components/ui';
import { PageHeader } from './Dashboard';
import { dateLabel } from '../lib/format';

const ROLES: { value: AppUser['role']; label: string; help: string }[] = [
  { value: 'visitor', label: 'Visitor', help: 'Every lead; no import, reset or reassign' },
  { value: 'broker', label: 'Broker', help: 'Only their own leads' },
  { value: 'manager', label: 'Manager', help: 'Everything, including users' },
];

/** Managers only: everyone who has signed in, and their roles. The server checks every change. */
export function Users() {
  const { users, me, brokers } = useStore();
  const [list, setList] = useState<AppUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    users?.list().then(setList, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [users]);
  useEffect(load, [load]);

  if (!users) return null;

  const change = async (user: AppUser, role: AppUser['role'], broker?: string) => {
    setError(null);
    try {
      const saved = await users.setRole(user.id, role, broker);
      setList((l) => l?.map((u) => (u.id === saved.id ? { ...u, ...saved } : u)) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      load();
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Users" sub="Everyone who has signed in. New accounts start as visitors." />
      {error && <p className="rounded-lg bg-alert-50 p-3 text-sm text-alert">{error}</p>}
      <Panel title={list ? `${list.length} ${list.length === 1 ? 'person' : 'people'}` : 'Loading…'}>
        {list && !list.length ? (
          <Empty>No one has signed in yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-2 pr-3 font-medium">Name</th>
                  <th className="py-2 pr-3 font-medium">Role</th>
                  <th className="py-2 pr-3 font-medium">Broker</th>
                  <th className="hidden py-2 font-medium sm:table-cell">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list?.map((u) => {
                  const self = u.id === me?.id;
                  return (
                    <tr key={u.id}>
                      <td className="py-2 pr-3 font-medium">
                        {u.displayName}
                        {self && <span className="ml-2 text-xs font-medium text-brand">You</span>}
                      </td>
                      <td className="py-2 pr-3">
                        <select
                          aria-label={`Role for ${u.displayName}`}
                          className="field w-full max-w-40 py-1"
                          value={u.role}
                          disabled={self}
                          title={self ? "You can't change your own role" : ROLES.find((r) => r.value === u.role)?.help}
                          onChange={(e) => {
                            const role = e.target.value as AppUser['role'];
                            void change(u, role, role === 'broker' ? brokers[0] : undefined);
                          }}
                        >
                          {ROLES.map((r) => (
                            <option key={r.value} value={r.value}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 pr-3">
                        {u.role === 'broker' ? (
                          <select
                            aria-label={`Broker for ${u.displayName}`}
                            className="field w-full max-w-48 py-1"
                            value={u.broker ?? ''}
                            onChange={(e) => void change(u, 'broker', e.target.value)}
                          >
                            {brokers.map((b) => (
                              <option key={b}>{b}</option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="hidden py-2 text-muted sm:table-cell">{dateLabel(u.createdAt.slice(0, 10))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="text-xs text-muted">
        A broker sees only the leads assigned to their broker name. Roles are enforced by the server on every request, not just hidden here.
      </p>
    </div>
  );
}
