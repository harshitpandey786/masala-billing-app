import { XClose } from '@untitledui/icons';
import { cx } from '@/utils/cx';
import { useLanguage } from '../i18n.jsx';

// The labelled packs scanned into an order line, each removable on its own --
// for when the customer hands one back.
export default function ScannedPacks({ item, onRemove, className }) {
  const { t } = useLanguage();
  if (!item.packs?.length) return null;
  return (
    <ul className={cx('mt-1.5 flex flex-wrap gap-x-3 gap-y-1', className)}>
      {item.packs.map(({ code }) => (
        <li key={code} className="flex items-center gap-0.5 text-sm text-tertiary tabular-nums">
          {code}
          <button
            type="button"
            aria-label={t('removePack').replace('{code}', code)}
            onClick={() => onRemove(code)}
            className="rounded p-1 text-fg-quaternary hover:bg-secondary hover:text-fg-error-primary"
          >
            <XClose className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}
