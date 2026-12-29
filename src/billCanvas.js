import html2canvas from 'html2canvas';

export const BILL_LOGO = '/logo-mark.png';

// Wide enough for the two-column ingredient list in bill-print.css.
const BILL_WIDTH_PX = 760;

const BILL_FONTS = [
  ["400 16px 'Inter Variable'", 'A₹'],
  ["700 16px 'Inter Variable'", 'A₹'],
  ["16px 'Noto Sans Devanagari Variable'", 'म'],
];
const BILL_FONT_FILES = /\/(inter-latin(-ext)?-wght|noto-sans-devanagari-devanagari-wght)/;

const loadFonts = (doc) => Promise.allSettled(BILL_FONTS.map(([font, sample]) => doc.fonts.load(font, sample)));

async function fetchOk(url, type) {
  const response = await fetch(url);
  // A file from a replaced version can come back as the app's own page.
  if (!response.ok || !response.headers.get('content-type')?.includes(type)) throw new Error(`Could not load ${url}`);
  return response;
}

// The stylesheets as text, with the bill's font files held in memory.
async function readStyles() {
  const links = [...document.querySelectorAll('link[rel="stylesheet"]')];
  const sheets = await Promise.all(
    links.map(async (link) => {
      let css = await (await fetchOk(link.href, 'css')).text();
      const urls = new Set([...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((match) => match[1]));
      await Promise.all(
        [...urls].filter((url) => !url.startsWith('data:')).map(async (url) => {
          const full = new URL(url, link.href).href;
          const local = BILL_FONT_FILES.test(full)
            ? URL.createObjectURL(await (await fetchOk(full, 'font')).blob())
            : full;
          css = css.replaceAll(url, local);
        })
      );
      return css;
    })
  );
  return sheets.join('\n');
}

let billStyles = null; // null until loaded; drawing then falls back to the page's own links
let loading = null;

/**
 * Loads everything the bill needs ahead of time and keeps it, so drawing it
 * doesn't wait on the shop's connection, or lose its styles when a new version
 * has replaced the files this page came with. Never fails.
 */
export function preloadBill() {
  loading ??= (async () => {
    new Image().src = BILL_LOGO;
    const [styles] = await Promise.allSettled([readStyles(), loadFonts(document)]);
    if (styles.status === 'fulfilled') billStyles = styles.value;
    else {
      console.warn('Bill styles not preloaded', styles.reason);
      loading = null; // try again next time
    }
  })();
  return loading;
}

/**
 * Draws the whole bill at one fixed width, whatever the screen: otherwise a
 * phone would produce a long, narrow picture that WhatsApp crops and shrinks.
 */
export function drawBill(node, backgroundColor = '#f0e4c8') {
  const styles = billStyles;
  return html2canvas(node, {
    backgroundColor,
    scale: 2,
    windowWidth: 1280,
    // The page is copied before drawing: leave out everything but the bill and
    // its styles, so the copy doesn't load the rest of the screen again.
    ignoreElements: (el) =>
      !el.contains(node) &&
      !node.contains(el) &&
      !el.matches(styles === null ? 'head, style, link[rel="stylesheet"]' : 'head, style'),
    onclone: async (doc, clone) => {
      if (styles) {
        const style = doc.createElement('style');
        style.textContent = styles;
        doc.head.append(style);
        await loadFonts(doc);
      }
      clone.style.width = `${BILL_WIDTH_PX}px`;
      // The clipping frames around the preview must not cut the wider copy.
      for (let el = clone.parentElement; el; el = el.parentElement) el.style.overflow = 'visible';
    },
  });
}
