import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail, ScanLine } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { usePreviewSession } from '../app/SessionContext';

export function VolunteerLoginPage() {
  const navigate = useNavigate();
  const { login } = usePreviewSession();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim().includes('@') || !password) {
      setError('Enter your volunteer email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const profile = await login({ email: email.trim(), password, portalRole: 'volunteer' });
      if (profile?.user?.mustChangePassword) {
        navigate('/volunteer/change-password');
      } else {
        navigate('/volunteer/scanner');
      }
    } catch (err) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] py-3 pl-11 pr-4 text-sm font-medium text-[#F4F0E9] placeholder:text-[#A7A9AE]/60 outline-none focus:border-[#FF7043]';

  return (
    <PageShell>
      <FadeUp className="mx-auto max-w-4xl">
        <div className="grid overflow-hidden rounded-4xl dark-card md:grid-cols-12">
          <div className="md:col-span-5 bg-[#202328] border-b md:border-b-0 md:border-r border-[#F4F0E9]/10 p-8 flex flex-col justify-between">
            <div>
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#42BDB0] text-[#101114]">
                <ScanLine className="h-5 w-5" />
              </div>
              <span className="mt-5 inline-block rounded-full bg-[#42BDB0]/15 px-3 py-1 text-[11px] font-bold text-[#42BDB0]">
                Gate Staff Portal
              </span>
              <h1 className="mt-3 font-heading text-3xl font-extrabold text-[#F4F0E9]">
                Volunteer Login
              </h1>
              <p className="mt-2.5 text-sm leading-relaxed text-[#A7A9AE]">
                Sign in to access your assigned event gate QR scanner, scan history, and offline
                synchronization queue.
              </p>
            </div>

            <div className="mt-8 rounded-3xl bg-[#101114] border border-[#F4F0E9]/10 p-4 text-xs">
              <p className="font-bold text-[#F4F0E9]">Other Portals</p>
              <div className="mt-1.5 flex gap-3">
                <Link to="/login" className="font-bold text-[#42BDB0] hover:underline">
                  Attendee Login
                </Link>
                <Link to="/admin/login" className="font-bold text-[#FF7043] hover:underline">
                  Organizer Login
                </Link>
              </div>
            </div>
          </div>

          <div className="md:col-span-7 p-7 sm:p-10">
            <h2 className="font-heading text-2xl font-extrabold text-[#F4F0E9]">
              Access Gate Scanner
            </h2>
            <p className="mt-1 text-xs text-[#A7A9AE]">
              Use the volunteer credentials assigned by your event organizer.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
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
                    placeholder="name@example.com"
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE]">
                    Password
                  </label>
                  <Link
                    to="/volunteer/forgot-password"
                    className="text-xs font-bold text-[#42BDB0] hover:underline"
                  >
                    Forgot Password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A7A9AE]" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className={`${inputClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-[#A7A9AE] hover:text-[#F4F0E9]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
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
                    Signing In...
                  </>
                ) : (
                  <>
                    Sign In to Scanner
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </PillButton>
            </form>
          </div>
        </div>
      </FadeUp>
    </PageShell>
  );
}
