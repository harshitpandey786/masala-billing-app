// Pack codes (B0012-007 = batch B0012, pack 7) and the sticker measurements.
// No imports from the app, so it can be tested on its own.

const PACK_CODE = /^B\d{4,}-\d{3,}$/i;

export const isPackCode = (code) => PACK_CODE.test(String(code).trim());
export const normalizePackCode = (code) => String(code).trim().toUpperCase();

// Same numbering as create_product_batch in docs/supabase-setup.md §19.
export const packCode = (batchNo, serial) => `${batchNo}-${String(serial).padStart(3, '0')}`;

export function packCodes(batchNo, from, to) {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => packCode(batchNo, from + i));
}

export function chunk(list, size) {
  const rows = [];
  for (let i = 0; i < list.length; i += size) rows.push(list.slice(i, i + size));
  return rows;
}

// "Tea Masala - 100 gm" -> name and pack size on separate lines.
export function splitPackName(name) {
  const i = name.lastIndexOf(' - ');
  if (i === -1) return { base: name, pack: null };
  return { base: name.slice(0, i), pack: name.slice(i + 3) };
}

// A pack of a product sold by weight; per-piece packs have no size of their own.
export function packSizeLabel(size, unit) {
  if (unit === 'piece') return null;
  const grams = unit === 'kg' ? size * 1000 : size;
  return grams >= 1000 ? `${Math.round(grams) / 1000} kg` : `${Math.round(grams * 10) / 10} g`;
}

export const LABEL_SIZES = [
  { id: '50x25', width: 50, height: 25 },
  { id: '38x25', width: 38, height: 25 },
  { id: '50x38', width: 50, height: 38 },
  { id: '75x50', width: 75, height: 50 },
  { id: '100x50', width: 100, height: 50 },
];

export const LABEL_PADDING = 1.5; // mm

// Sticker printers have 8 dots to a millimetre. Each square of the code must
// be a whole number of dots, or edges blur and scanners struggle.
const DOT = 0.125;
const MIN_MODULE = 2 * DOT;
const QR_MODULES = 21; // every pack code fits the smallest QR

/** Size in mm of one square of the QR (or bar of the barcode); null if the
    code would be too small to scan on this label. */
export function moduleSize({ width, height }, codeType, barcodeModules) {
  const fit =
    codeType === 'qr'
      ? Math.min((height - 2 * LABEL_PADDING) / QR_MODULES, (width * 0.45) / QR_MODULES)
      : (width - 2 * LABEL_PADDING) / (barcodeModules + 14); // blank margin scanners need
  const size = Math.floor(fit / DOT + 1e-6) * DOT;
  return size >= MIN_MODULE ? size : null;
}
