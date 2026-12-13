import { useEffect, useState } from 'react';
import { PageShell } from '../components/layout/PageShell';
import { BentoCard, FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { usePreviewSession } from '../app/SessionContext';
import { useManagedEvents } from '../hooks/useManagedEvents';
import { useToast } from '../app/ToastContext';
import { apiFetch } from '../services/api';

export function AdminSettingsPage() {
  const { organizations, loadProfile } = usePreviewSession();
  const { events, selectedEvent, selectedEventId, setSelectedEventId, reloadEvents } =
    useManagedEvents();
  const { showToast } = useToast();

  const org = organizations[0] || null;

  const [orgForm, setOrgForm] = useState({
    name: org?.name || '',
    description: org?.description || '',
    timezone: org?.settings?.timezone || 'Asia/Kolkata',
  });
  const [eventForm, setEventForm] = useState({
    status: selectedEvent?.status || 'published',
    capacity: selectedEvent?.capacity || 100,
    offlinePolicy: selectedEvent?.offlinePolicy || 'provisional',
    registrationOpen: selectedEvent?.registrationSettings?.registrationOpen ?? true,
    preventDuplicateEmail: selectedEvent?.registrationSettings?.preventDuplicateEmail ?? true,
    banner: selectedEvent?.banner || '',
  });

  useEffect(() => {
    if (org) {
      setOrgForm({
        name: org.name || '',
        description: org.description || '',
        timezone: org.settings?.timezone || 'Asia/Kolkata',
      });
    }
  }, [org]);

  useEffect(() => {
    if (selectedEvent) {
      setEventForm({
        status: selectedEvent.status || 'published',
        capacity: selectedEvent.capacity || 100,
        offlinePolicy: selectedEvent.offlinePolicy || 'provisional',
        registrationOpen: selectedEvent.registrationSettings?.registrationOpen ?? true,
        preventDuplicateEmail: selectedEvent.registrationSettings?.preventDuplicateEmail ?? true,
        banner: selectedEvent.banner || '',
      });
    }
  }, [selectedEvent]);

  const saveOrg = async (e) => {
    e.preventDefault();
    if (!org) return;
    try {
      await apiFetch(`/api/organizations/${org._id}`, {
        method: 'PATCH',
        body: {
          name: orgForm.name.trim(),
          description: orgForm.description.trim(),
          settings: { timezone: orgForm.timezone.trim() },
        },
      });
      await loadProfile();
      showToast({ title: 'Organization Settings Saved', tone: 'success' });
    } catch (err) {
      showToast({ title: 'Save Failed', description: err.message, tone: 'error' });
    }
  };

  const saveEvent = async (e) => {
    e.preventDefault();
    if (!selectedEventId) return;
    try {
      await apiFetch(`/api/events/${selectedEventId}`, {
        method: 'PATCH',
        body: {
          status: eventForm.status,
          capacity: Number(eventForm.capacity),
          offlinePolicy: eventForm.offlinePolicy,
          banner: eventForm.banner.trim(),
          registrationSettings: {
            registrationOpen: eventForm.registrationOpen,
            preventDuplicateEmail: eventForm.preventDuplicateEmail,
          },
        },
      });
      await reloadEvents();
      showToast({ title: 'Event Settings Saved', tone: 'success' });
    } catch (err) {
      showToast({ title: 'Save Failed', description: err.message, tone: 'error' });
    }
  };

  const inputClass =
    'w-full rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-4 py-2.5 text-sm text-[#F4F0E9] outline-none focus:border-[#FF7043]';

  return (
    <PageShell>
      <FadeUp className="space-y-6">
        <div>
          <span className="rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
            Workspace Configuration
          </span>
          <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">Settings</h1>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <BentoCard className="p-6">
            <h2 className="font-heading text-xl font-extrabold text-[#F4F0E9] mb-4">
              Organization Settings
            </h2>
            <form onSubmit={saveOrg} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-[#A7A9AE] mb-1.5">
                  Organization Name
                </label>
                <input
                  type="text"
                  value={orgForm.name}
                  onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-[#A7A9AE] mb-1.5">
                  Description
                </label>
                <input
                  type="text"
                  value={orgForm.description}
                  onChange={(e) => setOrgForm({ ...orgForm, description: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-[#A7A9AE] mb-1.5">
                  Timezone
                </label>
                <input
                  type="text"
                  value={orgForm.timezone}
                  onChange={(e) => setOrgForm({ ...orgForm, timezone: e.target.value })}
                  className={inputClass}
                />
              </div>
              <PillButton type="submit" variant="primary" disabled={!org}>
                Save Organization
              </PillButton>
            </form>
          </BentoCard>

          <BentoCard className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="font-heading text-xl font-extrabold text-[#F4F0E9]">
                Event Settings
              </h2>
              {events.length > 0 && (
                <select
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                  className="rounded-full border border-[#F4F0E9]/10 bg-[#101114] px-3 py-1.5 text-xs font-bold text-[#F4F0E9] outline-none"
                >
                  {events.map((e) => (
                    <option key={e._id} value={e._id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {selectedEvent ? (
              <form onSubmit={saveEvent} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-bold uppercase text-[#A7A9AE] mb-1.5">
                      Event Status
                    </label>
                    <select
                      value={eventForm.status}
                      onChange={(e) => setEventForm({ ...eventForm, status: e.target.value })}
                      className={inputClass}
                    >
                      <option value="draft">Draft</option>
                      <option value="published">Published</option>
                      <option value="ongoing">Ongoing</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-[#A7A9AE] mb-1.5">
                      Max Capacity
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={eventForm.capacity}
                      onChange={(e) => setEventForm({ ...eventForm, capacity: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-[#A7A9AE] mb-1.5">
                    Offline Admission Policy
                  </label>
                  <select
                    aria-label="Offline admission policy"
                    value={eventForm.offlinePolicy}
                    onChange={(e) => setEventForm({ ...eventForm, offlinePolicy: e.target.value })}
                    className={inputClass}
                  >
                    <option value="provisional">
                      Provisional Mode — Allow locally verified tickets &amp; sync conflicts later
                    </option>
                    <option value="strict">
                      Strict Mode — Deny entry when server connectivity is unavailable
                    </option>
                  </select>
                  <p className="mt-1 text-[11px] text-[#A7A9AE]">
                    {eventForm.offlinePolicy === 'strict'
                      ? 'Strict Mode blocks all offline check-ins until server verification is available.'
                      : 'Provisional Mode caches offline verification keys; cross-device duplicates are flagged upon sync.'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-[#A7A9AE] mb-1.5">
                    Banner Image URL
                  </label>
                  <input
                    type="text"
                    value={eventForm.banner}
                    onChange={(e) => setEventForm({ ...eventForm, banner: e.target.value })}
                    placeholder="https://..."
                    className={inputClass}
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-bold text-[#F4F0E9]">
                  <input
                    type="checkbox"
                    checked={eventForm.registrationOpen}
                    onChange={(e) =>
                      setEventForm({ ...eventForm, registrationOpen: e.target.checked })
                    }
                  />
                  Accepting new registrations
                </label>

                <label className="flex items-center gap-2 text-xs font-bold text-[#F4F0E9]">
                  <input
                    type="checkbox"
                    checked={eventForm.preventDuplicateEmail}
                    onChange={(e) =>
                      setEventForm({ ...eventForm, preventDuplicateEmail: e.target.checked })
                    }
                  />
                  Prevent duplicate registrations per email
                </label>

                <PillButton type="submit" variant="primary">
                  Save Event Settings
                </PillButton>
              </form>
            ) : (
              <p className="text-xs text-[#A7A9AE]">Select or create an event to configure settings.</p>
            )}
          </BentoCard>
        </div>
      </FadeUp>
    </PageShell>
  );
}
