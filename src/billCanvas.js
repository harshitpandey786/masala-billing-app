import html2canvas from 'html2canvas';

// Wide enough for the two-column ingredient list in bill-print.css.
const BILL_WIDTH_PX = 760;

/**
 * Draws the whole bill at one fixed width, whatever the screen: otherwise a
 * phone would produce a long, narrow picture that WhatsApp crops and shrinks.
 */
export function drawBill(node, backgroundColor = '#f0e4c8') {
  return html2canvas(node, {
    backgroundColor,
    scale: 2,
    windowWidth: 1280,
    onclone: (_doc, clone) => {
      clone.style.width = `${BILL_WIDTH_PX}px`;
      // The clipping frames around the preview must not cut the wider copy.
      for (let el = clone.parentElement; el; el = el.parentElement) el.style.overflow = 'visible';
    },
  });
}
