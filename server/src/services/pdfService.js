import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { formatQrToken } from './qrService.js';

function normalizeHexColor(input) {
  if (typeof input === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.trim())) {
    return input.trim();
  }
  return '#FFC857';
}

/**
 * Generates a branded, mobile-friendly and printable PDF ticket buffer with embedded QR PNG.
 */
export async function generateTicketPdfBuffer({ ticket, registration, event }) {
  const qrToken = formatQrToken(ticket.crypto);
  const qrPngBuffer = await QRCode.toBuffer(qrToken, {
    type: 'png',
    errorCorrectionLevel: 'M',
    margin: 4,
    width: 260,
    color: { dark: '#000000', light: '#FFFFFF' },
  });

  const accentColor = normalizeHexColor(event.ticketBranding?.accentColor);
  const statusLabel = String(ticket.status || 'valid').toUpperCase().replace('_', ' ');
  const instructions =
    event.ticketConfig?.entryInstructions ||
    'Present this QR ticket at your assigned entry gate along with valid ID.';

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', layout: 'landscape', margin: 28 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const pageH = doc.page.height;

    // Warm ivory card background
    doc.rect(0, 0, pageW, pageH).fill('#FFFDF7');

    // Branded top header bar
    doc.rect(0, 0, pageW, 96).fill(accentColor);

    doc
      .fillColor('#14151A')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(
        event.category
          ? `${String(event.category).toUpperCase().replace(/_/g, ' ')} • OFFICIAL ENTRY TICKET`
          : 'OFFICIAL ENTRY TICKET',
        28,
        22
      );

    doc
      .font('Helvetica-Bold')
      .fontSize(20)
      .text(event.name, 28, 42, { width: pageW - 180, ellipsis: true });

    // Status pill top-right
    doc.roundedRect(pageW - 140, 24, 112, 26, 13).fill('#14151A');
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(statusLabel, pageW - 140, 32, { width: 112, align: 'center' });

    // Left column: Attendee & Event Details
    doc.fillColor('#6A6B75').font('Helvetica-Bold').fontSize(8).text('ATTENDEE NAME', 28, 120);
    doc
      .fillColor('#14151A')
      .font('Helvetica-Bold')
      .fontSize(15)
      .text(registration.attendee.name, 28, 133, { width: 310 });

    if (registration.attendee.externalId) {
      doc
        .fillColor('#6A6B75')
        .font('Helvetica')
        .fontSize(10)
        .text(`ID: ${registration.attendee.externalId}`, 28, 154);
    }

    doc.fillColor('#6A6B75').font('Helvetica-Bold').fontSize(8).text('REGISTRATION ID', 28, 180);
    doc
      .fillColor('#14151A')
      .font('Courier-Bold')
      .fontSize(12)
      .text(registration.registrationId, 28, 193);

    doc.fillColor('#6A6B75').font('Helvetica-Bold').fontSize(8).text('TICKET CODE', 190, 180);
    doc.fillColor('#14151A').font('Courier-Bold').fontSize(12).text(ticket.ticketId, 190, 193);

    doc.fillColor('#6A6B75').font('Helvetica-Bold').fontSize(8).text('DATE & TIME', 28, 226);
    doc
      .fillColor('#14151A')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(new Date(event.startTime).toLocaleString(), 28, 239, { width: 310 });

    doc.fillColor('#6A6B75').font('Helvetica-Bold').fontSize(8).text('VENUE', 28, 266);
    doc
      .fillColor('#14151A')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(event.venue, 28, 279, { width: 310 });

    // Entry instructions footer
    doc.fillColor('#6A6B75').font('Helvetica-Bold').fontSize(8).text('ENTRY INSTRUCTIONS', 28, 316);
    doc
      .fillColor('#14151A')
      .font('Helvetica')
      .fontSize(9)
      .text(instructions, 28, 329, { width: 320 });

    // Right column: Sharp QR Code card
    const qrBoxX = pageW - 216;
    const qrBoxY = 122;
    doc.roundedRect(qrBoxX, qrBoxY, 188, 214, 16).fill('#F6F5F0');
    doc.image(qrPngBuffer, qrBoxX + 19, qrBoxY + 14, { width: 150, height: 150 });
    doc
      .fillColor('#14151A')
      .font('Courier-Bold')
      .fontSize(10)
      .text(ticket.ticketId, qrBoxX, qrBoxY + 174, { width: 188, align: 'center' });
    doc
      .fillColor('#6A6B75')
      .font('Helvetica')
      .fontSize(8)
      .text('Verified Digital Ticket', qrBoxX, qrBoxY + 190, { width: 188, align: 'center' });

    doc.end();
  });
}
