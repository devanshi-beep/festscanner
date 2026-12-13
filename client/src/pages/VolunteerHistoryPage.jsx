import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { EmptyState, FadeUp, SkeletonBlock } from '../components/common/MotionPrimitives';
import { usePreviewSession } from '../app/SessionContext';
import { apiFetch } from '../services/api';

const PAGE_LIMIT = 15;

export function VolunteerHistoryPage() {
  const { user, assignments, activeEventId, selectActiveEventId } = usePreviewSession();
  const [managedEvents, setManagedEvents] = useState([]);
  const [scans, setScans] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_LIMIT, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(false);

  const eventOptions = useMemo(() => {
    if (assignments.length > 0) {
      return assignments
        .filter((a) => a.eventId?._id)
        .map((a) => ({ eventId: a.eventId._id, name: a.eventId.name }));
    }
    return managedEvents.map((ev) => ({ eventId: ev._id, name: ev.name }));
  }, [assignments, managedEvents]);

  useEffect(() => {
    if (assignments.length === 0 && ['organizer', 'admin'].includes(user?.role)) {
      apiFetch('/api/events/my')
        .then((d) => setManagedEvents(d.events || []))
        .catch(() => {});
    }
  }, [assignments.length, user?.role]);

  const currentEventId = useMemo(() => {
    if (eventOptions.length === 0) return '';
    return eventOptions.find((e) => e.eventId === activeEventId)?.eventId || eventOptions[0].eventId;
  }, [eventOptions, activeEventId]);

  const loadHistory = useCallback(async () => {
    if (!currentEventId) return;
    setLoading(true);
    try {
      const resultParam = filter === 'all' ? '' : `&result=${filter}`;
      const data = await apiFetch(
        `/api/checkin/history?eventId=${currentEventId}&page=${page}&limit=${PAGE_LIMIT}${resultParam}`
      );
      setScans(data.scans || []);
      setPagination(
        data.pagination || { page, limit: PAGE_LIMIT, total: (data.scans || []).length, totalPages: 1 }
      );
    } catch {
      setScans([]);
    } finally {
      setLoading(false);
    }
  }, [currentEventId, filter, page]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  return (
    <PageShell>
      <FadeUp className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
              Volunteer Log
            </span>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">
              Scan History
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {eventOptions.length > 1 && (
              <select
                aria-label="Select event history"
                value={currentEventId}
                onChange={(e) => {
                  selectActiveEventId(e.target.value);
                  setPage(1);
                }}
                className="rounded-full border border-[#F4F0E9]/10 bg-[#202328] px-3.5 py-1.5 text-xs font-bold text-[#F4F0E9] outline-none"
              >
                {eventOptions.map((ev) => (
                  <option key={ev.eventId} value={ev.eventId}>
                    {ev.name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex flex-wrap gap-1.5">
              {['all', 'approved', 'rejected'].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setFilter(key);
                    setPage(1);
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold capitalize transition-colors ${
                    filter === key
                      ? 'bg-[#FF7043] text-[#101114]'
                      : 'bg-[#202328] text-[#A7A9AE] hover:text-[#F4F0E9]'
                  }`}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 rounded-3xl dark-card p-6">
            <SkeletonBlock className="h-12 w-full" />
            <SkeletonBlock className="h-12 w-full" />
            <SkeletonBlock className="h-12 w-full" />
          </div>
        ) : scans.length === 0 ? (
          <EmptyState
            title="No scan records yet"
            description="Your scan history will appear here after scanning tickets."
          />
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-3xl dark-card">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#F4F0E9]/10 text-xs uppercase text-[#A7A9AE]">
                  <tr>
                    <th className="px-5 py-4">Attendee / Ticket</th>
                    <th className="px-5 py-4">Gate</th>
                    <th className="px-5 py-4">Verification</th>
                    <th className="px-5 py-4">Sync Status</th>
                    <th className="px-5 py-4">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F0E9]/10">
                  {scans.map((row) => (
                    <tr key={row._id}>
                      <td className="px-5 py-4">
                        <p className="font-bold text-xs text-[#F4F0E9]">
                          {row.attendeeName || 'Ticket Record'}
                        </p>
                        <p className="font-mono text-xs font-bold text-[#42BDB0] mt-0.5">
                          {row.ticketId}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-[#F4F0E9]">
                        {row.gateId?.name || row.gateName || 'Unspecified'}
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`inline-block rounded-full px-2.5 py-1 text-[11px] font-bold ${
                            row.verificationResult === 'approved'
                              ? 'bg-[#22C55E]/20 text-[#22C55E]'
                              : 'bg-[#EF4444]/20 text-[#EF4444]'
                          }`}
                        >
                          {row.verificationResult}
                        </span>
                        <span className="block mt-1 text-xs text-[#A7A9AE]">{row.reason}</span>
                      </td>
                      <td className="px-5 py-4 text-xs capitalize text-[#A7A9AE]">
                        {row.syncStatus}
                      </td>
                      <td className="px-5 py-4 text-xs text-[#A7A9AE]">
                        {new Date(row.scannedAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl dark-card px-5 py-3 text-xs text-[#A7A9AE]">
              <span>
                Showing page <strong className="text-[#F4F0E9]">{pagination.page}</strong> of{' '}
                <strong className="text-[#F4F0E9]">{pagination.totalPages}</strong> (
                {pagination.total} total scans)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3.5 py-1.5 font-bold text-[#F4F0E9] disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3.5 py-1.5 font-bold text-[#F4F0E9] disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </FadeUp>
    </PageShell>
  );
}
