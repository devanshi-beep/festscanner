import { motion } from 'framer-motion';
import { Navbar } from './Navbar';
import { MobileDock } from './MobileDock';

export function PageShell({ children }) {
  return (
    <div className="min-h-screen flex flex-col overflow-x-hidden bg-[#101114] text-[#F4F0E9]">
      <Navbar />

      <motion.main
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-14"
      >
        <div className="mx-auto max-w-7xl">{children}</div>
      </motion.main>

      <footer className="border-t border-[#F4F0E9]/10 bg-[#101114] px-4 py-5 pb-28 sm:px-6 lg:px-10 lg:pb-5">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 text-xs text-[#A7A9AE] sm:flex-row sm:items-center">
          <p className="font-semibold text-[#F4F0E9]">
            FEST CHECK-IN • Event Registration, Secure QR Ticketing &amp; Entry Verification
          </p>
          <p>Secure QR Tickets • Real-Time Gate Control</p>
        </div>
      </footer>

      <MobileDock />
    </div>
  );
}
