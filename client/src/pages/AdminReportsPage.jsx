import { useEffect, useState } from 'react';
import { Download, Filter } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { BentoCard, EmptyState, FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { EventSwitcher } from '../components/admin/EventSwitcher';
import { useManagedEvents } from '../hooks/useManagedEvents';
import { useToast } from '../app/ToastContext';
import { apiFetch } from '../services/api';

const REPORT_TYPES = [
  {
    title: 'Registration Records',
    description: 'Registered attendees, emails, custom IDs, ticket codes, and statuses.',
    type: 'registrations',
  },
  {
    title: 'Confirmed Attendees',
    description: 'Attendees whose tickets were admitted at entry gates with entry & exit timestamps.',
    type: 'confirmed_attendees',
  },
  {
    title: 'Full Scan History',
    description: 'Every online, offline-synced, and check-out scan log with volunteer & gate.',
    type: 'attendance',
  },
  {
    title: 'Rejected Scans',
    description: 'All invalid, expired, revoked, wrong-event, and unauthorized-gate scan attempts.',
    type: 'rejected_scans',
  },
  {
    title: 'Duplicate Attempts',
    description: 'Duplicate entry scans blocked online or flagged as multi-device offline conflicts.',
    type: 'duplicate_attempts',
  },
  {
    title: 'Offline Sync Conflicts',
    description: 'Audit trail of offline synchronization conflicts and organizer review notes.',
    type: 'conflicts',
  },
  {
    title: 'Volunteer Activity',
    description: 'Assigned volunteers, gate permissions, scan counts, and active statuses.',
    type: 'volunteer_activity',
  },
];

export function AdminReportsPage() {
  const { showToast } = useToast();
  const { events, selectedEvent, selectedEventId, setSelectedEventId } = useManagedEvents();

  const [gates, setGates] = useState([]);
  const [filters, setFilters] = useState({
    dateFrom: '',
    dateTo: '',
    gateId: '',
    ticketStatus: '',
    attendanceStatus: '',
  });

  useEffect(() => {
    if (!selectedEventId) return;
    apiFetch(`/api/events/${selectedEventId}/gates`)
      .then((d) => setGates(d.gates || []))
      .catch(() => setGates([]));
  }, [selectedEventId]);

  const triggerExport = async (type, label) => {
    if (!selectedEventId) return;
    try {
      const params = new URLSearchParams({ type });
      if (filters.dateFrom) params.set('dateFrom', new Date(filters.dateFrom).toISOString());
      if (filters.dateTo) params.set('dateTo', new Date(filters.dateTo).toISOString());
      if (filters.gateId) params.set('gateId', filters.gateId);
      if (filters.ticketStatus) params.set('ticketStatus', filters.ticketStatus);
      if (filters.attendanceStatus) params.set('attendanceStatus', filters.attendanceStatus);

      const csv = await apiFetch(`/api/events/${selectedEventId}/reports/export?${params.toString()}`);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${selectedEvent?.slug || 'event'}-${type}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast({
        title: `${label} Exported`,
        description: csv ? 'CSV downloaded cleanly.' : 'No matching records for active filters.',
        tone: 'success',
      });
    } catch (err) {
      showToast({ title: 'Export Failed', description: err.message, tone: 'error' });
    }
  };

  const inputClass =
    'rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-3 py-2 text-xs font-semibold text-[#F4F0E9] outline-none focus:border-[#FF7043]';

  return (
    <PageShell>
      <FadeUp className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
              Export Center
            </span>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">
              Attendance &amp; Event Reports
            </h1>
          </div>

          <EventSwitcher
            events={events}
            selectedEventId={selectedEventId}
            onChange={setSelectedEventId}
          />
        </div>

        {!selectedEventId ? (
          <EmptyState
            title="No event selected"
            description="Create an event first to generate downloadable CSV reports."
          />
        ) : (
          <>
            <BentoCard className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase text-[#42BDB0]">
                  <Filter className="h-3.5 w-3.5" />
                  Export Filters
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFilters({
                      dateFrom: '',
                      dateTo: '',
                      gateId: '',
                      ticketStatus: '',
                      attendanceStatus: '',
                    })
                  }
                  className="text-xs font-semibold text-[#A7A9AE] hover:text-[#F4F0E9]"
                >
                  Clear Filters
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#A7A9AE] mb-1">
                    From Date
                  </label>
                  <input
                    type="datetime-local"
                    value={filters.dateFrom}
                    onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })}
                    className={`${inputClass} w-full`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#A7A9AE] mb-1">
                    To Date
                  </label>
                  <input
                    type="datetime-local"
                    value={filters.dateTo}
                    onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })}
                    className={`${inputClass} w-full`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#A7A9AE] mb-1">
                    Gate
                  </label>
                  <select
                    value={filters.gateId}
                    onChange={(e) => setFilters({ ...filters, gateId: e.target.value })}
                    className={`${inputClass} w-full`}
                  >
                    <option value="">All Gates</option>
                    {gates.map((g) => (
                      <option key={g._id} value={g._id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#A7A9AE] mb-1">
                    Ticket Status
                  </label>
                  <select
                    value={filters.ticketStatus}
                    onChange={(e) => setFilters({ ...filters, ticketStatus: e.target.value })}
                    className={`${inputClass} w-full`}
                  >
                    <option value="">All Statuses</option>
                    <option value="valid">Valid</option>
                    <option value="checked_in">Checked In</option>
                    <option value="revoked">Revoked</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#A7A9AE] mb-1">
                    Attendance Status
                  </label>
                  <select
                    value={filters.attendanceStatus}
                    onChange={(e) => setFilters({ ...filters, attendanceStatus: e.target.value })}
                    className={`${inputClass} w-full`}
                  >
                    <option value="">Any</option>
                    <option value="checked_in">Checked In</option>
                    <option value="checked_out">Checked Out</option>
                    <option value="not_checked_in">Not Checked In</option>
                  </select>
                </div>
              </div>
            </BentoCard>

            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {REPORT_TYPES.map((rep) => (
                <BentoCard key={rep.type} className="p-6 flex flex-col justify-between gap-5">
                  <div>
                    <h2 className="font-heading text-xl font-extrabold text-[#F4F0E9]">
                      {rep.title}
                    </h2>
                    <p className="mt-1.5 text-sm text-[#A7A9AE]">{rep.description}</p>
                  </div>
                  <div>
                    <PillButton
                      variant="primary"
                      onClick={() => triggerExport(rep.type, rep.title)}
                    >
                      <Download className="h-4 w-4" />
                      Download CSV
                    </PillButton>
                  </div>
                </BentoCard>
              ))}
            </div>
          </>
        )}
      </FadeUp>
    </PageShell>
  );
}
