import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, Lock } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { usePreviewSession } from '../app/SessionContext';
import { useToast } from '../app/ToastContext';
import { apiFetch } from '../services/api';

export function VolunteerChangePasswordPage() {
  const navigate = useNavigate();
  const { user, setSessionFromRegistration } = usePreviewSession();
  const { showToast } = useToast();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (!/[A-Za-z]/.test(newPassword) || !/[\d\W_]/.test(newPassword)) {
      setError('Password must include at least one letter and one number or symbol.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiFetch('/api/auth/volunteer/complete-first-login', {
        method: 'POST',
        body: { newPassword, confirmPassword },
      });
      await setSessionFromRegistration(data.accessToken);
      showToast({
        title: 'Private Password Saved',
        description: 'Redirecting to your assigned gate scanner.',
        tone: 'success',
      });
      navigate('/volunteer/scanner', { replace: true });
    } catch (err) {
      setError(err.message || 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] py-3 pl-11 pr-11 text-sm font-medium text-[#F4F0E9] placeholder:text-[#A7A9AE]/60 outline-none focus:border-[#FF7043]';

  return (
    <PageShell>
      <FadeUp className="mx-auto max-w-xl">
        <div className="rounded-4xl dark-card p-7 sm:p-10 space-y-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#42BDB0]">
              <KeyRound className="h-4 w-4" />
              First Login Security
            </div>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">
              Set Your Private Password
            </h1>
            <p className="mt-1.5 text-sm text-[#A7A9AE]">
              Welcome{user?.name ? `, ${user.name}` : ''}. Replace your organizer-issued temporary
              password with a private password to access your gate scanner.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                New Private Password
              </label>
              <div className="relative">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A7A9AE]" />
                <input
                  type={showNewPwd ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 chars (letter + number/symbol)"
                  className={inputClass}
                />
                <button
                  type="button"
                  aria-label={showNewPwd ? 'Hide new password' : 'Show new password'}
                  onClick={() => setShowNewPwd((v) => !v)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#A7A9AE] hover:text-[#F4F0E9]"
                >
                  {showNewPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                Confirm New Password
              </label>
              <div className="relative">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A7A9AE]" />
                <input
                  type={showConfirmPwd ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter private password"
                  className={inputClass}
                />
                <button
                  type="button"
                  aria-label={showConfirmPwd ? 'Hide confirm password' : 'Show confirm password'}
                  onClick={() => setShowConfirmPwd((v) => !v)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#A7A9AE] hover:text-[#F4F0E9]"
                >
                  {showConfirmPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <p className="rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/30 px-4 py-2.5 text-xs font-bold text-[#EF4444]">
                {error}
              </p>
            )}

            <PillButton type="submit" variant="primary" disabled={submitting} className="w-full py-3.5">
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving Password...
                </>
              ) : (
                <>
                  Save Password &amp; Open Scanner
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </PillButton>
          </form>
        </div>
      </FadeUp>
    </PageShell>
  );
}
