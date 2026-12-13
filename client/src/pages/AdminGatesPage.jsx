import { useCallback, useEffect, useState } from 'react';
import { Plus, Radio, Users } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import {
  BentoCard,
  EmptyState,
  FadeUp,
  PillButton,
  SkeletonBlock,
} from '../components/common/MotionPrimitives';
import { EventSwitcher } from '../components/admin/EventSwitcher';
import { useManagedEvents } from '../hooks/useManagedEvents';
import { useEventSocket } from '../hooks/useEventSocket';
import { useToast } from '../app/ToastContext';
import { apiFetch } from '../services/api';

export function AdminGatesPage() {
  const { showToast } = useToast();
  const { events, selectedEventId, setSelectedEventId } = useManagedEvents();

  const [gates, setGates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [newGateName, setNewGateName] = useState('');
  const [newGateLocation, setNewGateLocation] = useState('');

  const loadGates = useCallback(async () => {
    if (!selectedEventId) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch(`/api/events/${selectedEventId}/gates`);
      setGates(data.gates || []);
    } catch (err) {
      setError(err.message || 'Unable to load gates');
    } finally {
      setLoading(false);
    }
  }, [selectedEventId]);

  useEffect(() => {
    loadGates();
  }, [loadGates]);

  useEventSocket(selectedEventId, {
    'gate:activity': () => loadGates(),
    'scan:logged': () => loadGates(),
    'sync:completed': () => loadGates(),
  });

  const handleAddGate = async (e) => {
    e.preventDefault();
    if (!selectedEventId || !newGateName.trim()) return;
    try {
      await apiFetch(`/api/events/${selectedEventId}/gates`, {
        method: 'POST',
        body: { name: newGateName.trim(), location: newGateLocation.trim() },
      });
      setNewGateName('');
      setNewGateLocation('');
      loadGates();
      showToast({ title: 'Gate Added', tone: 'success' });
    } catch (err) {
      showToast({ title: 'Failed to Add Gate', description: err.message, tone: 'error' });
    }
  };

  const updateGateStatus = async (gate, status) => {
    try {
      await apiFetch(`/api/events/${selectedEventId}/gates/${gate._id}`, {
        method: 'PATCH',
        body: { status },
      });
      loadGates();
      showToast({ title: `${gate.name} set to ${status}`, tone: 'success' });
    } catch (err) {
      showToast({ title: 'Update Failed', description: err.message, tone: 'error' });
    }
  };

  const inputClass =
    'rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-4 py-2.5 text-sm text-[#F4F0E9] placeholder:text-[#A7A9AE]/60 outline-none focus:border-[#FF7043]';

  return (
    <PageShell>
      <FadeUp className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
              Gate Management
            </span>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">
              Event Entry Gates
            </h1>
          </div>

          <EventSwitcher
            events={events}
            selectedEventId={selectedEventId}
            onChange={setSelectedEventId}
          />
        </div>

        <BentoCard className="p-5">
          <form onSubmit={handleAddGate} className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={newGateName}
              onChange={(e) => setNewGateName(e.target.value)}
              placeholder="Custom gate label (e.g., VIP Entry, Backstage)"
              className={inputClass}
            />
            <input
              type="text"
              value={newGateLocation}
              onChange={(e) => setNewGateLocation(e.target.value)}
              placeholder="Location description"
              className={inputClass}
            />
            <PillButton type="submit" variant="primary" disabled={!selectedEventId}>
              <Plus className="h-4 w-4" />
              Add Gate
            </PillButton>
          </form>
        </BentoCard>

        {error && (
          <div className="flex items-center justify-between rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#EF4444]">
            <span>{error}</span>
            <button type="button" onClick={loadGates} className="font-bold underline">
              Retry
            </button>
          </div>
        )}

        {loading && gates.length === 0 ? (
          <div className="grid gap-5 md:grid-cols-2">
            <SkeletonBlock className="h-44 rounded-3xl" />
            <SkeletonBlock className="h-44 rounded-3xl" />
          </div>
        ) : gates.length === 0 ? (
          <EmptyState
            title="No gates configured"
            description="Create an entry gate above to route attendees and assign volunteers."
          />
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {gates.map((gate) => (
              <BentoCard key={gate._id} className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-heading text-xl font-extrabold text-[#F4F0E9]">
                      {gate.name}
                    </h2>
                    <p className="text-xs text-[#A7A9AE]">{gate.location || 'Event Entrance'}</p>
                  </div>
                  <select
                    aria-label={`Gate status for ${gate.name}`}
                    value={gate.status}
                    onChange={(e) => updateGateStatus(gate, e.target.value)}
                    className={`rounded-full px-3 py-1 text-xs font-bold uppercase outline-none cursor-pointer ${
                      gate.status === 'open'
                        ? 'bg-[#22C55E]/20 text-[#22C55E]'
                        : gate.status === 'paused'
                          ? 'bg-[#FF7043]/20 text-[#FF7043]'
                          : 'bg-[#EF4444]/20 text-[#EF4444]'
                    }`}
                  >
                    <option value="open">Open</option>
                    <option value="paused">Paused</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
                  <div className="rounded-2xl dark-surface p-3">
                    <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Total Scans</p>
                    <p className="mt-0.5 font-heading text-lg font-extrabold text-[#F4F0E9]">
                      {gate.totalScans ?? 0}
                    </p>
                  </div>
                  <div className="rounded-2xl dark-surface p-3">
                    <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Approved</p>
                    <p className="mt-0.5 font-heading text-lg font-extrabold text-[#22C55E]">
                      {gate.approvedEntries ?? 0}
                    </p>
                  </div>
                  <div className="rounded-2xl dark-surface p-3">
                    <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Rejected</p>
                    <p className="mt-0.5 font-heading text-lg font-extrabold text-[#EF4444]">
                      {gate.rejectedScans ?? 0}
                    </p>
                  </div>
                  <div className="rounded-2xl dark-surface p-3">
                    <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Conflicts</p>
                    <p className="mt-0.5 font-heading text-lg font-extrabold text-[#FF7043]">
                      {gate.pendingConflicts ?? 0}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A7A9AE] pt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-[#42BDB0]" />
                    {gate.assignedVolunteersCount || 0} assigned
                    {gate.assignedVolunteerNames?.length > 0
                      ? ` (${gate.assignedVolunteerNames.join(', ')})`
                      : ''}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 font-bold ${
                      gate.connectedDevicesCount > 0 ? 'text-[#22C55E]' : 'text-[#A7A9AE]'
                    }`}
                  >
                    <Radio className="h-3.5 w-3.5" />
                    {gate.connectedDevicesCount > 0
                      ? `${gate.connectedDevicesCount} online`
                      : 'No active stream'}
                  </span>
                </div>
              </BentoCard>
            ))}
          </div>
        )}
      </FadeUp>
    </PageShell>
  );
}
