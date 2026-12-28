import { useEffect } from 'react';

// Shops leave this app open for days, and an open page keeps running the code
// it was loaded with. This moves it to a newly deployed version by itself.

const CHECK_EVERY_MS = 10 * 60 * 1000;
const RELOADED_FOR_KEY = 'shindraj_reloaded_for';

/** The main script's path in a built index.html -- its name changes with every version. */
export function findBundle(html) {
  return html.match(/\/assets\/index-[\w-]+\.js/)?.[0] ?? null;
}

// null in local development, where there is no built script to compare.
function runningBundle() {
  const script = document.querySelector('script[type="module"][src*="/assets/index-"]');
  return script ? findBundle(script.src) : null;
}

async function reloadIfOutdated(isCancelled) {
  const running = runningBundle();
  if (!running) return;
  try {
    const response = await fetch('/', { cache: 'no-store' });
    if (!response.ok) return;
    const latest = findBundle(await response.text());
    if (!latest || latest === running || isCancelled()) return;
    // Someone is typing (e.g. the shop login): leave it for the next check.
    if (document.activeElement?.matches('input, textarea')) return;
    // Once per version, so a stale cache can't cause endless reloading.
    if (sessionStorage.getItem(RELOADED_FOR_KEY) === latest) return;
    sessionStorage.setItem(RELOADED_FOR_KEY, latest);
    window.location.reload();
  } catch {
    // Offline, or storage unavailable: carry on with the current version.
  }
}

/** Reloads into a new version, but only while `idle` -- reloading drops any bill in progress. */
export function useAutoUpdate(idle) {
  useEffect(() => {
    if (!idle) return;
    let cancelled = false;
    const check = () => {
      if (document.visibilityState === 'visible') reloadIfOutdated(() => cancelled);
    };
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [idle]);
}
