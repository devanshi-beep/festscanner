import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Laptop, LogOut as CheckOutIcon, RefreshCw } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { BentoCard, EmptyState, FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { EventSwitcher } from '../components/admin/EventSwitcher';
import { useManagedEvents } from '../hooks/useManagedEvents';
import { useEventSocket } from '../hooks/useEventSocket';
import { useToast } from '../app/ToastContext';
import { apiFetch } from '../services/api';

const CONFLICT_CATEGORY_LABELS = {
  already_admitted_online: 'Already Admitted Online',
  duplicate_offline_admission: 'Duplicate Offline Admission',
  unauthorized_gate: 'Unauthorized Gate',
  requires_organizer_review: 'Requires Organizer Review',
};

export function AdminAttendancePage() {
  const { showToast } = useToast();
  const { events, selectedEventId, setSelectedEventId } = useManagedEvents();

  const [gates, setGates] = useState([]);
  const [gateFilter, setGateFilter] = useState('All');
  const [scans, setScans] = useState([]);
  const [conflicts, setConflicts] = useState([]);
  const [syncStats, setSyncStats] = useState(null);
  const [summary, setSummary] = useState(null);
  const [resolutionNotes, setResolutionNotes] = useState({});
  const [checkoutCode, setCheckoutCode] = useState('');
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    if (!selectedEventId) return;
    setError('');
    try {
      const gateQuery = gateFilter !== 'All' ? `&gateId=${gateFilter}` : '';
      const [gatesRes, scansRes, confRes, analyticsRes] = await Promise.all([
        apiFetch(`/api/events/${selectedEventId}/gates`),
        apiFetch(`/api/checkin/history?eventId=${selectedEventId}${gateQuery}`),
        apiFetch(`/api/events/${selectedEventId}/conflicts`),
        apiFetch(`/api/events/${selectedEventId}/analytics`),
      ]);
      setGates(gatesRes.gates || []);
      setScans(scansRes.scans || []);
      setConflicts(confRes.conflicts || []);
      setSyncStats(analyticsRes.syncStats || null);
      setSummary(analyticsRes.summary || null);
    } catch (err) {
      setError(err.message || 'Unable to load attendance logs');
    }
  }, [selectedEventId, gateFilter]);

  const handleCheckout = async (e) => {
    e.preventDefault();
    if (!selectedEventId || !checkoutCode.trim()) return;
    try {
      const data = await apiFetch('/api/checkin/checkout', {
        method: 'POST',
        body: {
          eventId: selectedEventId,
          gateId: gateFilter !== 'All' ? gateFilter : null,
          ticketId: checkoutCode.trim().toUpperCase(),
        },
      });
      setCheckoutCode('');
      showToast({
        title: 'Attendee Checked Out',
        description: `${data.ticketId} exited cleanly.`,
        tone: 'success',
      });
      loadData();
    } catch (err) {
      showToast({ title: 'Check-Out Failed', description: err.message, tone: 'error' });
    }
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, [loadData]);

  useEventSocket(selectedEventId, {
    'scan:logged': () => loadData().catch(() => {}),
    'sync:completed': () => loadData().catch(() => {}),
    'conflict:detected': () => {
      loadData().catch(() => {});
      showToast({
        title: 'Offline Conflict Detected',
        description: 'Duplicate entry detected while syncing offline scans.',
        tone: 'error',
      });
    },
    'conflict:resolved': () => loadData().catch(() => {}),
  });

  const resolveConflict = async (batchMongoId, conflictId) => {
    const note = resolutionNotes[conflictId]?.trim() || 'Reviewed and verified by organizer';
    try {
      await apiFetch(
        `/api/events/${selectedEventId}/conflicts/${batchMongoId}/${conflictId}/resolve`,
        {
          method: 'PATCH',
          body: { resolutionNote: note },
        }
      );
      showToast({ title: 'Conflict Resolved', tone: 'success' });
      loadData();
    } catch (err) {
      showToast({ title: 'Failed', description: err.message, tone: 'error' });
    }
  };

  const handleExport = async () => {
    if (!selectedEventId) return;
    const csv = await apiFetch(`/api/events/${selectedEventId}/reports/export?type=attendance`);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'attendance-report.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast({ title: 'Attendance Exported', tone: 'success' });
  };

  const batches = syncStats?.recentDeviceBatches || [];

  return (
    <PageShell>
      <FadeUp className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
              Attendance &amp; Offline Sync
            </span>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">
              Admitted Attendees &amp; Scan Logs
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
              Export Attendance Report
            </PillButton>
          </div>
        </div>

        {error && (
          <div className="flex items-center justify-between rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#EF4444]">
            <span>{error}</span>
            <button type="button" onClick={loadData} className="font-bold underline">
              Retry
            </button>
          </div>
        )}

        {/* Real Server-Backed Synchronization Metrics */}
        {syncStats && (
          <BentoCard className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RefreshCw className="h-4 w-4 text-[#42BDB0]" />
                <h2 className="font-heading text-lg font-extrabold text-[#F4F0E9]">
                  Device Synchronization Telemetry
                </h2>
              </div>
              <span className="text-[11px] font-semibold text-[#A7A9AE]">
                Actual MongoDB SyncBatch &amp; ScanLog Records
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div className="rounded-2xl dark-surface p-3.5">
                <p className="text-[#A7A9AE] uppercase font-bold text-[10px]">
                  Synchronized Admissions
                </p>
                <p className="mt-1 font-heading text-2xl font-extrabold text-[#22C55E]">
                  {syncStats.synchronizedCount}
                </p>
              </div>
              <div className="rounded-2xl dark-surface p-3.5">
                <p className="text-[#A7A9AE] uppercase font-bold text-[10px]">
                  Open Conflicts
                </p>
                <p className="mt-1 font-heading text-2xl font-extrabold text-[#EF4444]">
                  {summary?.pendingOfflineConflicts ?? 0}
                </p>
              </div>
              <div className="rounded-2xl dark-surface p-3.5">
                <p className="text-[#A7A9AE] uppercase font-bold text-[10px]">
                  Rejected Offline Scans
                </p>
                <p className="mt-1 font-heading text-2xl font-extrabold text-[#FF7043]">
                  {syncStats.rejectedOfflineCount}
                </p>
              </div>
              <div className="rounded-2xl dark-surface p-3.5">
                <p className="text-[#A7A9AE] uppercase font-bold text-[10px]">
                  Failed Sync Batches
                </p>
                <p className="mt-1 font-heading text-2xl font-extrabold text-[#F4F0E9]">
                  {syncStats.failedBatchesCount}
                </p>
              </div>
            </div>

            {batches.length > 0 ? (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">
                  Synced Scanner Devices ({batches.length} recent batches)
                </p>
                <div className="grid gap-2 md:grid-cols-2">
                  {batches.map((b) => (
                    <div
                      key={b._id}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-[#101114] border border-[#F4F0E9]/10 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <Laptop className="h-4 w-4 shrink-0 text-[#42BDB0]" />
                        <div className="min-w-0">
                          <p className="font-mono font-bold text-[#F4F0E9] truncate">
                            {b.deviceId}
                          </p>
                          <p className="text-[11px] text-[#A7A9AE] truncate">
                            {b.volunteerId?.name || 'Volunteer'} •{' '}
                            {new Date(b.createdAt).toLocaleString()}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            b.processingStatus === 'completed'
                              ? 'bg-[#22C55E]/20 text-[#22C55E]'
                              : 'bg-[#FF7043]/20 text-[#FF7043]'
                          }`}
                        >
                          {b.processingStatus}
                        </span>
                        <p className="mt-0.5 text-[10px] text-[#A7A9AE]">
                          +{b.summary?.approved || 0} ok • {b.summary?.conflicts || 0} conflict
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#A7A9AE]">
                No offline synchronization batches have been submitted for this event yet.
              </p>
            )}
          </BentoCard>
        )}

        <div className="flex flex-wrap items-end justify-between gap-4 rounded-3xl dark-card p-4">
          <div>
            <label className="block text-[11px] font-bold uppercase text-[#A7A9AE] mb-1">
              Filter by Gate
            </label>
            <select
              value={gateFilter}
              onChange={(e) => setGateFilter(e.target.value)}
              className="rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-3.5 py-2 text-xs font-bold text-[#F4F0E9] outline-none"
            >
              <option value="All">All Gates</option>
              {gates.map((g) => (
                <option key={g._id} value={g._id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleCheckout} className="flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-[11px] font-bold uppercase text-[#A7A9AE] mb-1">
                Explicit Check-Out (Updates Occupancy)
              </label>
              <input
                type="text"
                value={checkoutCode}
                onChange={(e) => setCheckoutCode(e.target.value)}
                placeholder="Ticket ID (e.g. TKT-...)"
                className="rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-3.5 py-2 text-xs font-mono text-[#F4F0E9] outline-none"
              />
            </div>
            <PillButton type="submit" variant="secondary" className="px-4 py-2 text-xs">
              <CheckOutIcon className="h-3.5 w-3.5 text-[#42BDB0]" />
              Record Check-Out
            </PillButton>
          </form>
        </div>

        {scans.length === 0 ? (
          <EmptyState
            title="No attendees have checked in yet."
            description="Scan logs for the selected event and gate will appear here."
          />
        ) : (
          <div className="overflow-x-auto rounded-3xl dark-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F4F0E9]/10 text-xs uppercase text-[#A7A9AE]">
                <tr>
                  <th className="px-5 py-4">Ticket Code</th>
                  <th className="px-5 py-4">Gate</th>
                  <th className="px-5 py-4">Volunteer</th>
                  <th className="px-5 py-4">Result</th>
                  <th className="px-5 py-4">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F0E9]/10">
                {scans.map((row) => (
                  <tr key={row._id}>
                    <td className="px-5 py-4">
                      <p className="font-mono text-xs font-bold text-[#F4F0E9]">{row.ticketId}</p>
                      {row.attendeeName && (
                        <p className="text-[11px] text-[#A7A9AE]">{row.attendeeName}</p>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-[#F4F0E9]">
                      {row.gateId?.name || row.gateName || 'Unspecified'}
                    </td>
                    <td className="px-5 py-4 text-xs text-[#A7A9AE]">
                      {row.volunteerId?.name || '—'}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${
                          row.verificationResult === 'approved'
                            ? 'bg-[#22C55E]/20 text-[#22C55E]'
                            : 'bg-[#EF4444]/20 text-[#EF4444]'
                        }`}
                      >
                        {row.verificationResult}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs text-[#A7A9AE]">
                      {new Date(row.scannedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <BentoCard className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <AlertTriangle className="h-5 w-5 text-[#EF4444]" />
            <h2 className="font-heading text-xl font-extrabold text-[#F4F0E9]">
              Offline Synchronization Conflicts
            </h2>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {conflicts.map((conf) => (
              <div key={conf._id} className="rounded-3xl dark-surface p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-xs font-extrabold text-[#F4F0E9]">
                      {conf.ticketId}
                    </span>
                    {conf.attendeeName && (
                      <span className="ml-2 text-xs font-semibold text-[#42BDB0]">
                        {conf.attendeeName}
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      conf.resolved
                        ? 'bg-[#22C55E]/20 text-[#22C55E]'
                        : 'bg-[#EF4444] text-white'
                    }`}
                  >
                    {conf.resolved ? 'Resolved' : 'Requires Review'}
                  </span>
                </div>

                {conf.conflictCategory && (
                  <span className="inline-block rounded-full bg-[#FF7043]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#FF7043]">
                    {CONFLICT_CATEGORY_LABELS[conf.conflictCategory] || conf.conflictCategory}
                  </span>
                )}

                <p className="text-xs text-[#A7A9AE]">{conf.reason}</p>

                <div className="grid gap-2 sm:grid-cols-2 text-[11px]">
                  {conf.firstScan && (
                    <div className="rounded-2xl bg-[#101114] p-3 border border-[#22C55E]/25">
                      <p className="font-bold uppercase text-[#22C55E]">1st Admission</p>
                      <p className="mt-0.5 text-[#F4F0E9]">{conf.firstScan.gateName}</p>
                      <p className="text-[#A7A9AE]">
                        {conf.firstScan.volunteerName || 'Staff'} •{' '}
                        {new Date(conf.firstScan.scannedAt).toLocaleTimeString()}
                      </p>
                    </div>
                  )}
                  {conf.conflictingScan && (
                    <div className="rounded-2xl bg-[#101114] p-3 border border-[#EF4444]/30">
                      <p className="font-bold uppercase text-[#EF4444]">Offline Conflict</p>
                      <p className="mt-0.5 text-[#F4F0E9]">{conf.conflictingScan.gateName}</p>
                      <p className="text-[#A7A9AE]">
                        {conf.conflictingScan.volunteerName || conf.deviceId || 'Device'} •{' '}
                        {new Date(conf.conflictingScan.scannedAt).toLocaleTimeString()}
                      </p>
                    </div>
                  )}
                </div>

                {!conf.resolved ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={resolutionNotes[conf._id] || ''}
                      onChange={(e) =>
                        setResolutionNotes((prev) => ({ ...prev, [conf._id]: e.target.value }))
                      }
                      placeholder="Resolution note..."
                      className="min-w-0 flex-1 rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-3 py-1.5 text-xs text-[#F4F0E9] placeholder:text-[#A7A9AE]/60 outline-none"
                    />
                    <PillButton
                      variant="primary"
                      className="px-4 py-1.5 text-xs shrink-0"
                      onClick={() => resolveConflict(conf.batchMongoId, conf._id)}
                    >
                      Mark Reviewed
                    </PillButton>
                  </div>
                ) : (
                  <p className="inline-flex items-center gap-1 text-xs font-bold text-[#22C55E]">
                    <CheckCircle2 className="h-3.5 w-3.5" /> {conf.resolutionNote}
                  </p>
                )}
              </div>
            ))}
            {conflicts.length === 0 && (
              <p className="text-xs text-[#A7A9AE]">No offline synchronization conflicts reported.</p>
            )}
          </div>
        </BentoCard>
      </FadeUp>
    </PageShell>
  );
}
