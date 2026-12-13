import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import QRCode from 'qrcode';
import { ShieldCheck } from 'lucide-react';

/**
 * Renders a sharp, scannable QR code on a high-contrast #FFFFFF card.
 * Never blurs or distorts QR modules.
 */
export function QRPlaceholder({ code = '', qrToken = '', size = 'md' }) {
  const [dataUrl, setDataUrl] = useState('');
  const dims = size === 'lg' ? 'h-52 w-52 sm:h-56 sm:w-56' : 'h-36 w-36';

  useEffect(() => {
    let mounted = true;
    if (!qrToken) {
      setDataUrl('');
      return undefined;
    }

    QRCode.toDataURL(qrToken, {
      errorCorrectionLevel: 'M',
      margin: 4,
      width: 320,
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then((url) => {
        if (mounted) setDataUrl(url);
      })
      .catch(() => {
        if (mounted) setDataUrl('');
      });

    return () => {
      mounted = false;
    };
  }, [qrToken]);

  return (
    <div className="inline-flex flex-col items-center gap-2.5">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.25 }}
        className={`relative flex items-center justify-center rounded-3xl bg-white p-3.5 shadow-card ${dims}`}
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={`QR Ticket ${code}`}
            className="h-full w-full object-contain"
            style={{ imageRendering: 'pixelated' }}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center rounded-2xl border border-dashed border-[#101114]/25 text-xs font-bold text-[#101114]/60">
            QR Unavailable
          </div>
        )}
      </motion.div>

      {code && (
        <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#A7A9AE]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#42BDB0]" />
          <span className="font-mono text-[#F4F0E9]">{code}</span>
        </div>
      )}
    </div>
  );
}
