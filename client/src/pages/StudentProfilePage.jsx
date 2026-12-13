import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageShell } from '../components/layout/PageShell';
import { BentoCard, FadeUp, PillButton } from '../components/common/MotionPrimitives';
import { usePreviewSession } from '../app/SessionContext';
import { useToast } from '../app/ToastContext';
import { apiFetch } from '../services/api';

export function StudentProfilePage() {
  const { user, loadProfile } = usePreviewSession();
  const { showToast } = useToast();

  const [form, setForm] = useState({
    name: user?.name || '',
    studentId: user?.studentId || '',
    department: user?.department || '',
    year: user?.year || '',
    phone: user?.phone || '',
  });
  const [saving, setSaving] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/auth/me', {
        method: 'PATCH',
        body: form,
      });
      await loadProfile();
      showToast({ title: 'Profile Updated', tone: 'success' });
    } catch (err) {
      showToast({ title: 'Update Failed', description: err.message, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-2xl border border-[#F4F0E9]/10 bg-[#101114] px-4 py-2.5 text-sm text-[#F4F0E9] outline-none focus:border-[#FF7043]';

  return (
    <PageShell>
      <FadeUp className="mx-auto max-w-3xl space-y-6">
        <div>
          <span className="rounded-full bg-[#42BDB0]/15 px-3.5 py-1 text-xs font-bold text-[#42BDB0]">
            Attendee Profile
          </span>
          <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9]">{user?.name}</h1>
          <p className="text-sm text-[#A7A9AE]">{user?.email}</p>
        </div>

        <BentoCard className="p-6 sm:p-8">
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 text-sm">
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#A7A9AE] mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#A7A9AE] mb-1">
                  Enrollment / ID
                </label>
                <input
                  type="text"
                  value={form.studentId}
                  onChange={(e) => setForm({ ...form, studentId: e.target.value })}
                  className={`${inputClass} font-mono uppercase`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#A7A9AE] mb-1">
                  Department / Organization
                </label>
                <input
                  type="text"
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[#A7A9AE] mb-1">
                  Phone
                </label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="border-t border-[#F4F0E9]/10 pt-5 flex flex-wrap items-center justify-between gap-3">
              <PillButton type="submit" variant="primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Profile'}
              </PillButton>
              <Link to="/ticket" className="text-xs font-bold text-[#42BDB0] hover:underline">
                View Ticket Details →
              </Link>
            </div>
          </form>
        </BentoCard>
      </FadeUp>
    </PageShell>
  );
}
