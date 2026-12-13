import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, KeyRound, Loader2, Mail, Send } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { apiFetch } from '../services/api';

export function VolunteerForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submittedMessage, setSubmittedMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Enter your registered volunteer email address.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiFetch('/api/auth/volunteer/request-reset', {
        method: 'POST',
        body: { email: trimmed },
      });
      setSubmittedMessage(
        data?.message ||
          'Your password reset request has been sent to your event organizer. You will receive your new login credentials once the organizer approves the request.'
      );
    } catch (err) {
      setError(err.message || 'Unable to submit password reset request.');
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
              to="/volunteer/login"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#42BDB0] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Volunteer Login
            </Link>
            <div className="mt-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#42BDB0]">
              <KeyRound className="h-4 w-4" />
              Gate Staff Recovery
            </div>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">
              Volunteer Password Reset
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#A7A9AE]">
              Please contact your event organizer to request a new password.
            </p>
          </div>

          {submittedMessage ? (
            <div className="space-y-5">
              <div className="rounded-3xl bg-[#22C55E]/15 border border-[#22C55E]/35 p-5">
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#22C55E]">
                  <CheckCircle2 className="h-5 w-5" />
                  Reset Request Submitted
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[#F4F0E9]">{submittedMessage}</p>
              </div>
              <Link to="/volunteer/login" className="block">
                <PillButton type="button" variant="secondary" className="w-full py-3.5">
                  Return to Volunteer Login
                </PillButton>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                  Volunteer Email
                </label>
                <div className="relative">
                  <Mail className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A7A9AE]" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="volunteer@example.com"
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
                    Sending Request...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Request Password Reset
                  </>
                )}
              </PillButton>
            </form>
          )}
        </div>
      </FadeUp>
    </PageShell>
  );
}
