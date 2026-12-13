import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Archive,
  CheckCircle2,
  ClipboardList,
  Copy,
  Edit3,
  Lock,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import {
  AnimatedCounter,
  BentoCard,
  EmptyState,
  FadeUp,
  PillButton,
  SkeletonBlock,
} from '../components/common/MotionPrimitives';
import { EventSwitcher } from '../components/admin/EventSwitcher';
import { usePreviewSession } from '../app/SessionContext';
import { useToast } from '../app/ToastContext';
import { useManagedEvents } from '../hooks/useManagedEvents';
import { useEventSocket } from '../hooks/useEventSocket';
import { apiFetch } from '../services/api';

function isRedundantNameLabel(label = '') {
  const norm = String(label)
    .trim()
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim();
  return ['name', 'full name', 'attendee name', 'your name', 'student name', 'participant name'].includes(
    norm
  );
}

const BRAND_COLORS = ['#FF7043', '#42BDB0', '#22C55E', '#FFC857', '#B8A9FF'];

function toLocalDateTimeInput(dateValue) {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  const offsetMs = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
}

function defaultFormState(defaultOrganizerName = '') {
  return {
    name: '',
    organizerName: defaultOrganizerName,
    category: '',
    description: '',
    banner: '',
    venue: '',
    capacity: '',
    startTime: toLocalDateTimeInput(Date.now() + 24 * 3600_000),
    endTime: toLocalDateTimeInput(Date.now() + 72 * 3600_000),
    registrationEnd: toLocalDateTimeInput(Date.now() + 48 * 3600_000),
    accentColor: '#FF7043',
    logo: '',
    entryInstructions: 'Present this QR ticket at your assigned entry gate along with valid ID.',
    preventDuplicateEmail: true,
    offlinePolicy: 'provisional',
    gatesText: '',
  };
}

export function AdminDashboardPage() {
  const { organizations } = usePreviewSession();
  const { showToast } = useToast();
  const {
    events,
    selectedEvent,
    selectedEventId,
    setSelectedEventId,
    loading: loadingEvents,
    reloadEvents,
  } = useManagedEvents();

  const [overview, setOverview] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');

  const [builderMode, setBuilderMode] = useState(null); // null | 'create' | 'edit'
  const [eventForm, setEventForm] = useState(defaultFormState);
  const [customFields, setCustomFields] = useState([]);

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiFetch('/api/events/overview');
      setOverview(data.overview || null);
    } catch {
      setOverview(null);
    }
  }, []);

  const loadAnalytics = useCallback(async () => {
    if (!selectedEventId) {
      setAnalytics(null);
      return;
    }
    setLoadingAnalytics(true);
    setAnalyticsError('');
    try {
      const data = await apiFetch(`/api/events/${selectedEventId}/analytics`);
      setAnalytics(data);
    } catch (err) {
      setAnalytics(null);
      setAnalyticsError(err.message || 'Unable to load event analytics');
    } finally {
      setLoadingAnalytics(false);
    }
  }, [selectedEventId]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, events.length]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEventSocket(selectedEventId, {
    'scan:logged': () => {
      loadAnalytics();
      loadOverview();
    },
    'registration:created': () => {
      loadAnalytics();
      loadOverview();
    },
    'sync:completed': () => {
      loadAnalytics();
      loadOverview();
    },
    'conflict:resolved': () => {
      loadAnalytics();
      loadOverview();
    },
    'volunteer:activity': () => loadAnalytics(),
    'gate:activity': () => loadAnalytics(),
    'conflict:detected': () => {
      loadAnalytics();
      loadOverview();
      showToast({
        title: 'Offline Conflict Detected',
        description: 'Review duplicate offline admission in Attendance',
        tone: 'error',
      });
    },
  });

  const openCreateBuilder = () => {
    setEventForm(defaultFormState(organizations[0]?.name || ''));
    setCustomFields([]);
    setBuilderMode('create');
  };

  const openEditBuilder = () => {
    if (!selectedEvent) return;
    setEventForm({
      name: selectedEvent.name || '',
      organizerName: selectedEvent.organizerName || organizations[0]?.name || '',
      category: selectedEvent.category || '',
      description: selectedEvent.description || '',
      banner: selectedEvent.banner || '',
      venue: selectedEvent.venue || '',
      capacity: selectedEvent.capacity || '',
      startTime: selectedEvent.startTime ? toLocalDateTimeInput(selectedEvent.startTime) : '',
      endTime: selectedEvent.endTime ? toLocalDateTimeInput(selectedEvent.endTime) : '',
      registrationEnd: selectedEvent.registrationEnd
        ? toLocalDateTimeInput(selectedEvent.registrationEnd)
        : '',
      accentColor: selectedEvent.ticketBranding?.accentColor || '#FF7043',
      logo: selectedEvent.ticketBranding?.logo || '',
      entryInstructions:
        selectedEvent.ticketConfig?.entryInstructions ||
        'Present this QR ticket at your assigned entry gate along with valid ID.',
      preventDuplicateEmail: selectedEvent.registrationSettings?.preventDuplicateEmail ?? true,
      offlinePolicy: selectedEvent.offlinePolicy || 'provisional',
      gatesText: '',
    });
    setCustomFields(
      (selectedEvent.customFields || []).map((field) => ({
        ...field,
        optionsText: Array.isArray(field.options) ? field.options.join(', ') : '',
      }))
    );
    setBuilderMode('edit');
  };

  const addCustomField = () => {
    setCustomFields((prev) => [
      ...prev,
      {
        key: `field_${prev.length + 1}`,
        label: '',
        type: 'text',
        required: false,
        options: [],
        optionsText: '',
      },
    ]);
  };

  const handleSaveEvent = async (e) => {
    e.preventDefault();
    const orgId = organizations[0]?._id;
    if (!eventForm.name.trim() || !eventForm.venue.trim() || !eventForm.capacity) {
      showToast({
        title: 'Missing Event Details',
        description: 'Event name, venue, and maximum capacity are required.',
        tone: 'error',
      });
      return;
    }

    const cleanFields = customFields
      .filter((f) => f.label.trim().length > 0 && !isRedundantNameLabel(f.label))
      .map((f, idx) => ({
        key:
          f.key.trim().replace(/[^a-zA-Z0-9_]/g, '') ||
          f.label.toLowerCase().replace(/[^a-z0-9]+/g, '_') ||
          `field_${idx}`,
        label: f.label.trim(),
        type: f.type,
        required: Boolean(f.required),
        options:
          f.type === 'select'
            ? String(f.optionsText ?? (f.options || []).join(','))
                .split(',')
                .map((opt) => opt.trim())
                .filter(Boolean)
            : [],
      }));

    try {
      if (builderMode === 'edit' && selectedEventId) {
        await apiFetch(`/api/events/${selectedEventId}`, {
          method: 'PATCH',
          body: {
            name: eventForm.name.trim(),
            organizerName: eventForm.organizerName.trim(),
            category: eventForm.category.trim(),
            description: eventForm.description.trim(),
            banner: eventForm.banner.trim(),
            venue: eventForm.venue.trim(),
            capacity: Number(eventForm.capacity),
            startTime: new Date(eventForm.startTime).toISOString(),
            endTime: new Date(eventForm.endTime).toISOString(),
            registrationEnd: new Date(eventForm.registrationEnd).toISOString(),
            customFields: cleanFields,
            registrationSettings: {
              preventDuplicateEmail: eventForm.preventDuplicateEmail,
            },
            ticketBranding: {
              logo: eventForm.logo.trim(),
              accentColor: eventForm.accentColor,
            },
            ticketConfig: {
              entryInstructions: eventForm.entryInstructions.trim(),
            },
            offlinePolicy: eventForm.offlinePolicy,
          },
        });
        setBuilderMode(null);
        await reloadEvents();
        loadOverview();
        loadAnalytics();
        showToast({ title: 'Event Updated', tone: 'success' });
        return;
      }

      if (!orgId) {
        showToast({
          title: 'Organization Required',
          description: 'Please reload or sign in again with an organizer account.',
          tone: 'error',
        });
        return;
      }
      const gates = eventForm.gatesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const data = await apiFetch('/api/events', {
        method: 'POST',
        body: {
          organizationId: orgId,
          name: eventForm.name.trim(),
          organizerName: eventForm.organizerName.trim(),
          category: eventForm.category.trim(),
          description: eventForm.description.trim(),
          banner: eventForm.banner.trim(),
          venue: eventForm.venue.trim(),
          capacity: Number(eventForm.capacity),
          startTime: new Date(eventForm.startTime).toISOString(),
          endTime: new Date(eventForm.endTime).toISOString(),
          registrationEnd: new Date(eventForm.registrationEnd).toISOString(),
          customFields: cleanFields,
          registrationSettings: {
            preventDuplicateEmail: eventForm.preventDuplicateEmail,
            registrationOpen: true,
          },
          ticketBranding: {
            logo: eventForm.logo.trim(),
            accentColor: eventForm.accentColor,
          },
          ticketConfig: {
            entryInstructions: eventForm.entryInstructions.trim(),
          },
          offlinePolicy: eventForm.offlinePolicy,
          gates: gates.length > 0 ? gates : ['Main Entry'],
        },
      });
      setBuilderMode(null);
      await reloadEvents();
      loadOverview();
      setSelectedEventId(data.event._id);
      showToast({ title: 'Event Created', description: data.event.name, tone: 'success' });
    } catch (err) {
      showToast({ title: 'Save Failed', description: err.message, tone: 'error' });
    }
  };

  const applyLifecycleUpdate = async (patchBody, toastTitle) => {
    if (!selectedEventId) return;
    try {
      await apiFetch(`/api/events/${selectedEventId}`, {
        method: 'PATCH',
        body: patchBody,
      });
      await reloadEvents();
      loadOverview();
      showToast({ title: toastTitle, tone: 'success' });
    } catch (err) {
      showToast({ title: 'Update Failed', description: err.message, tone: 'error' });
    }
  };

  const shareUrl = selectedEvent
    ? `${window.location.origin}/register/${selectedEvent.slug}`
    : '';

  const copyShareUrl = () => {
    if (!shareUrl) return;
    navigator.clipboard?.writeText(shareUrl);
    showToast({ title: 'Registration URL Copied', description: shareUrl, tone: 'success' });
  };

  const summary = analytics?.summary;
  const presence = analytics?.presence;
  const gateStats = analytics?.gateStats || [];
  const recentScans = analytics?.recentScans || [];
  const maxGateCheckedIn = Math.max(...gateStats.map((g) => g.checkedIn), 1);

  const inputClass =
    'rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-4 py-2.5 text-sm text-[#F4F0E9] placeholder:text-[#A7A9AE]/60 outline-none focus:border-[#FF7043]';

  return (
    <PageShell>
      <FadeUp className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
              {organizations[0]?.name || 'Organizer Workspace'}
            </span>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9] sm:text-4xl">
              My Events &amp; Analytics
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <EventSwitcher
              events={events}
              selectedEventId={selectedEventId}
              onChange={setSelectedEventId}
            />

            <PillButton
              variant="secondary"
              onClick={() => (builderMode ? setBuilderMode(null) : openCreateBuilder())}
            >
              {builderMode ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4 text-[#FF7043]" />}
              {builderMode ? 'Close Builder' : 'Create Event'}
            </PillButton>

            {selectedEvent && (
              <Link to="/admin/reports">
                <PillButton variant="primary">Export Reports</PillButton>
              </Link>
            )}
          </div>
        </div>

        {/* Organizer Multi-Event Portfolio Overview (Actual Backend Data) */}
        {overview && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              { label: 'Total Events', val: overview.totalEvents, accent: 'text-[#F4F0E9]' },
              { label: 'Upcoming', val: overview.upcomingEvents, accent: 'text-[#42BDB0]' },
              { label: 'Active', val: overview.activeEvents, accent: 'text-[#22C55E]' },
              { label: 'Completed', val: overview.completedEvents, accent: 'text-[#A7A9AE]' },
              { label: 'All Registrations', val: overview.totalRegistrations, accent: 'text-[#FF7043]' },
              { label: 'All Check-Ins', val: overview.confirmedCheckIns, accent: 'text-[#22C55E]' },
              { label: 'Pending Sync', val: overview.pendingOfflineSync, accent: 'text-[#EF4444]' },
            ].map((item) => (
              <div key={item.label} className="rounded-2xl dark-card px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#A7A9AE] truncate">
                  {item.label}
                </p>
                <p className={`mt-1 font-heading text-xl font-extrabold ${item.accent}`}>
                  <AnimatedCounter value={item.val} />
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Dynamic Event Creation / Editing Configurator */}
        {builderMode && (
          <BentoCard className="p-6">
            <h2 className="font-heading text-xl font-extrabold text-[#F4F0E9] mb-4">
              {builderMode === 'edit'
                ? `Edit Event: ${selectedEvent?.name}`
                : 'Create Event & Registration Form'}
            </h2>
            <form onSubmit={handleSaveEvent} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input
                  type="text"
                  required
                  placeholder="Event name *"
                  value={eventForm.name}
                  onChange={(e) => setEventForm({ ...eventForm, name: e.target.value })}
                  className={inputClass}
                />
                <input
                  type="text"
                  placeholder="Organization or organizer name"
                  value={eventForm.organizerName}
                  onChange={(e) => setEventForm({ ...eventForm, organizerName: e.target.value })}
                  className={inputClass}
                />
                <div>
                  <input
                    type="text"
                    list="event-category-suggestions"
                    placeholder="Event category (optional)"
                    value={eventForm.category}
                    onChange={(e) => setEventForm({ ...eventForm, category: e.target.value })}
                    className={`${inputClass} w-full`}
                  />
                  <datalist id="event-category-suggestions">
                    <option value="College Fest" />
                    <option value="Concert" />
                    <option value="Live Show" />
                    <option value="Workshop" />
                    <option value="Conference" />
                    <option value="Sports Event" />
                    <option value="Exhibition" />
                    <option value="Private Party" />
                    <option value="Community" />
                  </datalist>
                </div>
                <input
                  type="text"
                  required
                  placeholder="Venue *"
                  value={eventForm.venue}
                  onChange={(e) => setEventForm({ ...eventForm, venue: e.target.value })}
                  className={inputClass}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Event banner image URL (optional)"
                  value={eventForm.banner}
                  onChange={(e) => setEventForm({ ...eventForm, banner: e.target.value })}
                  className={inputClass}
                />
                <input
                  type="text"
                  placeholder="Short event description"
                  value={eventForm.description}
                  onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })}
                  className={inputClass}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#A7A9AE] mb-1">
                    Event Start
                  </label>
                  <input
                    type="datetime-local"
                    value={eventForm.startTime}
                    onChange={(e) => setEventForm({ ...eventForm, startTime: e.target.value })}
                    className={`${inputClass} w-full text-xs`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#A7A9AE] mb-1">
                    Event End
                  </label>
                  <input
                    type="datetime-local"
                    value={eventForm.endTime}
                    onChange={(e) => setEventForm({ ...eventForm, endTime: e.target.value })}
                    className={`${inputClass} w-full text-xs`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#A7A9AE] mb-1">
                    Registration Closes
                  </label>
                  <input
                    type="datetime-local"
                    value={eventForm.registrationEnd}
                    onChange={(e) =>
                      setEventForm({ ...eventForm, registrationEnd: e.target.value })
                    }
                    className={`${inputClass} w-full text-xs`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#A7A9AE] mb-1">
                    Max Capacity *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    placeholder="e.g. 500"
                    value={eventForm.capacity}
                    onChange={(e) => setEventForm({ ...eventForm, capacity: e.target.value })}
                    className={`${inputClass} w-full text-xs`}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                {builderMode === 'create' ? (
                  <input
                    type="text"
                    placeholder="Entry gates (comma-separated)"
                    value={eventForm.gatesText}
                    onChange={(e) => setEventForm({ ...eventForm, gatesText: e.target.value })}
                    className={inputClass}
                  />
                ) : (
                  <input
                    type="text"
                    placeholder="Branding badge logo text"
                    value={eventForm.logo}
                    onChange={(e) => setEventForm({ ...eventForm, logo: e.target.value })}
                    className={inputClass}
                  />
                )}
                <input
                  type="text"
                  placeholder="PDF entry instructions"
                  value={eventForm.entryInstructions}
                  onChange={(e) =>
                    setEventForm({ ...eventForm, entryInstructions: e.target.value })
                  }
                  className={inputClass}
                />
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#A7A9AE]">Brand Accent:</span>
                  {BRAND_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setEventForm({ ...eventForm, accentColor: hex })}
                      className={`h-6 w-6 rounded-full border-2 ${
                        eventForm.accentColor === hex
                          ? 'border-[#F4F0E9] scale-110'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div className="rounded-3xl dark-surface p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase text-[#A7A9AE]">
                    Custom Registration Fields (Configured per Event)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={addCustomField}
                      className="rounded-full bg-[#42BDB0] px-3 py-1 text-[11px] font-bold text-[#101114]"
                    >
                      + Add Field
                    </button>
                  </div>
                </div>

                {customFields.length === 0 && (
                  <p className="text-xs text-[#A7A9AE]">
                    Attendees provide Full Name, Email, and Account Password by default. Click + Add Field to request extra details (e.g., phone, ID, department, organization).
                  </p>
                )}

                {customFields.map((field, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-5 items-center">
                    <input
                      type="text"
                      placeholder="Field label"
                      value={field.label}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCustomFields((prev) =>
                          prev.map((f, i) => (i === idx ? { ...f, label: val } : f))
                        );
                      }}
                      className="rounded-xl border border-[#F4F0E9]/10 bg-[#101114] px-3 py-2 text-xs text-[#F4F0E9] outline-none"
                    />
                    <select
                      value={field.type}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCustomFields((prev) =>
                          prev.map((f, i) => (i === idx ? { ...f, type: val } : f))
                        );
                      }}
                      className="rounded-xl border border-[#F4F0E9]/10 bg-[#101114] px-3 py-2 text-xs text-[#F4F0E9] outline-none"
                    >
                      <option value="text">Text</option>
                      <option value="phone">Phone</option>
                      <option value="number">Number</option>
                      <option value="email">Email</option>
                      <option value="select">Dropdown</option>
                    </select>
                    {field.type === 'select' ? (
                      <input
                        type="text"
                        placeholder="Options (comma-separated)"
                        value={field.optionsText ?? (field.options || []).join(', ')}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomFields((prev) =>
                            prev.map((f, i) => (i === idx ? { ...f, optionsText: val } : f))
                          );
                        }}
                        className="rounded-xl border border-[#F4F0E9]/10 bg-[#101114] px-3 py-2 text-xs text-[#F4F0E9] outline-none"
                      />
                    ) : (
                      <span className="text-[11px] text-[#A7A9AE] px-1">Single input field</span>
                    )}
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#F4F0E9]">
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setCustomFields((prev) =>
                            prev.map((f, i) => (i === idx ? { ...f, required: checked } : f))
                          );
                        }}
                      />
                      Required
                    </label>
                    <button
                      type="button"
                      onClick={() => setCustomFields((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#EF4444]"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  </div>
                ))}

                <label className="flex items-center gap-2 pt-2 text-xs font-bold text-[#F4F0E9]">
                  <input
                    type="checkbox"
                    checked={eventForm.preventDuplicateEmail}
                    onChange={(e) =>
                      setEventForm({ ...eventForm, preventDuplicateEmail: e.target.checked })
                    }
                  />
                  Prevent duplicate registrations per email address
                </label>

                <div>
                  <label className="block text-xs font-bold uppercase text-[#A7A9AE] mb-1.5 mt-2">
                    Offline Admission Policy
                  </label>
                  <select
                    value={eventForm.offlinePolicy}
                    onChange={(e) => setEventForm({ ...eventForm, offlinePolicy: e.target.value })}
                    className={`w-full ${inputClass}`}
                  >
                    <option value="provisional">
                      Provisional Mode (Allow local QR signature verification offline)
                    </option>
                    <option value="strict">
                      Strict Mode (Require live server verification for admission)
                    </option>
                  </select>
                </div>
              </div>

              <PillButton type="submit" variant="primary">
                {builderMode === 'edit' ? 'Save Event Changes' : 'Publish Event & Generate Registration URL'}
              </PillButton>
            </form>
          </BentoCard>
        )}

        {loadingEvents ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SkeletonBlock className="h-28 rounded-3xl" />
            <SkeletonBlock className="h-28 rounded-3xl" />
            <SkeletonBlock className="h-28 rounded-3xl" />
            <SkeletonBlock className="h-28 rounded-3xl" />
          </div>
        ) : events.length === 0 ? (
          <EmptyState
            title="Your events will appear here once you create your first event."
            description="Create any event—festival, concert, workshop, conference, corporate gathering, or private event—to generate its shareable registration URL and QR ticketing."
            action={
              <PillButton variant="primary" onClick={openCreateBuilder}>
                <Plus className="h-4 w-4" />
                Create Your First Event
              </PillButton>
            }
          />
        ) : (
          <>
            {/* Selected Event Management Header & Lifecycle Controls */}
            {selectedEvent && (
              <div className="rounded-3xl dark-card px-5 py-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    {selectedEvent.banner && (
                      <img
                        src={selectedEvent.banner}
                        alt={selectedEvent.name}
                        className="h-12 w-20 rounded-xl object-cover shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold uppercase text-[#42BDB0]">
                        {selectedEvent.category
                          ? `${selectedEvent.category.replace(/_/g, ' ')} • `
                          : ''}
                        {selectedEvent.offlinePolicy === 'strict'
                          ? 'Strict Offline Policy'
                          : 'Provisional Offline Policy'}
                      </p>
                      <p className="font-mono text-xs font-bold truncate text-[#F4F0E9]">
                        {shareUrl}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3 py-1.5 text-xs font-semibold text-[#42BDB0]">
                      <Radio className="h-3.5 w-3.5" />
                      {presence?.totalConnected || 0} live scanners
                    </span>
                    <PillButton
                      variant="secondary"
                      className="px-3.5 py-1.5 text-xs"
                      onClick={copyShareUrl}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy Link
                    </PillButton>
                    <Link
                      to={`/register/${selectedEvent.slug}`}
                      className="rounded-full bg-[#FF7043] px-3.5 py-1.5 text-xs font-bold text-[#101114]"
                    >
                      Open Form
                    </Link>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[#F4F0E9]/10 pt-3 text-xs">
                  <button
                    type="button"
                    onClick={openEditBuilder}
                    className="inline-flex items-center gap-1 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3 py-1.5 font-bold text-[#F4F0E9] hover:border-[#42BDB0]"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[#42BDB0]" />
                    Edit Event
                  </button>

                  {selectedEvent.status === 'draft' ? (
                    <button
                      type="button"
                      onClick={() => applyLifecycleUpdate({ status: 'published' }, 'Event Published')}
                      className="rounded-full bg-[#22C55E]/20 px-3 py-1.5 font-bold text-[#22C55E]"
                    >
                      Publish Event
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => applyLifecycleUpdate({ status: 'draft' }, 'Event Unpublished')}
                      className="rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3 py-1.5 font-bold text-[#A7A9AE]"
                    >
                      Unpublish (Draft)
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      applyLifecycleUpdate(
                        {
                          registrationSettings: {
                            registrationOpen: !(
                              selectedEvent.registrationSettings?.registrationOpen ?? true
                            ),
                          },
                        },
                        selectedEvent.registrationSettings?.registrationOpen === false
                          ? 'Registrations Reopened'
                          : 'Registrations Closed'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3 py-1.5 font-bold text-[#F4F0E9]"
                  >
                    <Lock className="h-3.5 w-3.5 text-[#FF7043]" />
                    {selectedEvent.registrationSettings?.registrationOpen === false
                      ? 'Reopen Registrations'
                      : 'Close Registrations'}
                  </button>

                  {selectedEvent.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => applyLifecycleUpdate({ status: 'archived' }, 'Event Archived')}
                      className="inline-flex items-center gap-1 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3 py-1.5 font-bold text-[#A7A9AE]"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      Archive
                    </button>
                  )}

                  {selectedEvent.status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => applyLifecycleUpdate({ status: 'cancelled' }, 'Event Cancelled')}
                      className="rounded-full bg-[#EF4444]/15 px-3 py-1.5 font-bold text-[#EF4444]"
                    >
                      Cancel Event
                    </button>
                  )}
                </div>
              </div>
            )}

            {analyticsError && (
              <div className="flex items-center justify-between rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#EF4444]">
                <span>{analyticsError}</span>
                <button type="button" onClick={loadAnalytics} className="font-bold underline">
                  Retry
                </button>
              </div>
            )}

            {/* Real Backend Selected-Event KPIs (Distinguishing Total Scans, Unique Admitted & Occupancy) */}
            {loadingAnalytics || !summary ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <SkeletonBlock className="h-28 rounded-3xl" />
                <SkeletonBlock className="h-28 rounded-3xl" />
                <SkeletonBlock className="h-28 rounded-3xl" />
                <SkeletonBlock className="h-28 rounded-3xl" />
                <SkeletonBlock className="h-28 rounded-3xl" />
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  {
                    label: 'Registrations',
                    value: summary.totalRegistrations,
                    sub: `Capacity: ${analytics.event?.capacity || 0}`,
                    icon: ClipboardList,
                    iconBg: 'bg-[#FF7043]/15 text-[#FF7043]',
                  },
                  {
                    label: 'Unique Admitted',
                    value: summary.uniqueAdmittedTickets ?? summary.successfulCheckIns,
                    sub: `${summary.totalEntryScans ?? summary.successfulCheckIns} total entry scans`,
                    icon: CheckCircle2,
                    iconBg: 'bg-[#22C55E]/15 text-[#22C55E]',
                  },
                  {
                    label: 'Current Occupancy',
                    value: summary.currentOccupancy ?? summary.successfulCheckIns,
                    sub: `${summary.checkedOutCount || 0} explicit check-outs`,
                    icon: Users,
                    iconBg: 'bg-[#42BDB0]/15 text-[#42BDB0]',
                  },
                  {
                    label: 'Rejected / Duplicates',
                    value: summary.rejectedScans,
                    sub: `${summary.duplicateAttempts || 0} duplicate attempts`,
                    icon: XCircle,
                    iconBg: 'bg-[#EF4444]/15 text-[#EF4444]',
                  },
                  {
                    label: 'Offline Conflicts',
                    value: summary.pendingOfflineConflicts,
                    sub: `${analytics.syncStats?.synchronizedCount || 0} synced entries`,
                    icon: RefreshCw,
                    iconBg: 'bg-[#FF7043]/15 text-[#FF7043]',
                  },
                ].map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <motion.div
                      key={item.label}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.24, delay: idx * 0.04 }}
                      className="rounded-3xl dark-card p-5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#A7A9AE]">
                          {item.label}
                        </p>
                        <p className="mt-1.5 font-heading text-3xl font-extrabold text-[#F4F0E9]">
                          <AnimatedCounter value={item.value} />
                        </p>
                        <p className="mt-1 text-[11px] text-[#A7A9AE] truncate">{item.sub}</p>
                      </div>
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl ${item.iconBg}`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-12">
              <BentoCard className="lg:col-span-7 min-w-0 p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-heading text-xl font-extrabold text-[#F4F0E9]">
                    Gate-Wise Entry Statistics
                  </h2>
                  <Link
                    to="/admin/gates"
                    className="text-xs font-bold text-[#42BDB0] hover:underline"
                  >
                    Manage Gates
                  </Link>
                </div>

                {gateStats.length === 0 ? (
                  <p className="text-xs text-[#A7A9AE]">
                    Attendance analytics will appear when real check-in data becomes available.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {gateStats.map((gate) => {
                      const widthPct = Math.min(
                        100,
                        Math.round((gate.checkedIn / maxGateCheckedIn) * 100)
                      );
                      return (
                        <div key={gate._id} className="rounded-2xl dark-surface p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-heading text-sm font-extrabold text-[#F4F0E9]">
                                {gate.name}
                              </p>
                              <p className="text-xs text-[#A7A9AE]">
                                {gate.assignedVolunteers} volunteers assigned • {gate.location}
                              </p>
                            </div>
                            <span className="rounded-full bg-[#22C55E]/20 px-3 py-1 text-[11px] font-bold uppercase text-[#22C55E]">
                              {gate.status}
                            </span>
                          </div>

                          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#101114]">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${widthPct}%` }}
                              transition={{ duration: 0.4 }}
                              className="h-full rounded-full bg-[#FF7043]"
                            />
                          </div>

                          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-xl bg-[#101114] px-3 py-2">
                              <span className="text-[#A7A9AE]">Admitted</span>
                              <p className="font-heading text-base font-extrabold text-[#22C55E]">
                                {gate.checkedIn}
                              </p>
                            </div>
                            <div className="rounded-xl bg-[#101114] px-3 py-2">
                              <span className="text-[#A7A9AE]">Rejected</span>
                              <p className="font-heading text-base font-extrabold text-[#EF4444]">
                                {gate.rejected}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </BentoCard>

              <BentoCard className="lg:col-span-5 min-w-0 p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-heading text-xl font-extrabold text-[#F4F0E9]">
                    Recent Entry Activity
                  </h2>
                  <Link
                    to="/admin/attendance"
                    className="text-xs font-bold text-[#42BDB0] hover:underline"
                  >
                    Full Log
                  </Link>
                </div>

                {recentScans.length === 0 ? (
                  <p className="text-xs text-[#A7A9AE]">No attendees have checked in yet.</p>
                ) : (
                  <div className="space-y-3">
                    {recentScans.map((scan) => {
                      const approved = scan.verificationResult === 'approved';
                      const checkout = scan.verificationResult === 'checkout';
                      return (
                        <div key={scan._id} className="rounded-2xl dark-surface p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                approved
                                  ? 'bg-[#22C55E]/20 text-[#22C55E]'
                                  : checkout
                                    ? 'bg-[#42BDB0]/20 text-[#42BDB0]'
                                    : 'bg-[#EF4444]/20 text-[#EF4444]'
                              }`}
                            >
                              {scan.verificationResult}
                            </span>
                            <span className="text-[11px] text-[#A7A9AE]">
                              {new Date(scan.scannedAt).toLocaleTimeString()}
                            </span>
                          </div>
                          <p className="mt-2 font-mono text-xs font-extrabold text-[#F4F0E9]">
                            {scan.ticketId}
                          </p>
                          <p className="mt-0.5 text-xs text-[#A7A9AE]">
                            {scan.gateId?.name || scan.gateName || 'Unspecified Gate'} • {scan.reason}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </BentoCard>
            </div>
          </>
        )}
      </FadeUp>
    </PageShell>
  );
}
