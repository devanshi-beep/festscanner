import { useCallback, useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { EmptyState, FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { EventSwitcher } from '../components/admin/EventSwitcher';
import { useManagedEvents } from '../hooks/useManagedEvents';
import { useEventSocket } from '../hooks/useEventSocket';
import { useToast } from '../app/ToastContext';
import { apiFetch } from '../services/api';

export function AdminRegistrationsPage() {
  const { showToast } = useToast();
  const { events, selectedEventId, setSelectedEventId } = useManagedEvents();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [rows, setRows] = useState([]);

  const loadRegistrations = useCallback(async () => {
    if (!selectedEventId) return;
    const params = new URLSearchParams({ status: statusFilter });
    if (query.trim()) params.set('q', query.trim());
    const data = await apiFetch(`/api/events/${selectedEventId}/registrations?${params.toString()}`);
    setRows(data.registrations || []);
  }, [selectedEventId, statusFilter, query]);

  useEffect(() => {
    loadRegistrations().catch(() => {});
  }, [loadRegistrations]);

  useEventSocket(selectedEventId, {
    'registration:created': () => loadRegistrations().catch(() => {}),
    'scan:logged': () => loadRegistrations().catch(() => {}),
  });

  const handleRevoke = async (ticketMongoId) => {
    try {
      await apiFetch(`/api/tickets/${ticketMongoId}/revoke`, { method: 'PATCH' });
      showToast({ title: 'Ticket Revoked', tone: 'info' });
      loadRegistrations();
    } catch (err) {
      showToast({ title: 'Revoke Failed', description: err.message, tone: 'error' });
    }
  };

  const handleExport = async () => {
    if (!selectedEventId) return;
    const csv = await apiFetch(`/api/events/${selectedEventId}/reports/export?type=registrations`);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'registrations.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast({ title: 'Registrations Exported', tone: 'success' });
  };

  return (
    <PageShell>
      <FadeUp className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
              Registration Management
            </span>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">
              Registered Attendees
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <EventSwitcher
              events={events}
              selectedEventId={selectedEventId}
              onChange={setSelectedEventId}
            />
            <PillButton variant="primary" onClick={handleExport} disabled={!selectedEventId}>
              <Download className="h-4 w-4" />
              Export Registration Records
            </PillButton>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl dark-card p-4">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A7A9AE]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, enrollment ID, email, or registration ID..."
              className="w-full rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] py-2.5 pl-10 pr-4 text-sm text-[#F4F0E9] placeholder:text-[#A7A9AE]/60 outline-none focus:border-[#FF7043]"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All' },
              { id: 'valid', label: 'Valid' },
              { id: 'checked_in', label: 'Checked In' },
              { id: 'revoked', label: 'Revoked' },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
                  statusFilter === st.id
                    ? 'bg-[#FF7043] text-[#101114]'
                    : 'bg-[#202328] text-[#A7A9AE] hover:text-[#F4F0E9]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            title="No registrations yet."
            description="Attendee registrations for the selected event will appear here."
          />
        ) : (
          <div className="overflow-x-auto rounded-3xl dark-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F4F0E9]/10 text-xs uppercase text-[#A7A9AE]">
                <tr>
                  <th className="px-5 py-4">Attendee</th>
                  <th className="px-5 py-4">Registration ID</th>
                  <th className="px-5 py-4">Ticket Code</th>
                  <th className="px-5 py-4">Status</th>
                  <th className="px-5 py-4">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F0E9]/10">
                {rows.map((row) => {
                  const st = row.ticket?.status || 'unknown';
                  const statusBadge =
                    st === 'valid'
                      ? 'bg-[#22C55E]/20 text-[#22C55E]'
                      : st === 'checked_in'
                        ? 'bg-[#42BDB0]/20 text-[#42BDB0]'
                        : 'bg-[#EF4444]/20 text-[#EF4444]';
                  return (
                    <tr key={row._id}>
                      <td className="px-5 py-4">
                        <p className="font-bold text-[#F4F0E9]">{row.attendee?.name}</p>
                        <p className="text-xs text-[#A7A9AE]">
                          {row.attendee?.externalId || '—'} • {row.attendee?.email}
                        </p>
                      </td>
                      <td className="px-5 py-4 font-mono text-xs font-bold text-[#F4F0E9]">
                        {row.registrationId}
                      </td>
                      <td className="px-5 py-4 font-mono text-xs font-bold text-[#42BDB0]">
                        {row.ticket?.ticketId || '—'}
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`inline-block rounded-full px-3 py-1 text-xs font-bold uppercase ${statusBadge}`}
                        >
                          {st}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        {row.ticket && st === 'valid' && (
                          <button
                            type="button"
                            onClick={() => handleRevoke(row.ticket._id)}
                            className="text-xs font-bold text-[#EF4444] hover:underline"
                          >
                            Revoke Ticket
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </FadeUp>
    </PageShell>
  );
}
