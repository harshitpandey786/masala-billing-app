import { useEffect, useState } from 'react';
import { roundQty, unitAbbrev } from '../orderItems.js';

// A small box the counter staff can type a quantity into, next to the -/+
// buttons. Pieces take whole numbers only; kg/g take decimals (2.5 kg).
// Every valid keystroke updates the item straight away, so the line price
// follows as you type. Clearing the box or typing 0 snaps back to the last
// good value on blur instead of removing the item -- removing stays on the
// bin button, so a slip of the finger never drops a line.
export function QtyInput({ item, onCommit, label }) {
  const [draft, setDraft] = useState(String(item.qty));
  const [focused, setFocused] = useState(false);
  const wholeOnly = item.unit === 'piece';

  useEffect(() => {
    if (!focused) setDraft(String(item.qty));
  }, [item.qty, focused]);

  function handleChange(e) {
    const value = e.target.value.replace(',', '.').trim();
    // A keystroke that doesn't fit (a dot for pieces, a letter, a second
    // dot) is just ignored, rather than stripped -- "2.5" pcs must not
    // quietly become 25.
    if (!(wholeOnly ? /^\d*$/ : /^\d*\.?\d{0,3}$/).test(value)) return;
    setDraft(value);
    const n = Number(value);
    if (value !== '' && value !== '.' && Number.isFinite(n) && n > 0) onCommit(roundQty(n));
  }

  return (
    <label className="flex items-center gap-1">
      <input
        type="text"
        inputMode={wholeOnly ? 'numeric' : 'decimal'}
        aria-label={label}
        value={draft}
        onChange={handleChange}
        onFocus={(e) => {
          setFocused(true);
          e.target.select();
        }}
        onBlur={() => {
          setFocused(false);
          setDraft(String(item.qty));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className="h-8 w-16 rounded-lg bg-primary px-2 text-center text-sm font-semibold text-primary tabular-nums shadow-xs ring-1 ring-primary outline-hidden ring-inset focus:ring-2 focus:ring-brand"
      />
      <span className="text-sm text-tertiary">{unitAbbrev(item.unit)}</span>
    </label>
  );
}
