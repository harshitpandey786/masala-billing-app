// Long links fail in some browsers and on WhatsApp's side, and each Marathi
// letter takes 9 characters once encoded.
const MAX_ENCODED_LENGTH = 6000;

// wa.me needs a full international number with no symbols. Indian mobile numbers
// are usually entered as 10 digits (sometimes with a leading 0), so assume +91.
// Returns '' when there aren't enough digits to be a real number.
export function formatPhoneForWhatsApp(phone) {
  const digits = (phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length < 10) return '';
  return digits.length === 10 ? `91${digits}` : digits;
}

/**
 * The bill as a WhatsApp message. A chat link can't carry an image, so the
 * message has to work as the bill on its own. `rows` and `totals` are
 * { label, amount }; `imageLink` is { label, url }, when the image is online.
 */
export function buildBillMessage({ heading, customerLine, rows, totals, notes, imageLink }) {
  const line = ({ label, amount }) => `${label}: ₹${amount}`;
  const build = (withRows) =>
    [
      [`*${heading}*`, customerLine],
      withRows ? rows.map(line) : [],
      totals.map((row) => `*${line(row)}*`),
      notes ? [notes] : [],
      imageLink ? [`${imageLink.label}:`, imageLink.url] : [],
    ]
      .filter((block) => block.length > 0)
      .map((block) => block.join('\n'))
      .join('\n\n');

  const full = build(true);
  return encodeURIComponent(full).length <= MAX_ENCODED_LENGTH ? full : build(false);
}

/** With no usable number, WhatsApp asks which contact to send to. */
export function whatsAppChatUrl(phone, message) {
  return `https://wa.me/${formatPhoneForWhatsApp(phone)}?text=${encodeURIComponent(message)}`;
}
