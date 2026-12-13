import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Loader2,
  Radio,
  RefreshCw,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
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

function generateVolunteerPassword(length = 12) {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = new Uint32Array(length);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => charset[b % charset.length]).join('');
}

export function AdminVolunteersPage() {
  const { showToast } = useToast();
  const { events, selectedEvent, selectedEventId, setSelectedEventId } = useManagedEvents();

  const [volunteers, setVolunteers] = useState([]);
  const [gates, setGates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newGateId, setNewGateId] = useState('');
  const [formError, setFormError] = useState('');
  const [existingPrompt, setExistingPrompt] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const [passwordModal, setPasswordModal] = useState({
    open: false,
    assignment: null,
    password: '',
    confirmPassword: '',
    show: false,
    showConfirm: false,
    error: '',
    saving: false,
  });

  // One-time confirmation panel held ONLY in memory immediately after organizer resets a volunteer password
  const [oneTimeCredential, setOneTimeCredential] = useState(null);
  const [copiedPwd, setCopiedPwd] = useState(false);

  const [historyDrawer, setHistoryDrawer] = useState({
    open: false,
    volunteer: null,
    scans: [],
    loading: false,
  });

  const loadVolunteers = useCallback(async () => {
    if (!selectedEventId) return;
    setLoading(true);
    setError('');
    try {
      const [volData, gateData] = await Promise.all([
        apiFetch(`/api/events/${selectedEventId}/volunteers`),
        apiFetch(`/api/events/${selectedEventId}/gates`),
      ]);
      setVolunteers(volData.volunteers || []);
      const gList = gateData.gates || [];
      setGates(gList);
      setNewGateId((prev) => (prev && gList.some((g) => g._id === prev) ? prev : gList[0]?._id || ''));
    } catch (err) {
      setError(err.message || 'Failed to load volunteers');
    } finally {
      setLoading(false);
    }
  }, [selectedEventId]);

  useEffect(() => {
    setOneTimeCredential(null);
    loadVolunteers();
  }, [loadVolunteers]);

  useEventSocket(selectedEventId, {
    'scan:logged': () => loadVolunteers(),
    'sync:completed': () => loadVolunteers(),
    'volunteer:activity': () => loadVolunteers(),
  });

  const handleGeneratePassword = () => {
    setNewPassword(generateVolunteerPassword(12));
    setShowPassword(true);
    setFormError('');
    setExistingPrompt(null);
  };

  const submitVolunteerAssignment = async (onExistingVolunteer = 'prompt') => {
    setFormError('');
    setExistingPrompt(null);

    if (!selectedEventId) {
      setFormError('Select or create an event before assigning volunteers.');
      return;
    }
    if (newName.trim().length < 2) {
      setFormError('Volunteer full name must be at least 2 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())) {
      setFormError('Enter a valid volunteer email address.');
      return;
    }
    if (!newPassword) {
      setFormError('Password is required (minimum 8 characters).');
      return;
    }
    if (newPassword.length < 8) {
      setFormError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const assignedEmail = newEmail.trim().toLowerCase();
      const data = await apiFetch(`/api/events/${selectedEventId}/volunteers`, {
        method: 'POST',
        body: {
          name: newName.trim(),
          email: assignedEmail,
          password: newPassword,
          onExistingVolunteer,
          assignedGates: newGateId ? [newGateId] : [],
        },
      });

      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setShowPassword(false);
      setExistingPrompt(null);
      await loadVolunteers();

      showToast({
        title: data.passwordUpdated
          ? 'Volunteer Assigned & Password Updated'
          : data.existingAccountReused
            ? 'Existing Volunteer Linked'
            : 'Volunteer Created & Assigned',
        description:
          data.passwordUpdated || !data.existingAccountReused
            ? `${assignedEmail} can now sign in at Volunteer Login with the password you set.`
            : `${assignedEmail} linked to this event (existing password preserved).`,
        tone: 'success',
        duration: 6000,
      });
    } catch (err) {
      if (
        err.code === 'EXISTING_VOLUNTEER_SAME_ORG' ||
        err.code === 'EXISTING_VOLUNTEER_OTHER_ORG'
      ) {
        setExistingPrompt({
          code: err.code,
          message: err.message,
          canUpdatePassword: Boolean(err.details?.canUpdatePassword),
        });
      } else {
        setFormError(err.message || 'Assignment failed.');
        showToast({ title: 'Assignment Failed', description: err.message, tone: 'error' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddVolunteer = (e) => {
    e.preventDefault();
    submitVolunteerAssignment('prompt');
  };

  const saveTemporaryPassword = async (assignment, rawPwd, confirmPwd = rawPwd) => {
    if (!assignment) return;
    if (rawPwd.length < 8) {
      setPasswordModal((p) => ({ ...p, error: 'Password must be at least 8 characters.' }));
      return;
    }
    if (!/[A-Za-z]/.test(rawPwd) || !/[\d\W_]/.test(rawPwd)) {
      setPasswordModal((p) => ({
        ...p,
        error: 'Password must include at least one letter and one number or symbol.',
      }));
      return;
    }
    if (rawPwd !== confirmPwd) {
      setPasswordModal((p) => ({ ...p, error: 'Password and confirmation do not match.' }));
      return;
    }

    setPasswordModal((p) => ({ ...p, saving: true, error: '' }));
    try {
      const data = await apiFetch(
        `/api/events/${selectedEventId}/volunteers/${assignment._id}/password`,
        {
          method: 'PATCH',
          body: { password: rawPwd, confirmPassword: confirmPwd },
        }
      );

      const updatedAssn = data.assignment || assignment;
      const gateNames =
        (updatedAssn.assignedGates || []).length > 0
          ? updatedAssn.assignedGates.map((g) => g.name).join(', ')
          : 'All Gates';

      setPasswordModal({
        open: false,
        assignment: null,
        password: '',
        confirmPassword: '',
        show: false,
        showConfirm: false,
        error: '',
        saving: false,
      });

      setCopiedPwd(false);
      setOneTimeCredential({
        assignment: updatedAssn,
        volunteerName: updatedAssn.volunteerId?.name || assignment.volunteerId?.name,
        volunteerEmail: updatedAssn.volunteerId?.email || assignment.volunteerId?.email,
        eventName: updatedAssn.eventId?.name || selectedEvent?.name || 'Assigned Event',
        gateNames,
        temporaryPassword: rawPwd,
        showPassword: false,
        resetAt: data.resetAt || new Date().toISOString(),
        regenerating: false,
      });

      await loadVolunteers();
      showToast({
        title: 'Volunteer Password Reset',
        description: 'Temporary password saved. Share it securely from the one-time panel.',
        tone: 'success',
      });
    } catch (err) {
      setPasswordModal((p) => ({
        ...p,
        saving: false,
        error: err.message || 'Unable to update password.',
      }));
    }
  };

  const handleSaveNewPassword = async (e) => {
    e.preventDefault();
    await saveTemporaryPassword(
      passwordModal.assignment,
      passwordModal.password,
      passwordModal.confirmPassword
    );
  };

  const handleGenerateAnotherPassword = async () => {
    if (!oneTimeCredential?.assignment) return;
    const fresh = generateVolunteerPassword(12);
    setOneTimeCredential((prev) => (prev ? { ...prev, regenerating: true } : null));
    try {
      const data = await apiFetch(
        `/api/events/${selectedEventId}/volunteers/${oneTimeCredential.assignment._id}/password`,
        {
          method: 'PATCH',
          body: { password: fresh, confirmPassword: fresh },
        }
      );
      setCopiedPwd(false);
      setOneTimeCredential((prev) =>
        prev
          ? {
              ...prev,
              temporaryPassword: fresh,
              showPassword: true,
              resetAt: data.resetAt || new Date().toISOString(),
              regenerating: false,
            }
          : null
      );
      await loadVolunteers();
      showToast({ title: 'Generated New Temporary Password', tone: 'success' });
    } catch (err) {
      setOneTimeCredential((prev) => (prev ? { ...prev, regenerating: false } : null));
      showToast({ title: 'Reset Failed', description: err.message, tone: 'error' });
    }
  };

  const handleCopyTempPassword = () => {
    if (!oneTimeCredential?.temporaryPassword) return;
    navigator.clipboard?.writeText(oneTimeCredential.temporaryPassword);
    setCopiedPwd(true);
    setTimeout(() => setCopiedPwd(false), 2000);
  };

  const updateGate = async (assignmentId, gateId) => {
    try {
      await apiFetch(`/api/events/${selectedEventId}/volunteers/${assignmentId}`, {
        method: 'PATCH',
        body: { assignedGates: gateId ? [gateId] : [] },
      });
      loadVolunteers();
      showToast({ title: 'Gate Assignment Updated', tone: 'success' });
    } catch (err) {
      showToast({ title: 'Update Failed', description: err.message, tone: 'error' });
    }
  };

  const toggleAccess = async (assignmentId, currentActive) => {
    try {
      await apiFetch(`/api/events/${selectedEventId}/volunteers/${assignmentId}`, {
        method: 'PATCH',
        body: { isActive: !currentActive },
      });
      loadVolunteers();
      showToast({
        title: currentActive ? 'Volunteer Access Deactivated' : 'Volunteer Access Restored',
        tone: 'success',
      });
    } catch (err) {
      showToast({ title: 'Update Failed', description: err.message, tone: 'error' });
    }
  };

  const removeAssignment = async (assignmentId, volunteerName) => {
    try {
      await apiFetch(`/api/events/${selectedEventId}/volunteers/${assignmentId}`, {
        method: 'DELETE',
      });
      await loadVolunteers();
      showToast({
        title: 'Assignment Removed',
        description: `${volunteerName || 'Volunteer'} removed from this event.`,
        tone: 'success',
      });
    } catch (err) {
      showToast({ title: 'Removal Failed', description: err.message, tone: 'error' });
    }
  };

  const openVolunteerHistory = async (assignment) => {
    setHistoryDrawer({ open: true, volunteer: assignment.volunteerId, scans: [], loading: true });
    try {
      const data = await apiFetch(
        `/api/events/${selectedEventId}/volunteers/${assignment._id}/scans`
      );
      setHistoryDrawer({
        open: true,
        volunteer: data.volunteer || assignment.volunteerId,
        scans: data.scans || [],
        loading: false,
      });
    } catch (err) {
      setHistoryDrawer({ open: false, volunteer: null, scans: [], loading: false });
      showToast({ title: 'Unable to Load Scans', description: err.message, tone: 'error' });
    }
  };

  const inputClass =
    'w-full rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-4 py-2.5 text-sm text-[#F4F0E9] placeholder:text-[#A7A9AE]/60 outline-none focus:border-[#FF7043]';

  return (
    <PageShell>
      <FadeUp className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
              Volunteer Management
            </span>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">
              Gate Volunteers &amp; Access Control
            </h1>
          </div>

          <EventSwitcher
            events={events}
            selectedEventId={selectedEventId}
            onChange={setSelectedEventId}
          />
        </div>

        <BentoCard className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-heading text-lg font-extrabold text-[#F4F0E9]">
                Assign Event Volunteer
              </h2>
              <p className="text-xs text-[#A7A9AE]">
                Create volunteer login credentials and assign them to a gate for this event.
              </p>
            </div>
          </div>

          <form onSubmit={handleAddVolunteer} noValidate className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                  Full Name *
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Volunteer full name"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                  Email Address *
                </label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => {
                    setNewEmail(e.target.value);
                    setExistingPrompt(null);
                  }}
                  placeholder="volunteer@example.com"
                  className={inputClass}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#A7A9AE]">
                    Password *
                  </label>
                  <button
                    type="button"
                    onClick={handleGeneratePassword}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-[#42BDB0] hover:underline"
                  >
                    <KeyRound className="h-3 w-3" />
                    Generate
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 8 characters"
                    className={`${inputClass} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#A7A9AE] hover:text-[#F4F0E9]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                  Gate Selection
                </label>
                <select
                  value={newGateId}
                  onChange={(e) => setNewGateId(e.target.value)}
                  className={inputClass}
                >
                  <option value="">All Gates</option>
                  {gates.map((g) => (
                    <option key={g._id} value={g._id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>

              <PillButton
                type="submit"
                variant="primary"
                disabled={!selectedEventId || submitting}
                className="w-full py-2.5"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Assigning...
                  </>
                ) : (
                  <>
                    <UserPlus className="h-4 w-4" />
                    Assign Volunteer
                  </>
                )}
              </PillButton>
            </div>

            {formError && (
              <p className="rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/30 px-4 py-2 text-xs font-bold text-[#EF4444]">
                {formError}
              </p>
            )}

            {existingPrompt && (
              <div className="rounded-2xl bg-[#FF7043]/15 border border-[#FF7043]/40 p-4 space-y-3 text-xs">
                <p className="font-bold text-[#F4F0E9]">{existingPrompt.message}</p>
                <div className="flex flex-wrap gap-2">
                  {existingPrompt.canUpdatePassword && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => submitVolunteerAssignment('update')}
                      className="rounded-full bg-[#FF7043] px-4 py-1.5 font-bold text-[#101114]"
                    >
                      Update Password &amp; Assign
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitVolunteerAssignment('keep')}
                    className="rounded-full bg-[#202328] border border-[#F4F0E9]/15 px-4 py-1.5 font-bold text-[#F4F0E9]"
                  >
                    {existingPrompt.canUpdatePassword
                      ? 'Keep Existing Password & Assign'
                      : 'Link Using Previous Password'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setExistingPrompt(null)}
                    className="rounded-full px-3 py-1.5 font-bold text-[#A7A9AE] hover:text-[#F4F0E9]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </form>
        </BentoCard>

        {passwordModal.open && (
          <BentoCard className="p-5 sm:p-6 space-y-4 border border-[#42BDB0]/35">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase text-[#42BDB0]">
                  Reset Volunteer Password
                </p>
                <h2 className="font-heading text-lg font-extrabold text-[#F4F0E9]">
                  {passwordModal.assignment?.volunteerId?.name} (
                  {passwordModal.assignment?.volunteerId?.email})
                </h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  setPasswordModal({
                    open: false,
                    assignment: null,
                    password: '',
                    confirmPassword: '',
                    show: false,
                    showConfirm: false,
                    error: '',
                    saving: false,
                  })
                }
                className="inline-flex items-center gap-1 rounded-full bg-[#202328] px-3 py-1 text-xs font-bold text-[#F4F0E9]"
              >
                <X className="h-3.5 w-3.5" /> Close
              </button>
            </div>

            <form onSubmit={handleSaveNewPassword} noValidate className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] font-bold uppercase text-[#A7A9AE]">
                      New Temporary Password *
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const generated = generateVolunteerPassword(12);
                        setPasswordModal((p) => ({
                          ...p,
                          password: generated,
                          confirmPassword: generated,
                          show: true,
                          showConfirm: true,
                          error: '',
                        }));
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-[#42BDB0] hover:underline"
                    >
                      <KeyRound className="h-3 w-3" />
                      Generate Strong Password
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={passwordModal.show ? 'text' : 'password'}
                      value={passwordModal.password}
                      onChange={(e) =>
                        setPasswordModal((p) => ({ ...p, password: e.target.value, error: '' }))
                      }
                      placeholder="Minimum 8 chars (letter + number/symbol)"
                      className={`${inputClass} pr-10`}
                    />
                    <button
                      type="button"
                      aria-label={passwordModal.show ? 'Hide temporary password' : 'Show temporary password'}
                      onClick={() => setPasswordModal((p) => ({ ...p, show: !p.show }))}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#A7A9AE] hover:text-[#F4F0E9]"
                    >
                      {passwordModal.show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#A7A9AE] mb-1">
                    Confirm Temporary Password *
                  </label>
                  <div className="relative">
                    <input
                      type={passwordModal.showConfirm ? 'text' : 'password'}
                      value={passwordModal.confirmPassword}
                      onChange={(e) =>
                        setPasswordModal((p) => ({
                          ...p,
                          confirmPassword: e.target.value,
                          error: '',
                        }))
                      }
                      placeholder="Re-enter temporary password"
                      className={`${inputClass} pr-10`}
                    />
                    <button
                      type="button"
                      aria-label={
                        passwordModal.showConfirm ? 'Hide confirm password' : 'Show confirm password'
                      }
                      onClick={() =>
                        setPasswordModal((p) => ({ ...p, showConfirm: !p.showConfirm }))
                      }
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#A7A9AE] hover:text-[#F4F0E9]"
                    >
                      {passwordModal.showConfirm ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {passwordModal.error && (
                <p className="text-xs font-bold text-[#EF4444]">{passwordModal.error}</p>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <PillButton type="submit" variant="primary" disabled={passwordModal.saving}>
                  {passwordModal.saving ? 'Saving...' : 'Save Temporary Password'}
                </PillButton>
                <span className="text-[11px] text-[#A7A9AE]">
                  Volunteer will be asked to choose a private password after signing in with this temporary password.
                </span>
              </div>
            </form>
          </BentoCard>
        )}

        {oneTimeCredential && (
          <BentoCard className="p-5 sm:p-6 space-y-4 border border-[#22C55E]/40 bg-[#22C55E]/5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-[#22C55E]">
                  <CheckCircle2 className="h-4 w-4" />
                  Temporary Password Updated — One-Time View
                </div>
                <h2 className="mt-1 font-heading text-xl font-extrabold text-[#F4F0E9]">
                  Share Credentials with {oneTimeCredential.volunteerName}
                </h2>
                <p className="mt-1 text-xs text-[#A7A9AE]">
                  For security, this temporary password is shown only once and will not be retrievable after closing this panel.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOneTimeCredential(null)}
                className="inline-flex items-center gap-1 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3 py-1.5 text-xs font-bold text-[#F4F0E9]"
              >
                <X className="h-3.5 w-3.5" /> Close
              </button>
            </div>

            <div className="grid gap-3 rounded-2xl dark-surface p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Volunteer Name</p>
                <p className="mt-1 font-bold text-[#F4F0E9]">{oneTimeCredential.volunteerName}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Email</p>
                <p className="mt-1 font-bold text-[#F4F0E9]">{oneTimeCredential.volunteerEmail}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Assigned Event</p>
                <p className="mt-1 font-bold text-[#F4F0E9]">{oneTimeCredential.eventName}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Assigned Gate(s)</p>
                <p className="mt-1 font-bold text-[#42BDB0]">{oneTimeCredential.gateNames}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#101114] border border-[#F4F0E9]/10 px-4 py-3">
              <div>
                <p className="text-[10px] font-bold uppercase text-[#A7A9AE]">Temporary Password</p>
                <p className="mt-0.5 font-mono text-base font-extrabold text-[#FF7043]">
                  {oneTimeCredential.showPassword
                    ? oneTimeCredential.temporaryPassword
                    : '•'.repeat(oneTimeCredential.temporaryPassword.length)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setOneTimeCredential((p) => (p ? { ...p, showPassword: !p.showPassword } : null))
                  }
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3 py-1.5 text-xs font-bold text-[#F4F0E9]"
                >
                  {oneTimeCredential.showPassword ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" /> Hide
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" /> Show
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCopyTempPassword}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#42BDB0] px-3.5 py-1.5 text-xs font-bold text-[#101114]"
                >
                  {copiedPwd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedPwd ? 'Copied' : 'Copy Password'}
                </button>
                <button
                  type="button"
                  disabled={oneTimeCredential.regenerating}
                  onClick={handleGenerateAnotherPassword}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3.5 py-1.5 text-xs font-bold text-[#FF7043]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${oneTimeCredential.regenerating ? 'animate-spin' : ''}`}
                  />
                  Generate Another Password
                </button>
              </div>
            </div>
          </BentoCard>
        )}

        {error && (
          <div className="flex items-center justify-between rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#EF4444]">
            <span>{error}</span>
            <button type="button" onClick={loadVolunteers} className="font-bold underline">
              Retry
            </button>
          </div>
        )}

        {loading && volunteers.length === 0 ? (
          <div className="space-y-3 rounded-3xl dark-card p-6">
            <SkeletonBlock className="h-12 w-full" />
            <SkeletonBlock className="h-12 w-full" />
          </div>
        ) : volunteers.length === 0 ? (
          <EmptyState
            title="No volunteers assigned yet"
            description="Add a volunteer above and assign them to specific gates for this event."
          />
        ) : (
          <div className="overflow-x-auto rounded-3xl dark-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F4F0E9]/10 text-xs uppercase text-[#A7A9AE]">
                <tr>
                  <th className="px-5 py-4">Volunteer</th>
                  <th className="px-5 py-4">Event</th>
                  <th className="px-5 py-4">Assigned Gate</th>
                  <th className="px-5 py-4">Device &amp; Connectivity</th>
                  <th className="px-5 py-4">Scan Count</th>
                  <th className="px-5 py-4">Status &amp; Password Reset</th>
                  <th className="px-5 py-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F0E9]/10">
                {volunteers.map((assn) => (
                  <tr key={assn._id}>
                    <td className="px-5 py-4">
                      <p className="font-bold text-[#F4F0E9]">{assn.volunteerId?.name}</p>
                      <p className="text-xs text-[#A7A9AE]">{assn.volunteerId?.email}</p>
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-[#F4F0E9]">
                      {assn.eventId?.name || selectedEvent?.name || 'Assigned Event'}
                    </td>
                    <td className="px-5 py-4">
                      <select
                        aria-label={`Assign gate for ${assn.volunteerId?.name}`}
                        value={assn.assignedGates?.[0]?._id || ''}
                        onChange={(e) => updateGate(assn._id, e.target.value)}
                        className="rounded-xl border border-[#F4F0E9]/10 bg-[#101114] px-3 py-1.5 text-xs font-semibold text-[#F4F0E9] outline-none"
                      >
                        <option value="">All Gates</option>
                        {gates.map((g) => (
                          <option key={g._id} value={g._id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-5 py-4 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          assn.isOnline ? 'text-[#22C55E]' : 'text-[#A7A9AE]'
                        }`}
                      >
                        <Radio className="h-3 w-3" />
                        {assn.isOnline ? 'Connected Live' : 'Offline / Idle'}
                      </span>
                      <p className="mt-0.5 font-mono text-[11px] text-[#A7A9AE]">
                        {assn.lastDeviceId || 'No device logged'}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      <span className="font-heading text-base font-extrabold text-[#42BDB0]">
                        {assn.totalScansLogged ?? assn.scansCount ?? 0}
                      </span>
                      {assn.lastScannedAt && (
                        <p className="text-[10px] text-[#A7A9AE]">
                          Last: {new Date(assn.lastScannedAt).toLocaleTimeString()}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => toggleAccess(assn._id, assn.isActive)}
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          assn.isActive
                            ? 'bg-[#22C55E]/20 text-[#22C55E]'
                            : 'bg-[#EF4444]/20 text-[#EF4444]'
                        }`}
                      >
                        {assn.isActive ? 'Active' : 'Inactive'}
                      </button>
                      {assn.passwordResetStatus === 'pending' ? (
                        <div className="inline-flex items-center gap-1 rounded-full bg-[#FF7043]/20 border border-[#FF7043]/40 px-2.5 py-0.5 text-[10px] font-bold text-[#FF7043]">
                          <AlertCircle className="h-3 w-3" />
                          Password Reset Requested
                        </div>
                      ) : assn.lastPasswordResetAt ? (
                        <p className="text-[10px] text-[#A7A9AE]">
                          Last reset: {new Date(assn.lastPasswordResetAt).toLocaleDateString()}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPasswordModal({
                              open: true,
                              assignment: assn,
                              password: '',
                              confirmPassword: '',
                              show: false,
                              showConfirm: false,
                              error: '',
                              saving: false,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3 py-1 text-xs font-bold text-[#F4F0E9] hover:border-[#FF7043]"
                        >
                          <KeyRound className="h-3 w-3 text-[#FF7043]" />
                          Reset Volunteer Password
                        </button>
                        <button
                          type="button"
                          onClick={() => openVolunteerHistory(assn)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#202328] border border-[#F4F0E9]/10 px-3 py-1 text-xs font-bold text-[#F4F0E9] hover:border-[#42BDB0]"
                        >
                          <History className="h-3 w-3 text-[#42BDB0]" />
                          Scans
                        </button>
                        <button
                          type="button"
                          onClick={() => removeAssignment(assn._id, assn.volunteerId?.name)}
                          aria-label={`Remove ${assn.volunteerId?.name}`}
                          className="inline-flex items-center gap-1 rounded-full bg-[#EF4444]/15 px-3 py-1 text-xs font-bold text-[#EF4444] hover:bg-[#EF4444]/25"
                        >
                          <Trash2 className="h-3 w-3" />
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {historyDrawer.open && (
          <BentoCard className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase text-[#42BDB0]">
                  Volunteer Scan Audit
                </p>
                <h2 className="font-heading text-xl font-extrabold text-[#F4F0E9]">
                  {historyDrawer.volunteer?.name} ({historyDrawer.volunteer?.email})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setHistoryDrawer({ open: false, volunteer: null, scans: [], loading: false })}
                className="inline-flex items-center gap-1 rounded-full bg-[#202328] px-3 py-1.5 text-xs font-bold text-[#F4F0E9]"
              >
                <X className="h-3.5 w-3.5" /> Close
              </button>
            </div>

            {historyDrawer.loading ? (
              <SkeletonBlock className="h-24 w-full" />
            ) : historyDrawer.scans.length === 0 ? (
              <p className="text-xs text-[#A7A9AE]">No scans recorded by this volunteer for this event yet.</p>
            ) : (
              <div className="space-y-2">
                {historyDrawer.scans.slice(0, 15).map((s) => (
                  <div
                    key={s._id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl dark-surface px-4 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-[#42BDB0]">{s.ticketId}</span>
                      <span className="ml-2 text-[#A7A9AE]">
                        {s.gateId?.name || s.gateName || 'Event Gate'} • {s.reason}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          s.verificationResult === 'approved'
                            ? 'bg-[#22C55E]/20 text-[#22C55E]'
                            : 'bg-[#EF4444]/20 text-[#EF4444]'
                        }`}
                      >
                        {s.verificationResult}
                      </span>
                      <span className="text-[11px] text-[#A7A9AE]">
                        {new Date(s.scannedAt).toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </BentoCard>
        )}
      </FadeUp>
    </PageShell>
  );
}
