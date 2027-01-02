import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Plus, QrCode01, Scan, SearchLg, XClose } from '@untitledui/icons';
import { Badge } from '@/components/base/badges/badges';
import { Button } from '@/components/base/buttons/button';
import { ButtonUtility } from '@/components/base/buttons/button-utility';
import { Input } from '@/components/base/input/input';
import { cx } from '@/utils/cx';
import { listProducts } from '../productLookup.js';
import { resolveScan } from '../batches.js';
import { packSizeLabel, splitPackName } from '../packLabels.js';
import { hasPack } from '../orderItems.js';
import { supabase } from '../supabaseClient.js';
import { remoteScanChannelName, scanPageUrl } from '../remoteScan.js';
import { useLanguage } from '../i18n.jsx';
import { INVENTORY_ENABLED } from '../siteConfig.js';
import { ProductThumb } from './ProductThumb.jsx';

// Ready-made and loose products, picked by tap, hardware barcode scanner, or
// a phone scanning over the QR. A scan is either a product's own barcode or
// the label of one batch pack, which can only be sold once. Prices are deliberately left off the cards --
// the client only wants amounts shown once the final bill is on screen.
export default function ProductScanner({ orderItems, onAdd, onAddPack, locationId, title, hint }) {
  const { t } = useLanguage();
  const [barcode, setBarcode] = useState('');
  const [filter, setFilter] = useState('');
  const [scanMessage, setScanMessage] = useState(null); // { error, text }
  const [allProducts, setAllProducts] = useState(null);
  const [pendingScans, setPendingScans] = useState([]);
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const barcodeInputRef = useRef(null);
  // The bill as it is now, not as it was when a lookup started.
  const orderItemsRef = useRef(orderItems);
  orderItemsRef.current = orderItems;

  // A USB/Bluetooth scanner just "types" the code + Enter, so the scan field
  // starts focused and keeps focus between scans.
  useEffect(() => {
    barcodeInputRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    listProducts(locationId).then((rows) => {
      if (!cancelled) setAllProducts(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [locationId]);

  // Barcodes scanned on a phone (opened via the QR below) arrive here over a
  // Supabase Realtime broadcast channel scoped to this shop. Each one is
  // looked up and held as a card so the cashier confirms the Add -- unlike
  // the hardware scanner above, a phone scan isn't auto-added straight away.
  useEffect(() => {
    if (!supabase || !locationId) return;
    const channel = supabase.channel(remoteScanChannelName(locationId));
    channel.on('broadcast', { event: 'scan' }, async ({ payload }) => {
      const code = payload?.code;
      if (!code) return;
      const id = `${Date.now()}-${Math.random()}`;
      setPendingScans((prev) => [...prev, { id, code, result: null, loading: true }]);
      const result = await resolveScan(code, locationId);
      // A phone held on a label keeps sending it. A product's own barcode may
      // mean one more of it, but a pack is only ever one pack.
      const inBill = result.status === 'pack' && hasPack(orderItemsRef.current, result.pack.code);
      setPendingScans((prev) => {
        const repeat = result.status !== 'product' && prev.some((p) => p.id !== id && p.code === code);
        return inBill || repeat
          ? prev.filter((p) => p.id !== id)
          : prev.map((p) => (p.id === id ? { ...p, result, loading: false } : p));
      });
    });
    channel.subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [locationId]);

  useEffect(() => {
    if (!phoneModalOpen || !locationId) return;
    let cancelled = false;
    QRCode.toDataURL(scanPageUrl(locationId), { margin: 1, width: 240 }).then((url) => {
      if (!cancelled) setQrDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [phoneModalOpen, locationId]);

  function dismissPendingScan(id) {
    setPendingScans((prev) => prev.filter((p) => p.id !== id));
  }

  function problemText(result) {
    if (result.status === 'sold') {
      return result.billNo ? t('packSoldOnBill').replace('{billNo}', result.billNo) : t('packAlreadySold');
    }
    if (result.status === 'cancelled') return t('packCancelled');
    if (result.status === 'inactive') return t('packProductInactive');
    if (result.status === 'failed') return t('scanFailed');
    return t('unknownBarcode');
  }

  function addScanned(result) {
    if (result.status === 'product') {
      onAdd(result.product);
      setScanMessage(null);
    } else if (result.status !== 'pack') {
      setScanMessage({ error: true, text: problemText(result) });
    } else if (hasPack(orderItemsRef.current, result.pack.code)) {
      setScanMessage({ error: true, text: t('packAlreadyInBill').replace('{code}', result.pack.code) });
    } else {
      onAddPack(result.product, result.pack);
      const added = t('packAdded').replace('{code}', result.pack.code);
      setScanMessage({ error: false, text: result.otherShop ? `${added} ${t('packOtherShop')}` : added });
    }
  }

  function addPendingScan(scan) {
    addScanned(scan.result);
    dismissPendingScan(scan.id);
  }

  async function copyPhoneLink() {
    try {
      await navigator.clipboard.writeText(scanPageUrl(locationId));
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1500);
    } catch {
      // Clipboard unavailable -- the QR above still works.
    }
  }

  async function handleBarcodeKeyDown(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = barcode.trim();
    if (!code) return;
    // Cleared before the lookup, so the next scan can already be coming in.
    setBarcode('');
    setScanMessage(null);
    addScanned(await resolveScan(code, locationId));
  }

  const visible = useMemo(() => {
    if (!allProducts) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return allProducts;
    return allProducts.filter(
      (p) => p.name_en.toLowerCase().includes(q) || (p.name_mr || '').toLowerCase().includes(q)
    );
  }, [allProducts, filter]);

  const inBill = useMemo(() => {
    const m = new Map();
    for (const item of orderItems) if (item.kind === 'product') m.set(item.productId, (m.get(item.productId) || 0) + item.qty);
    return m;
  }, [orderItems]);

  return (
    <>
      <section className="rounded-2xl bg-primary shadow-xs ring-1 ring-secondary ring-inset">
        <div className="flex flex-col gap-1 border-b border-secondary px-5 py-5 lg:px-6">
          <h2 className="text-xl font-bold text-primary">{title}</h2>
          <p className="text-sm text-tertiary">{hint}</p>
        </div>

        <div className="flex flex-col gap-4 p-5 lg:p-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Input
                  ref={barcodeInputRef}
                  label={t('scanBarcodeLabel')}
                  icon={Scan}
                  value={barcode}
                  onChange={(v) => {
                    setBarcode(v);
                    setScanMessage(null);
                  }}
                  onKeyDown={handleBarcodeKeyDown}
                  placeholder={t('scanBarcodePlaceholder')}
                  isInvalid={scanMessage?.error}
                />
              </div>
              {locationId && (
                <Button color="secondary" size="md" iconLeading={QrCode01} onClick={() => setPhoneModalOpen(true)}>
                  {t('scanWithPhoneButton')}
                </Button>
              )}
            </div>
            <Input
              label={t('searchProductLabel')}
              icon={SearchLg}
              value={filter}
              onChange={setFilter}
              placeholder={t('searchProductPlaceholder')}
            />
          </div>

          {scanMessage && (
            <p role="status" className={cx('text-md font-semibold', scanMessage.error ? 'text-error-primary' : 'text-success-primary')}>
              {scanMessage.text}
            </p>
          )}

          {pendingScans.length > 0 && (
            <div className="flex flex-col gap-2">
              {pendingScans.map((scan) => (
                <div
                  key={scan.id}
                  className="flex items-center gap-3 rounded-lg bg-secondary px-4 py-3 ring-1 ring-secondary ring-inset"
                >
                  <Scan className="size-4 shrink-0 text-tertiary" />
                  <div className="min-w-0 flex-1">
                    {scan.loading ? (
                      <p className="text-sm text-tertiary">{t('loadingResults')}</p>
                    ) : scan.result.product ? (
                      <>
                        <p className="truncate text-sm font-medium text-primary">
                          {scan.result.product.name_en}
                          {scan.result.pack &&
                            ` · ${[packSizeLabel(scan.result.pack.size, scan.result.product.unit), scan.result.pack.code].filter(Boolean).join(' · ')}`}
                        </p>
                        <p className="text-xs text-tertiary">{t('remoteScanFoundHint')}</p>
                      </>
                    ) : (
                      <p className="text-sm text-tertiary">
                        {scan.result.status === 'unknown' ? t('remoteScanNotFoundHint') : problemText(scan.result)} ({scan.code})
                      </p>
                    )}
                  </div>
                  {!scan.loading && scan.result.product && (
                    <Button size="sm" color="primary" onClick={() => addPendingScan(scan)}>
                      {t('addItem')}
                    </Button>
                  )}
                  <ButtonUtility size="sm" color="tertiary" icon={XClose} onClick={() => dismissPendingScan(scan.id)} />
                </div>
              ))}
            </div>
          )}

          {allProducts === null && <p className="py-6 text-center text-sm text-tertiary">{t('loadingResults')}</p>}

          {allProducts !== null && visible.length === 0 && (
            <p className="py-6 text-center text-sm text-tertiary">{filter ? t('noProductMatch') : t('noProductsYetHint')}</p>
          )}

          {visible.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-4">
              {visible.map((p) => {
                const count = inBill.get(p.id) || 0;
                // Ready-made packets are always sellable at the counter; only a
                // loose item whose count has actually been entered and hit zero
                // is flagged.
                const out =
                  INVENTORY_ENABLED && p.category !== 'ready_made' && p.qtyOnHand != null && p.qtyOnHand <= 0;
                const { base, pack } = splitPackName(p.name_en);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onAdd(p)}
                    className={cx(
                      'group flex flex-col overflow-hidden rounded-xl bg-primary text-left shadow-xs ring-1 ring-inset transition duration-100 ease-out active:scale-[0.98]',
                      count > 0 ? 'ring-2 ring-brand' : 'ring-secondary hover:ring-primary'
                    )}
                  >
                    <span className="relative block aspect-[4/3] bg-secondary">
                      <ProductThumb name={p.name_en} className="size-full ring-0" />
                      <span className="absolute top-2 left-2 flex gap-1">
                        {count > 0 && (
                          <Badge size="sm" type="color" color="brand">
                            {count} {t('inBillShort')}
                          </Badge>
                        )}
                        {out && (
                          <Badge size="sm" type="color" color="error">
                            {t('outOfStockShort')}
                          </Badge>
                        )}
                      </span>
                      <span className="absolute right-2 bottom-2 flex size-8 items-center justify-center rounded-full bg-brand-solid text-white shadow-md transition duration-100 ease-out group-hover:scale-110">
                        <Plus className="size-4" />
                      </span>
                    </span>
                    <span className="flex flex-col gap-0.5 p-3">
                      <span className="line-clamp-2 text-sm font-semibold text-primary">{base}</span>
                      {pack && <span className="truncate text-xs text-tertiary">{pack}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {phoneModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/70 px-4 backdrop-blur-[6px]"
          onClick={() => setPhoneModalOpen(false)}
        >
          <div
            className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl bg-primary p-6 text-center shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex w-full items-center justify-between">
              <h3 className="text-md font-semibold text-primary">{t('scanWithPhoneModalTitle')}</h3>
              <ButtonUtility size="sm" color="tertiary" icon={XClose} onClick={() => setPhoneModalOpen(false)} />
            </div>
            <p className="text-sm text-tertiary">{t('scanWithPhoneModalHint')}</p>
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="" className="size-60 rounded-lg ring-1 ring-secondary" />
            ) : (
              <div className="flex size-60 items-center justify-center text-sm text-tertiary">{t('loadingResults')}</div>
            )}
            <Button color="secondary" size="md" className="w-full" onClick={copyPhoneLink}>
              {linkCopied ? t('linkCopied') : t('copyLink')}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
