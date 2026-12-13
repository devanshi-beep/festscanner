import { Link } from 'react-router-dom';
import { ScanLine, ShieldCheck } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { BentoCard, EmptyState, FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { usePreviewSession } from '../app/SessionContext';

export function VolunteerGateInfoPage() {
  const { user, assignments, activeEventId, selectActiveEventId } = usePreviewSession();
  const assignment =
    assignments.find((a) => a.eventId?._id === activeEventId) || assignments[0] || null;
  const gates = assignment?.assignedGates || [];

  return (
    <PageShell>
      <FadeUp className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
              Gate Assignment
            </span>
            {assignments.length > 1 ? (
              <select
                aria-label="Select assigned event"
                value={assignment?.eventId?._id || ''}
                onChange={(e) => selectActiveEventId(e.target.value)}
                className="mt-2 block max-w-full rounded-xl border border-[#F4F0E9]/10 bg-[#202328] px-3 py-1.5 font-heading text-2xl font-extrabold text-[#F4F0E9] outline-none"
              >
                {assignments.map((a) => (
                  <option key={a._id} value={a.eventId?._id || ''}>
                    {a.eventId?.name || 'Assigned Event'}
                  </option>
                ))}
              </select>
            ) : (
              <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">
                {assignment?.eventId?.name || 'No Event Assigned'}
              </h1>
            )}
          </div>
          <Link to="/volunteer/scanner">
            <PillButton variant="primary">
              <ScanLine className="h-4 w-4" />
              Return to Scanner
            </PillButton>
          </Link>
        </div>

        {!assignment ? (
          <EmptyState
            title="No active gate assignment"
            description="An event organizer must assign your account to an event and gate before scanning."
          />
        ) : (
          <BentoCard className="p-6 sm:p-8 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 text-sm">
              <div className="rounded-2xl dark-surface p-4">
                <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">Volunteer Name</p>
                <p className="mt-1 font-bold text-[#F4F0E9]">{user?.name}</p>
                <p className="text-xs text-[#A7A9AE]">{user?.email}</p>
              </div>
              <div className="rounded-2xl dark-surface p-4">
                <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">Venue</p>
                <p className="mt-1 font-bold text-[#F4F0E9]">
                  {assignment?.eventId?.venue || '—'}
                </p>
              </div>
              <div className="rounded-2xl dark-surface p-4">
                <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">Assigned Gates</p>
                <p className="mt-1 font-bold text-[#F4F0E9]">
                  {gates.length > 0 ? gates.map((g) => g.name).join(', ') : 'All Event Gates'}
                </p>
              </div>
              <div className="rounded-2xl dark-surface p-4">
                <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">
                  Verified Scans Completed
                </p>
                <p className="mt-1 font-heading text-2xl font-extrabold text-[#42BDB0]">
                  {assignment?.scansCount || 0}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl bg-[#42BDB0]/15 border border-[#42BDB0]/30 p-4 text-xs text-[#42BDB0]">
              <ShieldCheck className="h-5 w-5 shrink-0" />
              <div>
                <p className="font-bold">Event &amp; Gate Isolation Active</p>
                <p className="mt-0.5 text-[#F4F0E9]/80">
                  Permissions: QR Scanning ({assignment.permissions?.canScan !== false ? 'Enabled' : 'Disabled'}),
                  Manual Lookup ({assignment.permissions?.canManualLookup !== false ? 'Enabled' : 'Disabled'}),
                  Offline Sync ({assignment.permissions?.canSyncOffline !== false ? 'Enabled' : 'Disabled'}).
                </p>
              </div>
            </div>
          </BentoCard>
        )}
      </FadeUp>
    </PageShell>
  );
}
