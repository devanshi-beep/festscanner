import { motion, useReducedMotion } from 'framer-motion';

const PIECES = [
  { x: -120, y: -85, r: -45, color: '#FF7043', delay: 0 },
  { x: -78, y: -115, r: 30, color: '#42BDB0', delay: 0.04 },
  { x: -32, y: -102, r: -25, color: '#22C55E', delay: 0.02 },
  { x: 18, y: -118, r: 50, color: '#F4F0E9', delay: 0.06 },
  { x: 64, y: -104, r: -35, color: '#FF7043', delay: 0.03 },
  { x: 112, y: -82, r: 40, color: '#42BDB0', delay: 0.05 },
  { x: -96, y: -40, r: 65, color: '#F4F0E9', delay: 0.07 },
  { x: 96, y: -44, r: -55, color: '#22C55E', delay: 0.04 },
];

export function CelebrationConfetti({ active }) {
  const prefersReduced = useReducedMotion();
  if (!active || prefersReduced) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2 top-10 z-20 -translate-x-1/2"
    >
      {PIECES.map((piece, idx) => (
        <motion.span
          key={idx}
          initial={{ opacity: 0, x: 0, y: 0, scale: 0.4, rotate: 0 }}
          animate={{
            opacity: [0, 1, 1, 0],
            x: piece.x,
            y: [0, piece.y, piece.y + 40],
            scale: [0.5, 1, 0.8],
            rotate: piece.r * 3,
          }}
          transition={{ duration: 1.15, delay: piece.delay, ease: 'easeOut' }}
          style={{ backgroundColor: piece.color }}
          className="absolute h-2.5 w-2.5 rounded-sm"
        />
      ))}
    </div>
  );
}
