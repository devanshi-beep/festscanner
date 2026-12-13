import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export function FadeUp({ children, delay = 0, className = '' }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function BentoCard({ children, className = '', hoverLift = false, onClick }) {
  return (
    <motion.div
      whileHover={hoverLift ? { y: -3, transition: { duration: 0.18 } } : undefined}
      onClick={onClick}
      className={`rounded-3xl dark-card ${className}`}
    >
      {children}
    </motion.div>
  );
}

export function PillButton({
  children,
  variant = 'primary',
  className = '',
  type = 'button',
  disabled = false,
  onClick,
}) {
  const styles = {
    primary: 'bg-[#FF7043] text-[#101114] hover:bg-[#FF835B] shadow-card',
    dark: 'bg-[#FF7043] text-[#101114] hover:bg-[#FF835B] shadow-card',
    secondary: 'bg-[#202328] text-[#F4F0E9] border border-[#F4F0E9]/10 hover:bg-[#2C3038]',
    ivory: 'bg-[#202328] text-[#F4F0E9] border border-[#F4F0E9]/10 hover:bg-[#2C3038]',
    turquoise: 'bg-[#42BDB0] text-[#101114] hover:bg-[#54CBBF]',
    success: 'bg-[#22C55E] text-[#101114] hover:bg-[#34D36E]',
    danger: 'bg-[#EF4444] text-white hover:bg-[#F25C5C]',
  };

  return (
    <motion.button
      whileHover={disabled ? undefined : { scale: 1.015 }}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      transition={{ duration: 0.14 }}
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${styles[variant] || styles.primary} ${className}`}
    >
      {children}
    </motion.button>
  );
}

export function AnimatedCounter({ value, suffix = '' }) {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(0);

  useEffect(() => {
    if (prefersReduced) {
      setDisplay(value);
      prevRef.current = value;
      return undefined;
    }

    const startVal = prevRef.current;
    const endVal = Number(value) || 0;
    if (startVal === endVal) {
      setDisplay(endVal);
      return undefined;
    }

    const duration = 520;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(startVal + (endVal - startVal) * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = endVal;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, prefersReduced]);

  return (
    <span>
      {Number(display || 0).toLocaleString()}
      {suffix}
    </span>
  );
}

export function SkeletonBlock({ className = 'h-4 w-full' }) {
  return (
    <div
      className={`rounded-2xl bg-[#202328] border border-[#F4F0E9]/5 skeleton-shimmer ${className}`}
      aria-hidden="true"
    />
  );
}

/**
 * Illustrated Empty State inspired selectively by Reference Image 1 (turquoise radial burst + cutout silhouette).
 */
export function EmptyState({ title, description, action = null }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-4xl dark-card px-6 py-12 text-center">
      <div className="relative mb-5 flex h-24 w-24 items-center justify-center">
        <svg viewBox="0 0 120 120" className="h-full w-full" aria-hidden="true">
          <circle cx="60" cy="60" r="52" fill="#42BDB0" fillOpacity="0.16" />
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
            <line
              key={deg}
              x1="60"
              y1="60"
              x2={60 + 48 * Math.cos((deg * Math.PI) / 180)}
              y2={60 + 48 * Math.sin((deg * Math.PI) / 180)}
              stroke="#42BDB0"
              strokeOpacity="0.35"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ))}
          <circle cx="60" cy="60" r="24" fill="#202328" stroke="#42BDB0" strokeWidth="2.5" />
          <rect x="49" y="50" width="22" height="20" rx="4" fill="#FF7043" />
          <circle cx="60" cy="60" r="4" fill="#101114" />
        </svg>
      </div>
      <h3 className="font-heading text-lg font-extrabold text-[#F4F0E9]">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-md text-sm text-[#A7A9AE]">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
