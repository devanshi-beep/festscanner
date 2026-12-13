import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, CheckCircle2, Clock, MapPin, Ticket } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import {
  BentoCard,
  EmptyState,
  FadeUp,
  PillButton,
  SkeletonBlock,
} from '../components/common/MotionPrimitives';
import { QRPlaceholder } from '../components/tickets/QRPlaceholder';
import { usePreviewSession } from '../app/SessionContext';
import { useToast } from '../app/ToastContext';
import { useEventSocket } from '../hooks/useEventSocket';
import { apiFetch } from '../services/api';

export function StudentDashboardPage() {
  const { user } = usePreviewSession();
  const { showToast } = useToast();
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch('/api/tickets/my')
      .then((data) => {
        if (active) setTickets(data.tickets || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEventSocket(null, {
    'ticket:checkedIn': (payload) => {
      if (!payload?.ticketId) return;
      setTickets((prev) =>
        prev.map((t) =>
          t.ticketId === payload.ticketId
            ? { ...t, status: 'checked_in', checkedInAt: payload.checkedInAt }
            : t
        )
      );
      showToast({
        title: 'Ticket Checked In',
        description: `Pass ${payload.ticketId} was admitted at the gate.`,
        tone: 'success',
      });
    },
  });

  return (
    <PageShell>
      <FadeUp className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
              Attendee Tickets
            </span>
            <h1 className="mt-2 font-heading text-3xl font-extrabold text-[#F4F0E9] sm:text-4xl">
              My Tickets — {user?.name}
            </h1>
          </div>
          <Link to="/register">
            <PillButton variant="secondary">Register Another Event</PillButton>
          </Link>
        </div>

        {loading ? (
          <div className="grid gap-6 md:grid-cols-2">
            <SkeletonBlock className="h-72 rounded-4xl" />
            <SkeletonBlock className="h-72 rounded-4xl" />
          </div>
        ) : tickets.length === 0 ? (
          <EmptyState
            title="No tickets yet"
            description="Your secure QR tickets will appear here as soon as you register for an event."
            action={
              <Link to="/register">
                <PillButton variant="primary">Register for an Event</PillButton>
              </Link>
            }
          />
        ) : (
          <div className="grid gap-6 md:grid-cols-2">
            {tickets.map((t) => {
              const isCheckedIn = t.status === 'checked_in';
              const isRevoked = t.status === 'revoked';
              return (
                <BentoCard
                  key={t._id}
                  hoverLift
                  className="overflow-hidden p-5 sm:p-6 flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="relative overflow-hidden rounded-2xl">
                      {t.eventId?.banner ? (
                        <img
                          src={t.eventId.banner}
                          alt={t.eventId?.name}
                          className="h-32 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-28 w-full items-end bg-gradient-to-br from-[#202328] via-[#25282D] to-[#42BDB0]/25 p-3">
                          <span className="rounded-full bg-[#101114]/80 px-2.5 py-1 text-[10px] font-bold uppercase text-[#42BDB0]">
                            {t.eventId?.category
                              ? t.eventId.category.replace(/_/g, ' ')
                              : 'EVENT'}
                          </span>
                        </div>
                      )}
                      <span
                        className={`absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase ${
                          isCheckedIn
                            ? 'bg-[#22C55E] text-[#101114]'
                            : isRevoked
                              ? 'bg-[#EF4444] text-white'
                              : 'bg-[#101114]/90 text-[#22C55E]'
                        }`}
                      >
                        {isCheckedIn ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <Clock className="h-3.5 w-3.5" />
                        )}
                        {t.status.replace('_', ' ')}
                      </span>
                    </div>

                    <h2 className="mt-4 font-heading text-xl font-extrabold text-[#F4F0E9]">
                      {t.eventId?.name}
                    </h2>

                    <div className="mt-3 space-y-1.5 text-xs text-[#A7A9AE]">
                      <p className="flex items-center gap-2">
                        <Calendar className="h-3.5 w-3.5 text-[#FF7043]" />
                        {new Date(t.eventId?.startTime).toLocaleString()}
                      </p>
                      <p className="flex items-center gap-2">
                        <MapPin className="h-3.5 w-3.5 text-[#42BDB0]" />
                        {t.eventId?.venue}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#F4F0E9]/10 pt-4">
                    <div className="flex items-center gap-3">
                      <QRPlaceholder code="" qrToken={t.qrToken} size="md" />
                      <div className="text-xs">
                        <p className="text-[#A7A9AE]">Ticket ID</p>
                        <p className="font-mono font-bold text-[#F4F0E9]">{t.ticketId}</p>
                        <p className="mt-1 text-[#A7A9AE]">Reg ID</p>
                        <p className="font-mono font-bold text-[#F4F0E9]">
                          {t.registrationId?.registrationId}
                        </p>
                      </div>
                    </div>

                    <Link to={`/ticket?id=${t._id}`}>
                      <PillButton variant="primary" className="text-xs px-4 py-2">
                        <Ticket className="h-3.5 w-3.5" />
                        Ticket Details
                      </PillButton>
                    </Link>
                  </div>
                </BentoCard>
              );
            })}
          </div>
        )}
      </FadeUp>
    </PageShell>
  );
}
