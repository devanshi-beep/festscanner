import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Award, Briefcase, Calendar, Music, Sparkles, Trophy, Wrench } from 'lucide-react';

function resolveCategoryTheme(rawCategory = '') {
  const cat = String(rawCategory || '')
    .trim()
    .toLowerCase();

  if (/(fest|campus|cultural|carnival|freshers|annual day)/.test(cat)) {
    return {
      key: 'college_fest',
      label: rawCategory.trim() || 'College Fest',
      Icon: Sparkles,
      gradient: 'from-[#18292B] via-[#202328] to-[#3B2119]',
      spotA: '#42BDB0',
      spotB: '#FF7043',
      accentText: 'text-[#42BDB0]',
      confetti: true,
    };
  }
  if (/(concert|music|dj|band|gig|live show|live performance|night)/.test(cat)) {
    return {
      key: 'concert',
      label: rawCategory.trim() || 'Live Concert',
      Icon: Music,
      gradient: 'from-[#1B1630] via-[#202328] to-[#361A26]',
      spotA: '#A855F7',
      spotB: '#FF7043',
      accentText: 'text-[#FF7043]',
      equalizer: true,
    };
  }
  if (/(workshop|seminar|bootcamp|hackathon|coding|lab|training)/.test(cat)) {
    return {
      key: 'workshop',
      label: rawCategory.trim() || 'Workshop',
      Icon: Wrench,
      gradient: 'from-[#14272B] via-[#1C2228] to-[#23272E]',
      spotA: '#42BDB0',
      spotB: '#38BDF8',
      accentText: 'text-[#42BDB0]',
      grid: true,
    };
  }
  if (/(conference|summit|symposium|expo|exhibition|meetup)/.test(cat)) {
    return {
      key: 'conference',
      label: rawCategory.trim() || 'Conference',
      Icon: Briefcase,
      gradient: 'from-[#162033] via-[#1E232B] to-[#242830]',
      spotA: '#60A5FA',
      spotB: '#42BDB0',
      accentText: 'text-[#60A5FA]',
      rings: true,
    };
  }
  if (/(sport|athletic|tournament|cricket|football|marathon|match)/.test(cat)) {
    return {
      key: 'sports',
      label: rawCategory.trim() || 'Sports Event',
      Icon: Trophy,
      gradient: 'from-[#162922] via-[#1F2328] to-[#332216]',
      spotA: '#22C55E',
      spotB: '#FF7043',
      accentText: 'text-[#22C55E]',
      stripes: true,
    };
  }
  return {
    key: 'general',
    label: rawCategory.trim() || 'Event Ticket',
    Icon: rawCategory.trim() ? Award : Calendar,
    gradient: 'from-[#202328] via-[#25282D] to-[#2B221F]',
    spotA: '#42BDB0',
    spotB: '#FF7043',
    accentText: 'text-[#42BDB0]',
  };
}

const CONFETTI_PIECES = [
  { left: '12%', top: '20%', color: '#FF7043', delay: 0, dx: 8, dy: -12, size: 7 },
  { left: '24%', top: '62%', color: '#42BDB0', delay: 0.4, dx: -6, dy: -14, size: 6 },
  { left: '42%', top: '28%', color: '#FFC857', delay: 0.8, dx: 10, dy: -10, size: 8 },
  { left: '58%', top: '55%', color: '#FF7043', delay: 0.2, dx: -8, dy: -12, size: 6 },
  { left: '72%', top: '22%', color: '#42BDB0', delay: 0.6, dx: 6, dy: -14, size: 7 },
  { left: '86%', top: '58%', color: '#FFC857', delay: 1.0, dx: -10, dy: -10, size: 6 },
];

export function EventVisualBanner({ event, statusBadge }) {
  const prefersReduced = useReducedMotion();
  const [imgFailed, setImgFailed] = useState(false);

  const hasCustomBanner = Boolean(event?.banner && !imgFailed);
  const theme = resolveCategoryTheme(event?.category);
  const CategoryIcon = theme.Icon;

  return (
    <div className="relative h-44 w-full overflow-hidden rounded-2xl bg-[#181B20] border border-[#F4F0E9]/10">
      {hasCustomBanner ? (
        <img
          src={event.banner}
          alt={event.name || 'Event banner'}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className={`relative h-full w-full bg-gradient-to-br ${theme.gradient}`}>
          {/* Shifting spotlight glows */}
          <motion.div
            aria-hidden="true"
            animate={
              prefersReduced
                ? undefined
                : { x: [-12, 18, -12], y: [-6, 10, -6], opacity: [0.35, 0.55, 0.35] }
            }
            transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute -left-10 -top-12 h-40 w-40 rounded-full blur-2xl"
            style={{ backgroundColor: theme.spotA }}
          />
          <motion.div
            aria-hidden="true"
            animate={
              prefersReduced
                ? undefined
                : { x: [14, -14, 14], y: [8, -8, 8], opacity: [0.28, 0.48, 0.28] }
            }
            transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute -bottom-12 -right-8 h-44 w-44 rounded-full blur-2xl"
            style={{ backgroundColor: theme.spotB }}
          />

          {/* College Fest: Stage spotlight beams, fest pennants, crowd silhouette & floating confetti */}
          {theme.confetti && (
            <>
              <motion.div
                aria-hidden="true"
                animate={prefersReduced ? undefined : { rotate: [-6, 6, -6] }}
                transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
                style={{ originX: '50%', originY: '0%' }}
                className="pointer-events-none absolute left-1/4 -top-6 h-52 w-24 bg-gradient-to-b from-[#42BDB0]/25 via-[#42BDB0]/5 to-transparent blur-sm"
              />
              <motion.div
                aria-hidden="true"
                animate={prefersReduced ? undefined : { rotate: [6, -6, 6] }}
                transition={{ duration: 6.2, repeat: Infinity, ease: 'easeInOut' }}
                style={{ originX: '50%', originY: '0%' }}
                className="pointer-events-none absolute right-1/4 -top-6 h-52 w-24 bg-gradient-to-b from-[#FF7043]/25 via-[#FF7043]/5 to-transparent blur-sm"
              />

              {/* Lightweight SVG fest bunting & crowd skyline */}
              <svg
                aria-hidden="true"
                viewBox="0 0 400 120"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-40"
                preserveAspectRatio="none"
              >
                <path
                  d="M0,18 Q100,40 200,20 T400,22"
                  fill="none"
                  stroke="#F4F0E9"
                  strokeOpacity="0.22"
                  strokeWidth="1.5"
                />
                <polygon points="35,24 47,26 40,38" fill="#FF7043" fillOpacity="0.7" />
                <polygon points="75,30 87,31 80,43" fill="#42BDB0" fillOpacity="0.7" />
                <polygon points="118,30 130,29 124,42" fill="#FFC857" fillOpacity="0.7" />
                <polygon points="275,26 287,25 281,38" fill="#FF7043" fillOpacity="0.7" />
                <polygon points="320,24 332,25 326,37" fill="#42BDB0" fillOpacity="0.7" />
                <polygon points="360,23 372,22 366,35" fill="#FFC857" fillOpacity="0.7" />
                <path
                  d="M0,120 L0,104 C20,96 34,98 48,105 C62,92 84,92 98,104 C116,95 138,95 152,106 C172,94 196,94 214,104 C236,92 260,92 278,105 C298,94 324,94 342,104 C362,96 382,97 400,104 L400,120 Z"
                  fill="#101114"
                />
              </svg>

              {CONFETTI_PIECES.map((c, idx) => (
                <motion.span
                  key={idx}
                  aria-hidden="true"
                  animate={
                    prefersReduced
                      ? undefined
                      : {
                          x: [0, c.dx, 0],
                          y: [0, c.dy, 0],
                          rotate: [0, 140, 280],
                          opacity: [0.5, 0.95, 0.5],
                        }
                  }
                  transition={{
                    duration: 4.5 + idx * 0.4,
                    delay: c.delay,
                    repeat: Infinity,
                    ease: 'easeInOut',
                  }}
                  style={{
                    left: c.left,
                    top: c.top,
                    width: c.size,
                    height: c.size,
                    backgroundColor: c.color,
                  }}
                  className="pointer-events-none absolute rounded-sm"
                />
              ))}
            </>
          )}

          {/* Concert: Stage audio bars */}
          {theme.equalizer && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-3 right-5 flex items-end gap-1.5 opacity-45"
            >
              {[18, 32, 24, 38, 22, 30, 16].map((h, i) => (
                <motion.span
                  key={i}
                  animate={prefersReduced ? undefined : { scaleY: [0.45, 1.15, 0.55] }}
                  transition={{
                    duration: 1.4 + i * 0.15,
                    repeat: Infinity,
                    ease: 'easeInOut',
                  }}
                  style={{ height: h, originY: 1 }}
                  className="w-1.5 rounded-full bg-gradient-to-t from-[#FF7043] to-[#A855F7]"
                />
              ))}
            </div>
          )}

          {/* Workshop: Clean blueprint grid */}
          {theme.grid && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(66,189,176,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(66,189,176,0.35) 1px, transparent 1px)',
                backgroundSize: '28px 28px',
              }}
            />
          )}

          {/* Conference: Concentric architectural rings */}
          {theme.rings && (
            <motion.div
              aria-hidden="true"
              animate={prefersReduced ? undefined : { scale: [0.96, 1.06, 0.96] }}
              transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
              className="pointer-events-none absolute -right-10 -bottom-10 h-44 w-44 rounded-full border-2 border-[#60A5FA]/20"
            />
          )}

          {/* Sports: Dynamic diagonal speed lines */}
          {theme.stripes && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(-35deg, rgba(34,197,94,0.4) 0 2px, transparent 2px 18px)',
              }}
            />
          )}

          {/* Category icon centerpiece */}
          <div className="relative z-10 flex h-full w-full flex-col justify-between p-4">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full bg-[#101114]/80 border border-[#F4F0E9]/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${theme.accentText}`}
              >
                <CategoryIcon className="h-3.5 w-3.5" />
                {theme.label}
              </span>
            </div>

            <div className="flex items-end justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#101114]/65 border border-[#F4F0E9]/10 backdrop-blur-sm">
                <CategoryIcon className={`h-5 w-5 ${theme.accentText}`} />
              </div>
            </div>
          </div>
        </div>
      )}

      {statusBadge && (
        <span className="absolute right-3 top-3 z-20 rounded-full bg-[#101114]/90 px-3 py-1 text-[11px] font-bold uppercase text-[#22C55E]">
          {statusBadge}
        </span>
      )}
    </div>
  );
}
