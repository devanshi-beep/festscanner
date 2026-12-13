import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  Loader2,
  MailCheck,
  MapPin,
  Search,
  Ticket,
  Users,
} from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import {
  BentoCard,
  EmptyState,
  FadeUp,
  PillButton,
  SkeletonBlock,
} from '../components/common/MotionPrimitives';
import { CelebrationConfetti } from '../components/common/CelebrationConfetti';
import { EventVisualBanner } from '../components/events/EventVisualBanner';
import { apiFetch } from '../services/api';
import { usePreviewSession } from '../app/SessionContext';
import { useToast } from '../app/ToastContext';

function isRedundantNameField(field) {
  const normLabel = String(field?.label || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim();
  const normKey = String(field?.key || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z]+/g, '');
  return (
    ['name', 'full name', 'attendee name', 'your name', 'student name', 'participant name'].includes(
      normLabel
    ) || ['name', 'fullname', 'attendeename', 'yourname'].includes(normKey)
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const { eventIdOrSlug } = useParams();
  const { setSessionFromRegistration } = usePreviewSession();
  const { showToast } = useToast();

  // Direct link (/register/:eventIdOrSlug) state
  const [loadingShared, setLoadingShared] = useState(Boolean(eventIdOrSlug));
  const [sharedError, setSharedError] = useState('');

  // Dynamic organizer-driven event search (/register) state
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [searchPagination, setSearchPagination] = useState({ page: 1, total: 0, totalPages: 0 });
  const [searchError, setSearchError] = useState('');

  // Selected event & registration state
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [registrationState, setRegistrationState] = useState('open');

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
  });
  const [customResponses, setCustomResponses] = useState({});
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState(null);

  useEffect(() => {
    let active = true;

    if (!eventIdOrSlug) {
      setLoadingShared(false);
      setSharedError('');
      setSelectedEvent(null);
      return () => {
        active = false;
      };
    }

    setLoadingShared(true);
    setSharedError('');

    apiFetch(`/api/events/public/${encodeURIComponent(eventIdOrSlug)}`)
      .then((data) => {
        if (!active) return;
        setSelectedEvent(data.event);
        setRegistrationState(data.registrationState || 'open');
      })
      .catch((err) => {
        if (active) {
          setSelectedEvent(null);
          setSharedError(err.message || 'Event not found or closed for registration.');
        }
      })
      .finally(() => {
        if (active) setLoadingShared(false);
      });

    return () => {
      active = false;
    };
  }, [eventIdOrSlug]);

  const executeEventSearch = async (rawQuery, page = 1) => {
    const normalized = String(rawQuery || '')
      .trim()
      .replace(/\s+/g, ' ');

    setSearchError('');
    if (!normalized) {
      setSearchResults([]);
      setHasSearched(false);
      setSearchError('Please enter the name of the event to search.');
      return;
    }

    setSearching(true);
    setHasSearched(true);

    try {
      const params = new URLSearchParams({
        q: normalized,
        page: String(page),
        limit: '12',
      });
      const data = await apiFetch(`/api/events/public/search?${params.toString()}`);
      setSearchResults(data.events || []);
      setSearchPagination(data.pagination || { page: 1, total: 0, totalPages: 0 });
    } catch (err) {
      setSearchResults([]);
      setSearchError(err.message || 'Unable to search events right now.');
    } finally {
      setSearching(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    executeEventSearch(searchQuery, 1);
  };

  const handleSelectEvent = (evt) => {
    setSelectedEvent(evt);
    setRegistrationState('open');
    setCustomResponses({});
    setErrors({});
    setServerError('');
    setConfirmation(null);
  };

  const handleResetSelectedEvent = () => {
    setSelectedEvent(null);
    setCustomResponses({});
    setErrors({});
    setServerError('');
    setConfirmation(null);
  };

  const allCustomFields = selectedEvent?.customFields || [];
  const dynamicFields = allCustomFields.filter((field) => !isRedundantNameField(field));

  const validate = () => {
    const next = {};
    if (form.name.trim().length < 2) next.name = 'Full name is required.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = 'Enter a valid email address.';
    }
    if (form.password.length < 8) {
      next.password = 'Password must be at least 8 characters.';
    }
    if (!selectedEvent?._id) {
      next.eventId = 'Please select an event.';
    }
    for (const field of dynamicFields) {
      if (field.required) {
        const val = customResponses[field.key];
        if (val === undefined || String(val).trim() === '') {
          next[`custom_${field.key}`] = `${field.label} is required.`;
        }
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    if (!validate()) return;

    setSubmitting(true);
    try {
      const mergedCustomResponses = { ...customResponses };
      let resolvedPhone = String(customResponses.phone || '');

      for (const field of allCustomFields) {
        if (isRedundantNameField(field) && !mergedCustomResponses[field.key]) {
          mergedCustomResponses[field.key] = form.name.trim();
        }
        if (
          !resolvedPhone &&
          (field.type === 'phone' || String(field.label || '').toLowerCase().includes('phone')) &&
          mergedCustomResponses[field.key]
        ) {
          resolvedPhone = String(mergedCustomResponses[field.key]).trim();
        }
      }

      const data = await apiFetch(`/api/registrations/events/${selectedEvent._id}`, {
        method: 'POST',
        body: {
          name: form.name.trim(),
          email: form.email.trim(),
          externalId: String(customResponses.externalId || customResponses.enrollment || ''),
          department: String(customResponses.department || ''),
          year: String(customResponses.year || ''),
          phone: resolvedPhone,
          password: form.password,
          customResponses: mergedCustomResponses,
        },
      });

      if (data.session?.accessToken) {
        await setSessionFromRegistration(data.session.accessToken);
      }

      setConfirmation(data);
      showToast({
        title: 'Registration Confirmed',
        description: `Ticket ${data.ticket.ticketId} issued`,
        tone: 'success',
      });
    } catch (err) {
      setServerError(err.message || 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-4 py-3 text-sm font-medium text-[#F4F0E9] placeholder:text-[#A7A9AE]/60 outline-none transition-all duration-150 focus:border-[#FF7043] focus:ring-4 focus:ring-[#FF7043]/15';

  const isRegistrationBlocked = Boolean(eventIdOrSlug && registrationState !== 'open');
  const categoryLabel = selectedEvent?.category
    ? `${selectedEvent.category.replace(/_/g, ' ').toUpperCase()} • REGISTRATION`
    : 'EVENT REGISTRATION';

  return (
    <PageShell>
      <FadeUp className="mx-auto max-w-4xl">
        <div className="mb-6">
          <span className="inline-block rounded-full bg-[#42BDB0]/15 border border-[#42BDB0]/35 px-3.5 py-1 text-xs font-bold text-[#42BDB0]">
            {categoryLabel}
          </span>
          <h1 className="mt-2.5 font-heading text-3xl font-extrabold text-[#F4F0E9] sm:text-4xl">
            {selectedEvent ? "You're Invited!" : 'Find Your Event'}
          </h1>
          <p className="mt-1.5 text-sm text-[#A7A9AE]">
            {selectedEvent
              ? 'Complete your registration to receive your event ticket.'
              : 'Enter the name of the event to find and register.'}{' '}
            Already registered?{' '}
            <Link to="/login" className="font-bold text-[#FF7043] hover:underline">
              Attendee Login
            </Link>
          </p>
        </div>

        {loadingShared ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <SkeletonBlock className="lg:col-span-7 h-96 rounded-4xl" />
            <SkeletonBlock className="lg:col-span-5 h-72 rounded-4xl" />
          </div>
        ) : eventIdOrSlug && !selectedEvent ? (
          <EmptyState
            title="Event unavailable"
            description={sharedError || 'This event is not published or is closed for registration.'}
            action={
              <PillButton variant="secondary" onClick={() => navigate('/register')}>
                Search Open Events
              </PillButton>
            }
          />
        ) : !selectedEvent ? (
          <div className="space-y-6">
            {/* Search Interface */}
            <form
              onSubmit={handleSearchSubmit}
              className="rounded-4xl dark-card p-6 sm:p-8 space-y-4"
            >
              <div>
                <label
                  htmlFor="event-search-input"
                  className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-2"
                >
                  Event Name
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A7A9AE]" />
                  <input
                    id="event-search-input"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Enter your event name..."
                    autoComplete="off"
                    className={`${inputClass} pl-11`}
                  />
                </div>
              </div>

              {searchError && (
                <p className="text-xs font-semibold text-[#EF4444]">{searchError}</p>
              )}

              <PillButton
                type="submit"
                variant="primary"
                disabled={searching}
                className="w-full py-3.5 text-sm"
              >
                {searching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Searching Events...
                  </>
                ) : (
                  'Find Event'
                )}
              </PillButton>
            </form>

            {/* Real Backend Search Results */}
            {searching ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <SkeletonBlock className="h-48 rounded-3xl" />
                <SkeletonBlock className="h-48 rounded-3xl" />
              </div>
            ) : hasSearched && searchResults.length === 0 ? (
              <EmptyState
                title="No event found. Please check the event name and try again."
                description="Only published events currently open for registration appear in search results."
              />
            ) : (
              searchResults.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-[#A7A9AE]">
                    <span>
                      Showing <strong className="text-[#F4F0E9]">{searchResults.length}</strong> of{' '}
                      <strong className="text-[#F4F0E9]">{searchPagination.total}</strong> matching{' '}
                      {searchPagination.total === 1 ? 'event' : 'events'}
                    </span>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    {searchResults.map((evt) => {
                      const remaining = Math.max(0, evt.capacity - evt.registeredCount);
                      return (
                        <BentoCard
                          key={evt._id}
                          hoverLift
                          className="overflow-hidden p-5 flex flex-col justify-between gap-4"
                        >
                          <div className="space-y-3">
                            {evt.banner && (
                              <img
                                src={evt.banner}
                                alt={evt.name}
                                className="h-32 w-full rounded-2xl object-cover"
                              />
                            )}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              {evt.category ? (
                                <span className="rounded-full bg-[#42BDB0]/15 border border-[#42BDB0]/30 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#42BDB0]">
                                  {evt.category.replace(/_/g, ' ')}
                                </span>
                              ) : (
                                <span className="rounded-full bg-[#202328] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#A7A9AE]">
                                  Open Registration
                                </span>
                              )}
                              <span className="text-[11px] font-bold text-[#22C55E]">
                                {remaining} spots left
                              </span>
                            </div>

                            <h2 className="font-heading text-lg font-extrabold text-[#F4F0E9]">
                              {evt.name}
                            </h2>

                            <div className="space-y-1.5 text-xs text-[#A7A9AE]">
                              <p className="flex items-center gap-2">
                                <Building2 className="h-3.5 w-3.5 shrink-0 text-[#42BDB0]" />
                                <span className="truncate">
                                  {evt.organizerName || evt.organizationId?.name || 'Event Organizer'}
                                </span>
                              </p>
                              <p className="flex items-center gap-2">
                                <Calendar className="h-3.5 w-3.5 shrink-0 text-[#FF7043]" />
                                <span>{new Date(evt.startTime).toLocaleString()}</span>
                              </p>
                              <p className="flex items-center gap-2">
                                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#42BDB0]" />
                                <span className="truncate">{evt.venue}</span>
                              </p>
                              <p className="flex items-center gap-2">
                                <Users className="h-3.5 w-3.5 shrink-0 text-[#FF7043]" />
                                <span>
                                  {remaining} / {evt.capacity} tickets available
                                </span>
                              </p>
                            </div>
                          </div>

                          <PillButton
                            type="button"
                            variant="primary"
                            onClick={() => handleSelectEvent(evt)}
                            className="w-full py-2.5 text-xs"
                          >
                            Select &amp; Register
                          </PillButton>
                        </BentoCard>
                      );
                    })}
                  </div>

                  {searchPagination.totalPages > 1 && (
                    <div className="flex items-center justify-between pt-2">
                      <PillButton
                        type="button"
                        variant="secondary"
                        disabled={searchPagination.page <= 1 || searching}
                        onClick={() => executeEventSearch(searchQuery, searchPagination.page - 1)}
                        className="px-4 py-2 text-xs"
                      >
                        Previous
                      </PillButton>
                      <span className="text-xs text-[#A7A9AE]">
                        Page {searchPagination.page} of {searchPagination.totalPages}
                      </span>
                      <PillButton
                        type="button"
                        variant="secondary"
                        disabled={
                          searchPagination.page >= searchPagination.totalPages || searching
                        }
                        onClick={() => executeEventSearch(searchQuery, searchPagination.page + 1)}
                        className="px-4 py-2 text-xs"
                      >
                        Next
                      </PillButton>
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        ) : confirmation ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative overflow-hidden rounded-4xl dark-card p-7 sm:p-10"
          >
            <CelebrationConfetti active={true} />

            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#22C55E]/20 text-[#22C55E]">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h2 className="font-heading text-2xl font-extrabold text-[#F4F0E9]">
                  Registration Confirmed
                </h2>
                <p className="mt-1 text-sm text-[#A7A9AE]">
                  Registration{' '}
                  <span className="font-mono font-bold text-[#F4F0E9]">
                    {confirmation.registration.registrationId}
                  </span>{' '}
                  saved for <span className="font-bold text-[#F4F0E9]">{selectedEvent.name}</span>.
                </p>
              </div>
            </div>

            <div className="mt-6 grid gap-3 rounded-3xl dark-surface p-5 text-sm sm:grid-cols-3">
              <div>
                <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">Ticket Code</p>
                <p className="mt-1 font-mono font-bold text-[#F4F0E9]">
                  {confirmation.ticket.ticketId}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">Venue</p>
                <p className="mt-1 font-bold text-[#F4F0E9]">{selectedEvent.venue}</p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">Ticket Status</p>
                <p className="mt-1 font-bold text-[#22C55E] uppercase">
                  {confirmation.ticket.status}
                </p>
              </div>
            </div>

            {confirmation.emailNotification && (
              <div className="mt-4 flex items-center gap-2 rounded-2xl bg-[#42BDB0]/15 border border-[#42BDB0]/30 px-4 py-2.5 text-xs font-semibold text-[#42BDB0]">
                <MailCheck className="h-4 w-4 shrink-0" />
                Confirmation email prepared for {confirmation.emailNotification.recipient} (
                {confirmation.emailNotification.mode}).
              </div>
            )}

            <div className="mt-6 flex flex-wrap gap-3">
              <PillButton variant="primary" onClick={() => navigate('/ticket')}>
                <Ticket className="h-4 w-4" />
                View QR Ticket &amp; PDF
              </PillButton>
              <PillButton variant="secondary" onClick={() => navigate('/student')}>
                Open My Tickets
              </PillButton>
            </div>
          </motion.div>
        ) : (
          <div className="space-y-4">
            {!eventIdOrSlug && (
              <button
                type="button"
                onClick={handleResetSelectedEvent}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-4 py-2 text-xs font-bold text-[#F4F0E9] hover:border-[#42BDB0]"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-[#42BDB0]" />
                Search Another Event
              </button>
            )}

            <div className="grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={handleSubmit}
                noValidate
                className="lg:col-span-7 min-w-0 rounded-4xl dark-card p-6 sm:p-8 space-y-4"
              >
                <h2 className="font-heading text-lg font-extrabold text-[#F4F0E9]">
                  Attendee Details
                </h2>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Your full name"
                    className={inputClass}
                  />
                  {errors.name && (
                    <p className="mt-1 text-xs font-semibold text-[#EF4444]">{errors.name}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="name@example.com"
                    className={inputClass}
                  />
                  {errors.email && (
                    <p className="mt-1 text-xs font-semibold text-[#EF4444]">{errors.email}</p>
                  )}
                </div>

                {dynamicFields.length > 0 && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {dynamicFields.map((field) => (
                      <div key={field.key}>
                        <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                          {field.label} {field.required ? '*' : ''}
                        </label>
                        {field.type === 'select' ? (
                          <select
                            value={customResponses[field.key] || ''}
                            onChange={(e) =>
                              setCustomResponses((prev) => ({
                                ...prev,
                                [field.key]: e.target.value,
                              }))
                            }
                            className={inputClass}
                          >
                            <option value="">Select {field.label}</option>
                            {(field.options || []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={
                              field.type === 'number'
                                ? 'number'
                                : field.type === 'email'
                                  ? 'email'
                                  : field.type === 'phone'
                                    ? 'tel'
                                    : 'text'
                            }
                            value={customResponses[field.key] || ''}
                            onChange={(e) =>
                              setCustomResponses((prev) => ({
                                ...prev,
                                [field.key]: e.target.value,
                              }))
                            }
                            placeholder={field.placeholder || field.label}
                            className={inputClass}
                          />
                        )}
                        {errors[`custom_${field.key}`] && (
                          <p className="mt-1 text-xs font-semibold text-[#EF4444]">
                            {errors[`custom_${field.key}`]}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                    Account Password *
                  </label>
                  <input
                    type="password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder="Minimum 8 characters"
                    className={inputClass}
                  />
                  {errors.password && (
                    <p className="mt-1 text-xs font-semibold text-[#EF4444]">{errors.password}</p>
                  )}
                </div>

                {serverError && (
                  <p className="rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/30 px-4 py-2.5 text-xs font-bold text-[#EF4444]">
                    {serverError}
                  </p>
                )}

                <div className="pt-2">
                  <PillButton
                    type="submit"
                    variant="primary"
                    disabled={submitting || isRegistrationBlocked}
                    className="w-full py-3.5 text-sm"
                  >
                    {isRegistrationBlocked ? (
                      `Registration ${registrationState.toUpperCase()}`
                    ) : submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Issuing Secure QR Ticket...
                      </>
                    ) : (
                      'Submit Registration'
                    )}
                  </PillButton>
                </div>
              </form>

              {/* Actual Selected Event Details Card */}
              <aside className="lg:col-span-5 min-w-0">
                <div className="overflow-hidden rounded-4xl dark-card p-5 sm:p-6">
                  <EventVisualBanner
                    event={selectedEvent}
                    statusBadge={eventIdOrSlug ? registrationState : 'open'}
                  />

                  <h2 className="mt-4 font-heading text-xl font-extrabold text-[#F4F0E9]">
                    {selectedEvent.name}
                  </h2>
                  {selectedEvent.description && (
                    <p className="mt-1.5 text-xs leading-relaxed text-[#A7A9AE]">
                      {selectedEvent.description}
                    </p>
                  )}

                  <div className="mt-5 space-y-3 rounded-3xl dark-surface p-4 text-sm">
                    <div>
                      <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">Organizer</p>
                      <p className="font-bold text-[#F4F0E9]">
                        {selectedEvent.organizerName ||
                          selectedEvent.organizationId?.name ||
                          'Event Organizer'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">
                        Date &amp; Time
                      </p>
                      <p className="font-bold text-[#F4F0E9]">
                        {new Date(selectedEvent.startTime).toLocaleString()}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">Venue</p>
                      <p className="font-bold text-[#F4F0E9]">{selectedEvent.venue}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-bold uppercase text-[#A7A9AE]">
                        Remaining Capacity
                      </p>
                      <p className="font-bold text-[#42BDB0]">
                        {Math.max(0, selectedEvent.capacity - selectedEvent.registeredCount)} /{' '}
                        {selectedEvent.capacity} tickets remaining
                      </p>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}
      </FadeUp>
    </PageShell>
  );
}
