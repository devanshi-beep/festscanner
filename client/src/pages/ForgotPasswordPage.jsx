import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { apiFetch } from '../services/api';

function formatCountdown(totalSec) {
  const sec = Math.max(0, Number(totalSec) || 0);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawRole = searchParams.get('role');
  const portalRole = rawRole === 'organizer' ? 'organizer' : 'attendee';
  const loginPath = portalRole === 'organizer' ? '/admin/login' : '/login';
  const roleLabel = portalRole === 'organizer' ? 'Organizer Account' : 'Attendee Account';

  const [step, setStep] = useState('email'); // 'email' | 'otp' | 'password' | 'done'
  const [email, setEmail] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);

  const [expiresRemaining, setExpiresRemaining] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (expiresRemaining <= 0 && resendCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setExpiresRemaining((s) => (s > 0 ? s - 1 : 0));
      setResendCooldown((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresRemaining, resendCooldown]);

  const handleRequestOtp = async (e) => {
    if (e) e.preventDefault();
    setError('');
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Enter a valid registered email address.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiFetch('/api/auth/forgot-password/request-otp', {
        method: 'POST',
        body: { email: trimmed, portalRole },
      });
      setInfoMessage(
        'If this email is registered, a verification code will be sent to your email.'
      );
      setExpiresRemaining(data?.expiresInSeconds || 300);
      setResendCooldown(data?.cooldownSeconds || 60);
      setOtp('');
      setStep('otp');
    } catch (err) {
      if (err.details?.retryAfterSeconds) {
        setResendCooldown(Number(err.details.retryAfterSeconds));
      }
      setError(err.message || 'Unable to send verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError('');
    const cleanOtp = otp.replace(/\D/g, '');
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Enter the 6-digit verification code sent to your email.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiFetch('/api/auth/forgot-password/verify-otp', {
        method: 'POST',
        body: {
          email: email.trim(),
          otp: cleanOtp,
          portalRole,
        },
      });
      setResetToken(data.resetToken);
      setStep('password');
    } catch (err) {
      setError(err.message || 'Invalid or expired verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e) => {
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
      await apiFetch('/api/auth/forgot-password/reset-password', {
        method: 'POST',
        body: {
          resetToken,
          newPassword,
          confirmPassword,
        },
      });
      setNewPassword('');
      setConfirmPassword('');
      setResetToken('');
      setStep('done');
    } catch (err) {
      setError(err.message || 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] py-3 pl-11 pr-4 text-sm font-medium text-[#F4F0E9] placeholder:text-[#A7A9AE]/60 outline-none focus:border-[#FF7043]';

  return (
    <PageShell>
      <FadeUp className="mx-auto max-w-xl">
        <div className="rounded-4xl dark-card p-7 sm:p-10 space-y-6">
          <div>
            <Link
              to={loginPath}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#42BDB0] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to {portalRole === 'organizer' ? 'Organizer Login' : 'Attendee Login'}
            </Link>
            <div className="mt-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#42BDB0]">
              <KeyRound className="h-4 w-4" />
              {roleLabel} Recovery
            </div>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">
              Forgot Password
            </h1>
            <p className="mt-1.5 text-sm text-[#A7A9AE]">
              Verify your registered email with a one-time 6-digit code to set a new password.
            </p>
          </div>

          {step === 'email' && (
            <form onSubmit={handleRequestOtp} noValidate className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                  Registered Email Address
                </label>
                <div className="relative">
                  <Mail className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A7A9AE]" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className={inputClass}
                  />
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
                    Sending Verification Code...
                  </>
                ) : (
                  <>
                    Send Verification Code
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </PillButton>
            </form>
          )}

          {step === 'otp' && (
            <form onSubmit={handleVerifyOtp} noValidate className="space-y-4">
              <div className="rounded-2xl bg-[#42BDB0]/15 border border-[#42BDB0]/30 px-4 py-3 text-xs font-semibold text-[#F4F0E9]">
                {infoMessage}
              </div>

              <div className="flex items-center justify-between text-xs text-[#A7A9AE]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#42BDB0]">
                  <Clock className="h-3.5 w-3.5" />
                  {expiresRemaining > 0
                    ? `Expires in ${formatCountdown(expiresRemaining)}`
                    : 'Code expired — request a new one'}
                </span>
                <span className="truncate max-w-[200px]">{email.trim().toLowerCase()}</span>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                  6-Digit Verification Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-4 py-3.5 text-center font-mono text-2xl font-extrabold tracking-[0.4em] text-[#F4F0E9] outline-none focus:border-[#FF7043]"
                />
              </div>

              {error && (
                <p className="rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/30 px-4 py-2.5 text-xs font-bold text-[#EF4444]">
                  {error}
                </p>
              )}

              <PillButton
                type="submit"
                variant="primary"
                disabled={submitting || expiresRemaining === 0}
                className="w-full py-3.5"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  'Verify Code'
                )}
              </PillButton>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setError('');
                  }}
                  className="font-bold text-[#A7A9AE] hover:text-[#F4F0E9]"
                >
                  Change Email
                </button>
                <button
                  type="button"
                  disabled={resendCooldown > 0 || submitting}
                  onClick={() => handleRequestOtp()}
                  className="inline-flex items-center gap-1.5 font-bold text-[#42BDB0] disabled:text-[#A7A9AE]/50 hover:underline"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
                </button>
              </div>
            </form>
          )}

          {step === 'password' && (
            <form onSubmit={handleResetPassword} noValidate className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A7A9AE]" />
                  <input
                    type={showNewPwd ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 chars (letter + number/symbol)"
                    className={`${inputClass} pr-11`}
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
                    placeholder="Re-enter new password"
                    className={`${inputClass} pr-11`}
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

              <p className="text-[11px] text-[#A7A9AE]">
                Use at least 8 characters including a letter and a number or symbol.
              </p>

              {error && (
                <p className="rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/30 px-4 py-2.5 text-xs font-bold text-[#EF4444]">
                  {error}
                </p>
              )}

              <PillButton type="submit" variant="primary" disabled={submitting} className="w-full py-3.5">
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Updating Password...
                  </>
                ) : (
                  'Set New Password'
                )}
              </PillButton>
            </form>
          )}

          {step === 'done' && (
            <div className="space-y-5">
              <div className="rounded-3xl bg-[#22C55E]/15 border border-[#22C55E]/35 p-5">
                <div className="flex items-center gap-2.5 text-base font-extrabold text-[#22C55E]">
                  <CheckCircle2 className="h-5 w-5" />
                  Password Updated
                </div>
                <p className="mt-2 text-sm text-[#F4F0E9]">
                  Your password has been successfully updated. You can now log in using your new
                  password.
                </p>
              </div>

              <PillButton
                type="button"
                variant="primary"
                onClick={() => navigate(loginPath)}
                className="w-full py-3.5"
              >
                Return to {portalRole === 'organizer' ? 'Organizer Login' : 'Attendee Login'}
                <ArrowRight className="h-4 w-4" />
              </PillButton>
            </div>
          )}
        </div>
      </FadeUp>
    </PageShell>
  );
}
