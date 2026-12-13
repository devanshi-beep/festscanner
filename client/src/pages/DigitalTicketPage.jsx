import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, Calendar, Check, Download, Loader2, MapPin, ShieldCheck } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import {
  EmptyState,
  FadeUp,
  PillButton,
  SkeletonBlock,
} from '../components/common/MotionPrimitives';
import { QRPlaceholder } from '../components/tickets/QRPlaceholder';
import { useToast } from '../app/ToastContext';
import { apiFetch, apiUrl, getAccessToken, performRefresh } from '../services/api';

export function DigitalTicketPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const requestedId = searchParams.get('id') || '';

  const [tickets, setTickets] = useState([]);
  const [selectedId, setSelectedId] = useState(requestedId);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch('/api/tickets/my')
      .then((data) => {
        if (!active) return;
        const list = data.tickets || [];
        setTickets(list);
        if (list.length > 0 && (!requestedId || !list.some((t) => t._id === requestedId))) {
          setSelectedId(list[0]._id);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [requestedId]);

  const ticket = tickets.find((t) => t._id === selectedId) || tickets[0] || null;
  const accentColor = ticket?.eventId?.ticketBranding?.accentColor || '#FF7043';
  const entryInstructions =
    ticket?.eventId?.ticketConfig?.entryInstructions ||
    'Present this QR ticket at your assigned entry gate.';

  const handleDownloadPdf = async () => {
    if (!ticket || downloading) return;
    setDownloading(true);
    try {
      let res = await fetch(apiUrl(`/api/tickets/${ticket._id}/pdf`), {
        headers: { Authorization: `Bearer ${getAccessToken()}` },
        credentials: 'include',
      });
      if (res.status === 401) {
        const refreshed = await performRefresh();
        if (refreshed) {
          res = await fetch(apiUrl(`/api/tickets/${ticket._id}/pdf`), {
            headers: { Authorization: `Bearer ${getAccessToken()}` },
            credentials: 'include',
          });
        }
      }
      if (!res.ok) throw new Error('Unable to generate PDF ticket');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${ticket.ticketId}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setDownloaded(true);
      showToast({
        title: 'PDF Ticket Downloaded',
        description: `${ticket.ticketId}.pdf saved`,
        tone: 'success',
      });
      setTimeout(() => setDownloaded(false), 2400);
    } catch (err) {
      showToast({ title: 'Download Failed', description: err.message, tone: 'error' });
    } finally {
      setDownloading(false);
    }
  };

  const statusBadge =
    ticket?.status === 'valid'
      ? { label: 'VALID TICKET', cls: 'bg-[#22C55E] text-[#101114]', pulse: true }
      : ticket?.status === 'checked_in'
        ? { label: 'CHECKED IN', cls: 'bg-[#42BDB0] text-[#101114]', pulse: false }
        : { label: 'REVOKED', cls: 'bg-[#EF4444] text-white', pulse: false };

  return (
    <PageShell>
      <FadeUp className="mx-auto max-w-3xl">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/student"
            className="inline-flex items-center gap-2 rounded-full border border-[#F4F0E9]/10 bg-[#202328] px-4 py-2 text-xs font-bold text-[#F4F0E9] hover:bg-[#25282D]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            My Tickets
          </Link>

          {tickets.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {tickets.map((t) => (
                <button
                  key={t._id}
                  type="button"
                  onClick={() => setSelectedId(t._id)}
                  className={`rounded-full px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                    t._id === ticket?._id
                      ? 'bg-[#FF7043] text-[#101114]'
                      : 'bg-[#202328] text-[#A7A9AE] hover:text-[#F4F0E9]'
                  }`}
                >
                  {t.ticketId}
                </button>
              ))}
            </div>
          )}
        </div>

        {loading ? (
          <SkeletonBlock className="h-96 w-full rounded-4xl" />
        ) : !ticket ? (
          <EmptyState
            title="No tickets found"
            description="Register for an event to generate your cryptographically signed QR pass."
            action={
              <Link to="/register">
                <PillButton variant="primary">Register for Event</PillButton>
              </Link>
            }
          />
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="overflow-hidden rounded-4xl dark-card"
          >
            {/* Event Banner + Branding Header */}
            <div className="relative overflow-hidden p-6 sm:p-8 bg-gradient-to-br from-[#202328] via-[#25282D] to-[#181B20]">
              {ticket.eventId?.banner && (
                <img
                  src={ticket.eventId.banner}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
                />
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#202328] via-[#202328]/70 to-transparent"
              />
              <div
                className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-l-4 pl-3"
                style={{ borderColor: accentColor }}
              >
                <span className="rounded-full bg-[#101114]/85 px-3.5 py-1 text-xs font-bold text-[#F4F0E9] uppercase">
                  {ticket.eventId?.ticketBranding?.logo ||
                    (ticket.eventId?.category
                      ? `${ticket.eventId.category.replace(/_/g, ' ')} TICKET`
                      : 'EVENT TICKET')}
                </span>
                <span
                  className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-extrabold ${statusBadge.cls}`}
                >
                  {statusBadge.pulse && <span className="h-2 w-2 rounded-full bg-[#101114]" />}
                  {statusBadge.label}
                </span>
              </div>

              <h1 className="relative z-10 mt-4 font-heading text-2xl font-extrabold text-[#F4F0E9] sm:text-3xl">
                {ticket.eventId?.name}
              </h1>
            </div>

            {/* Perforated Divider */}
            <div className="relative flex items-center justify-between bg-[#25282D]">
              <div className="h-7 w-4 rounded-r-full bg-[#101114]" />
              <div className="flex-1 border-t-2 border-dashed border-[#F4F0E9]/15 mx-2" />
              <div className="h-7 w-4 rounded-l-full bg-[#101114]" />
            </div>

            <div className="grid gap-7 p-6 sm:p-8 md:grid-cols-12 md:items-center">
              <div className="md:col-span-7 space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#A7A9AE]">
                      Attendee Name
                    </p>
                    <p className="mt-1 font-heading text-lg font-extrabold text-[#F4F0E9] truncate">
                      {ticket.registrationId?.attendee?.name}
                    </p>
                    <p className="text-xs font-semibold text-[#A7A9AE] break-all">
                      {ticket.registrationId?.attendee?.externalId ||
                        ticket.registrationId?.attendee?.email}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#A7A9AE]">
                      Registration ID
                    </p>
                    <p className="mt-1 font-mono text-sm font-extrabold text-[#F4F0E9] break-all">
                      {ticket.registrationId?.registrationId}
                    </p>
                    <p className="font-mono text-xs text-[#42BDB0] break-all">{ticket.ticketId}</p>
                  </div>
                </div>

                <div className="space-y-2.5 rounded-3xl dark-surface p-4 text-sm">
                  <p className="flex items-center gap-2.5 font-semibold text-[#F4F0E9]">
                    <Calendar className="h-4 w-4 shrink-0 text-[#FF7043]" />
                    {new Date(ticket.eventId?.startTime).toLocaleString()}
                  </p>
                  <p className="flex items-center gap-2.5 font-semibold text-[#F4F0E9]">
                    <MapPin className="h-4 w-4 shrink-0 text-[#42BDB0]" />
                    {ticket.eventId?.venue}
                  </p>
                  <p className="text-xs text-[#A7A9AE] pt-1">{entryInstructions}</p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <PillButton
                    variant="primary"
                    onClick={handleDownloadPdf}
                    disabled={downloading}
                  >
                    {downloading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Generating PDF...
                      </>
                    ) : downloaded ? (
                      <>
                        <Check className="h-4 w-4" />
                        PDF Downloaded
                      </>
                    ) : (
                      <>
                        <Download className="h-4 w-4" />
                        Download PDF Ticket
                      </>
                    )}
                  </PillButton>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A7A9AE]">
                    <ShieldCheck className="h-4 w-4 text-[#42BDB0]" />
                    Verified Digital Ticket
                  </span>
                </div>
              </div>

              <div className="md:col-span-5 flex flex-col items-center justify-center rounded-3xl dark-surface p-6">
                <QRPlaceholder code={ticket.ticketId} qrToken={ticket.qrToken} size="lg" />
              </div>
            </div>
          </motion.div>
        )}
      </FadeUp>
    </PageShell>
  );
}
