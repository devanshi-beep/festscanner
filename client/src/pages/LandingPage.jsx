import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, QrCode, ScanLine, ShieldCheck, Ticket } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { BentoCard, PillButton } from '../components/common/MotionPrimitives';

const HERO_WORDS = ['One Platform.', 'Every Event.', 'Seamless', 'Entry.'];

export function LandingPage() {
  return (
    <PageShell>
      {/* HERO SECTION */}
      <section className="relative overflow-hidden rounded-4xl border border-[#F4F0E9]/10 bg-[#202328] p-7 sm:p-11 shadow-soft">
        {/* Subtle anime concert stage atmospheric backdrop */}
        <img
          src="/art/concert-stage-anime.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 mix-blend-screen"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#101114]/95 via-[#101114]/80 to-[#101114]/45"
        />
        {/* Subtle turquoise & orange ambient glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-20 -top-24 h-72 w-72 rounded-full bg-[#42BDB0]/20 blur-3xl ambient-float"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 right-1/3 h-64 w-64 rounded-full bg-[#FF7043]/15 blur-3xl ambient-float"
        />

        <div className="relative z-10 grid gap-8 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7 min-w-0">
            <motion.span
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="inline-flex items-center gap-2 rounded-full bg-[#42BDB0]/15 border border-[#42BDB0]/35 px-3.5 py-1.5 text-xs font-bold text-[#42BDB0]"
            >
              <QrCode className="h-3.5 w-3.5" />
              FEST CHECK-IN
            </motion.span>

            <h1 className="mt-5 font-heading text-4xl font-extrabold leading-[1.06] tracking-tight text-[#F4F0E9] sm:text-5xl lg:text-6xl">
              {HERO_WORDS.map((word, idx) => (
                <motion.span
                  key={`${word}-${idx}`}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.35,
                    delay: idx * 0.06,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className={`mr-[0.26em] inline-block ${
                    idx >= 2 ? 'text-[#FF7043]' : 'text-[#F4F0E9]'
                  }`}
                >
                  {word}
                </motion.span>
              ))}
            </h1>

            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.3 }}
              className="mt-4 max-w-xl text-sm leading-relaxed text-[#A7A9AE] sm:text-base"
            >
              A unified registration, secure QR ticketing, and gate entry verification platform
              built for colleges, universities, organizations, companies, clubs, concerts,
              workshops, conferences, and private events.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.38 }}
              className="mt-8 flex flex-wrap items-center gap-3"
            >
              <Link to="/register">
                <PillButton variant="primary" className="px-6 py-3.5 text-sm sm:text-base">
                  Get Started
                  <ArrowRight className="h-4 w-4" />
                </PillButton>
              </Link>
              <Link to="/admin/login">
                <PillButton variant="secondary" className="px-6 py-3.5 text-sm sm:text-base">
                  <ShieldCheck className="h-4 w-4 text-[#42BDB0]" />
                  Organizer Login
                </PillButton>
              </Link>
            </motion.div>
          </div>

          {/* Event Showcase Poster Frame */}
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4, delay: 0.2 }}
            className="lg:col-span-5 min-w-0"
          >
            <div className="relative overflow-hidden rounded-3xl border border-[#42BDB0]/35 bg-[#42BDB0] p-2 shadow-soft">
              <img
                src="/art/campus-fest-cutout.jpg"
                alt="Illustrated event attendees holding digital QR tickets"
                className="h-64 w-full rounded-2xl object-cover sm:h-72"
              />
              <div className="mt-2 flex items-center justify-between rounded-2xl bg-[#101114] px-4 py-2.5 text-xs">
                <span className="font-heading font-bold text-[#F4F0E9]">
                  Verified Digital Tickets
                </span>
                <span className="rounded-full bg-[#42BDB0]/20 px-2.5 py-0.5 font-bold text-[#42BDB0]">
                  Offline-Ready Gate Sync
                </span>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* CORE PLATFORM WORKFLOWS */}
      <section className="mt-8 grid gap-5 md:grid-cols-3">
        <BentoCard hoverLift className="p-6 flex flex-col justify-between">
          <div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FF7043]/15 text-[#FF7043]">
              <Ticket className="h-5 w-5" />
            </div>
            <h2 className="mt-4 font-heading text-lg font-extrabold text-[#F4F0E9]">
              Event Registration &amp; Tickets
            </h2>
            <p className="mt-1.5 text-sm text-[#A7A9AE]">
              Register through an event&apos;s shareable URL and receive a verified digital QR
              ticket and downloadable PDF pass.
            </p>
          </div>
          <div className="mt-5 flex items-center gap-4 text-xs font-bold">
            <Link to="/register" className="text-[#FF7043] hover:underline">
              Register →
            </Link>
            <Link to="/login" className="text-[#F4F0E9] hover:underline">
              Attendee Login →
            </Link>
          </div>
        </BentoCard>

        <BentoCard hoverLift className="p-6 flex flex-col justify-between">
          <div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#42BDB0]/15 text-[#42BDB0]">
              <ScanLine className="h-5 w-5" />
            </div>
            <h2 className="mt-4 font-heading text-lg font-extrabold text-[#F4F0E9]">
              Volunteer Gate Verification
            </h2>
            <p className="mt-1.5 text-sm text-[#A7A9AE]">
              High-contrast mobile camera scanner with atomic duplicate blocking and offline queue
              sync.
            </p>
          </div>
          <div className="mt-5">
            <Link to="/volunteer/login" className="text-xs font-bold text-[#42BDB0] hover:underline">
              Volunteer Scanner Login →
            </Link>
          </div>
        </BentoCard>

        <BentoCard hoverLift className="p-6 flex flex-col justify-between">
          <div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F4F0E9]/10 text-[#F4F0E9]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h2 className="mt-4 font-heading text-lg font-extrabold text-[#F4F0E9]">
              Organizer Control Console
            </h2>
            <p className="mt-1.5 text-sm text-[#A7A9AE]">
              Create multiple independent events, configure custom fields, assign gates, and export
              reports.
            </p>
          </div>
          <div className="mt-5">
            <Link to="/admin/login" className="text-xs font-bold text-[#FF7043] hover:underline">
              Organizer Login →
            </Link>
          </div>
        </BentoCard>
      </section>
    </PageShell>
  );
}
