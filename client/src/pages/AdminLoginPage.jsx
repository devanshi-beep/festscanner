import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, Loader2, Lock, Mail, ShieldCheck, User } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { usePreviewSession } from '../app/SessionContext';

export function AdminLoginPage() {
  const navigate = useNavigate();
  const { login, registerOrganizer } = usePreviewSession();

  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }

    if (mode === 'signup') {
      if (name.trim().length < 2 || organizationName.trim().length < 2) {
        setError('Organizer name and organization name must be at least 2 characters.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
    } else if (password.length < 1) {
      setError('Password is required.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await registerOrganizer({
          name: name.trim(),
          email: trimmedEmail,
          password,
          organizationName: organizationName.trim(),
        });
      } else {
        await login({ email: trimmedEmail, password, portalRole: 'admin' });
      }
      navigate('/admin');
    } catch (err) {
      setError(err.message || 'Authentication failed.');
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
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FF7043] text-[#101114]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <span className="mt-5 inline-block rounded-full bg-[#42BDB0]/15 px-3 py-1 text-[11px] font-bold text-[#42BDB0]">
                Organizer Workspace
              </span>
              <h1 className="mt-3 font-heading text-3xl font-extrabold text-[#F4F0E9]">
                {mode === 'login' ? 'Organizer Login' : 'Create Organizer'}
              </h1>
              <p className="mt-2.5 text-sm leading-relaxed text-[#A7A9AE]">
                Create and manage multiple independent events under your organization, configure
                custom fields, assign gate volunteers, and track live check-ins.
              </p>
            </div>

            <div className="mt-8 rounded-3xl bg-[#101114] border border-[#F4F0E9]/10 p-4 text-xs">
              <p className="font-bold text-[#F4F0E9]">Other Portals</p>
              <div className="mt-1.5 flex gap-3">
                <Link to="/login" className="font-bold text-[#FF7043] hover:underline">
                  Attendee Login
                </Link>
                <Link to="/volunteer/login" className="font-bold text-[#42BDB0] hover:underline">
                  Volunteer Login
                </Link>
              </div>
            </div>
          </div>

          <div className="md:col-span-7 p-7 sm:p-10">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-heading text-2xl font-extrabold text-[#F4F0E9]">
                {mode === 'login' ? 'Sign in to Console' : 'Organizer Sign Up'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setMode((m) => (m === 'login' ? 'signup' : 'login'));
                  setError('');
                }}
                className="text-xs font-bold text-[#42BDB0] hover:underline"
              >
                {mode === 'login' ? 'Create Organization →' : 'Existing Organizer?'}
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {mode === 'signup' && (
                <>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                      Organizer Name
                    </label>
                    <div className="relative">
                      <User className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A7A9AE]" />
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your full name"
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                      Organization Name
                    </label>
                    <div className="relative">
                      <Building2 className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A7A9AE]" />
                      <input
                        type="text"
                        value={organizationName}
                        onChange={(e) => setOrganizationName(e.target.value)}
                        placeholder="Organization or Event Team Name"
                        className={inputClass}
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#A7A9AE] mb-1.5">
                  Email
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
                  {mode === 'login' && (
                    <Link
                      to="/forgot-password?role=organizer"
                      className="text-xs font-bold text-[#42BDB0] hover:underline"
                    >
                      Forgot Password?
                    </Link>
                  )}
                </div>
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A7A9AE]" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'Minimum 8 characters' : '••••••••'}
                    className={inputClass}
                  />
                </div>
                {mode === 'signup' && (
                  <p className="mt-1.5 text-[11px] text-[#A7A9AE]">
                    Use at least 8 characters for your organizer password.
                  </p>
                )}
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
                    Authenticating...
                  </>
                ) : (
                  <>
                    {mode === 'login' ? 'Sign In to Console' : 'Create Organization & Sign In'}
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
