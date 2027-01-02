import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Plus, Printer, RefreshCw01, Trash01, X, XClose } from '@untitledui/icons';
import { Dialog, Modal, ModalOverlay } from '@/components/application/modals/modal';
import { Button } from '@/components/base/buttons/button';
import { ButtonUtility } from '@/components/base/buttons/button-utility';
import { Input } from '@/components/base/input/input';
import { NativeSelect } from '@/components/base/select/select-native';
import { cx } from '@/utils/cx';
import { supabase } from '../supabaseClient.js';
import { cancelBatch, createBatch, listBatches, listBatchPacks } from '../batches.js';
import { packSizeLabel } from '../packLabels.js';
import { useLanguage } from '../i18n.jsx';
import BatchLabels from './BatchLabels.jsx';

const th = 'border-b border-secondary bg-secondary px-4 py-3 text-left text-xs font-semibold whitespace-nowrap text-tertiary md:px-6';
const td = 'border-b border-secondary px-4 py-3 align-middle text-sm text-tertiary md:px-6';
const card = 'overflow-hidden rounded-xl bg-primary shadow-xs ring-1 ring-secondary ring-inset';

const PACK_GRAMS = [50, 100, 200, 250, 500, 1000];
const REFRESH_MS = 30000;
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local

const totals = (batches) =>
  batches.reduce((sum, b) => ({ made: sum.made + b.quantity, sold: sum.sold + b.sold_count }), { made: 0, sold: 0 });

function SoldBar({ sold, made }) {
  const { t } = useLanguage();
  return (
    <div className="flex min-w-36 flex-col gap-1.5">
      <span className="text-sm font-semibold whitespace-nowrap text-primary tabular-nums">
        {t('soldOfTotal').replace('{sold}', sold).replace('{total}', made)}
      </span>
      <div className="h-2 overflow-hidden rounded-full bg-tertiary">
        <div className="h-full rounded-full bg-brand-solid" style={{ width: `${made ? (sold / made) * 100 : 0}%` }} />
      </div>
    </div>
  );
}

function NewBatchForm({ products, locations, locationId, onCreated }) {
  const { t } = useLanguage();
  const [productId, setProductId] = useState('');
  const [shopId, setShopId] = useState(locationId || '');
  const [grams, setGrams] = useState('250');
  const [otherGrams, setOtherGrams] = useState('');
  const [count, setCount] = useState('');
  const [madeOn, setMadeOn] = useState(today);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const product = products.find((p) => p.id === productId);
  const byWeight = product && product.unit !== 'piece';
  const packGrams = Number(grams === 'other' ? otherGrams : grams);
  const packSize = !byWeight ? 1 : product.unit === 'kg' ? packGrams / 1000 : packGrams;
  const quantity = Number(count);
  const ready = product && shopId && madeOn && packSize > 0 && Number.isInteger(quantity) && quantity >= 1 && quantity <= 1000;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setFailed(false);
    const batch = await createBatch({ productId, locationId: shopId, packSize, quantity, madeOn });
    setSaving(false);
    if (batch) onCreated({ ...batch, pack_size: Number(batch.pack_size) });
    else setFailed(true);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 border-b border-secondary bg-secondary px-4 py-5 md:px-6">
      <div className="flex flex-wrap items-start gap-4">
        {!locationId && (
          <NativeSelect
            size="sm"
            label={t('shopNameLabel')}
            value={shopId}
            onChange={(e) => setShopId(e.target.value)}
            className="w-44"
            options={[{ value: '', label: t('chooseShop') }, ...locations.map((l) => ({ value: l.id, label: l.name }))]}
          />
        )}
        <NativeSelect
          size="sm"
          label={t('productLabel')}
          value={productId}
          onChange={(e) => setProductId(e.target.value)}
          className="w-72"
          options={[{ value: '', label: t('chooseProduct') }, ...products.map((p) => ({ value: p.id, label: p.name_en }))]}
        />
        {byWeight && (
          <NativeSelect
            size="sm"
            label={t('packSizeLabel')}
            value={grams}
            onChange={(e) => setGrams(e.target.value)}
            className="w-32"
            options={[
              ...PACK_GRAMS.map((g) => ({ value: String(g), label: packSizeLabel(g, 'g') })),
              { value: 'other', label: t('packSizeOther') },
            ]}
          />
        )}
        {byWeight && grams === 'other' && (
          <Input size="sm" type="number" label={t('packGramsLabel')} value={otherGrams} onChange={setOtherGrams} className="w-36" />
        )}
        <Input
          size="sm"
          type="number"
          label={t('packCountLabel')}
          hint={t('packCountHint')}
          value={count}
          onChange={setCount}
          isInvalid={count !== '' && !(Number.isInteger(quantity) && quantity >= 1 && quantity <= 1000)}
          className="w-36"
        />
        <Input size="sm" type="date" label={t('madeOnLabel')} value={madeOn} onChange={setMadeOn} className="w-44" />
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" size="md" iconLeading={Plus} isDisabled={!ready} isLoading={saving}>
          {t('createBatch')}
        </Button>
        {failed && <p className="text-sm text-error-primary">{t('createBatchFailed')}</p>}
      </div>
    </form>
  );
}

function BatchPacks({ batch, title, shopName, onClose }) {
  const { t, lang } = useLanguage();
  const [packs, setPacks] = useState(undefined);

  useEffect(() => {
    let cancelled = false;
    listBatchPacks(batch.id).then((rows) => !cancelled && setPacks(rows));
    return () => {
      cancelled = true;
    };
  }, [batch.id]);

  const when = new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN' : 'en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });

  return (
    <ModalOverlay isOpen isDismissable onOpenChange={(open) => !open && onClose()}>
      <Modal className="max-w-xl">
        <Dialog aria-label={t('viewPacks')}>
          <div className="flex items-start justify-between gap-4 border-b border-secondary px-6 py-5">
            <div>
              <h2 className="text-lg font-bold text-primary">{batch.batch_no}</h2>
              <p className="text-sm text-tertiary">{title}</p>
            </div>
            <ButtonUtility size="sm" color="tertiary" icon={XClose} tooltip={t('close')} onClick={onClose} />
          </div>
          {packs === undefined && <p className="px-6 py-6 text-sm text-tertiary">{t('loadingResults')}</p>}
          {packs === null && <p className="px-6 py-6 text-sm text-error-primary">{t('loadError')}</p>}
          {packs && (
            <ul className="px-6">
              {packs.map((p) => (
                <li key={p.code} className="flex items-center justify-between gap-4 border-b border-secondary py-2.5 text-sm last:border-b-0">
                  <span className="font-medium text-primary tabular-nums">{p.code}</span>
                  {p.sold ? (
                    <span className="text-right text-secondary">
                      {p.sold_location_id && p.sold_location_id !== batch.location_id
                        ? t('soldAtShop').replace('{shop}', shopName(p.sold_location_id))
                        : t('packsSold')}
                      {(p.order_no || p.bill_no) && ` · ${p.order_no || p.bill_no}`} · {when.format(new Date(p.sold_at))}
                    </span>
                  ) : (
                    <span className="text-quaternary">{t('packUnsold')}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

// Batches of labelled packs: make one, print its stickers, watch it sell.
// `locationId` scopes it to one shop (the shop's own menu, no extra password); without it the owner sees
// every shop, with a shop-by-shop comparison.
export default function Batches({ locationId }) {
  const { t, lang } = useLanguage();
  const [status, setStatus] = useState(supabase ? 'loading' : 'not_configured');
  const [batches, setBatches] = useState([]);
  const [products, setProducts] = useState([]);
  const [locations, setLocations] = useState([]);
  const [shopFilter, setShopFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [printing, setPrinting] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelFailed, setCancelFailed] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [result, p, l] = await Promise.all([
      listBatches(locationId),
      supabase.from('products').select('id, name_en, unit, is_active').order('name_en'),
      supabase.from('locations').select('id, name').order('created_at'),
    ]);
    if (result.error || p.error || l.error) {
      // A failed background refresh keeps showing the last good numbers.
      setStatus((prev) => (prev === 'ready' ? prev : result.error || 'failed'));
      return;
    }
    setBatches(result.batches);
    setProducts(p.data);
    setLocations(l.data);
    setStatus('ready');
  }, [locationId]);

  // Sales happen on other computers, so keep the numbers moving while open.
  useEffect(() => {
    load();
    const refresh = () => document.visibilityState === 'visible' && load();
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const shopName = (id) => locations.find((l) => l.id === id)?.name || t('unknownShopLabel');
  const batchTitle = (b) =>
    [productById.get(b.product_id)?.name_en, packSizeLabel(b.pack_size, b.unit)?.replace(' ', '\u00a0')].filter(Boolean).join(' · ');

  const live = batches.filter((b) => !b.cancelled_at);
  const shown = shopFilter ? batches.filter((b) => b.location_id === shopFilter) : batches;
  const sum = totals(shopFilter ? live.filter((b) => b.location_id === shopFilter) : live);
  const shopRows = locationId
    ? []
    : locations.map((l) => ({ ...l, ...totals(live.filter((b) => b.location_id === l.id)) })).filter((l) => l.made > 0);

  const dateFormatter = new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN' : 'en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  async function handleCancel(batch) {
    setCancelling(true);
    const ok = await cancelBatch(batch.id);
    setCancelling(false);
    setConfirmId(null);
    setCancelFailed(!ok);
    load();
  }

  if (status !== 'ready') {
    const message = {
      not_configured: t('notConfigured'),
      loading: t('loadingResults'),
      not_set_up: t('batchesNotSetUp'),
      failed: t('loadError'),
    }[status];
    return <p className={`${card} px-4 py-6 text-sm text-tertiary md:px-6`}>{message}</p>;
  }

  return (
    <div className="flex flex-col gap-6">
      <dl className={`${card} grid grid-cols-3 divide-x divide-secondary`}>
        {[
          ['packsMade', sum.made],
          ['packsSold', sum.sold],
          ['packsLeft', sum.made - sum.sold],
        ].map(([key, value]) => (
          <div key={key} className="flex flex-col gap-1 px-4 py-5 md:px-6">
            <dt className="text-sm font-medium text-tertiary">{t(key)}</dt>
            <dd className="text-display-xs font-bold text-primary tabular-nums md:text-display-sm">{value.toLocaleString('en-IN')}</dd>
          </div>
        ))}
      </dl>

      {shopRows.length > 0 && (
        <section className={`${card} overflow-x-auto`}>
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>{t('shopNameLabel')}</th>
                <th className={th}>{t('packsSold')}</th>
                <th className={th}>{t('packsLeft')}</th>
              </tr>
            </thead>
            <tbody>
              {shopRows.map((l) => (
                <tr key={l.id}>
                  <td className={cx(td, 'font-semibold text-primary')}>{l.name}</td>
                  <td className={td}>
                    <SoldBar sold={l.sold} made={l.made} />
                  </td>
                  <td className={cx(td, 'font-semibold text-primary tabular-nums')}>{l.made - l.sold}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-secondary px-4 py-5 md:px-6">
          <h2 className="text-lg font-semibold text-primary">{t('batchesTitle')}</h2>
          <div className="flex flex-wrap items-center gap-3">
            {!locationId && (
              <NativeSelect
                size="sm"
                aria-label={t('shopNameLabel')}
                value={shopFilter}
                onChange={(e) => setShopFilter(e.target.value)}
                className="w-40"
                options={[{ value: '', label: t('allShopsLabel') }, ...locations.map((l) => ({ value: l.id, label: l.name }))]}
              />
            )}
            <Button size="sm" color="secondary" iconLeading={RefreshCw01} onClick={load}>
              {t('refresh')}
            </Button>
            <Button size="sm" color={showForm ? 'secondary' : 'primary'} iconLeading={showForm ? X : Plus} onClick={() => setShowForm((v) => !v)}>
              {showForm ? t('cancel') : t('newBatch')}
            </Button>
          </div>
        </div>

        {showForm && (
          <NewBatchForm
            products={products.filter((p) => p.is_active)}
            locations={locations}
            locationId={locationId}
            onCreated={(batch) => {
              setShowForm(false);
              setPrinting(batch);
              load();
            }}
          />
        )}

        {cancelFailed && <p className="border-b border-secondary px-4 py-3 text-sm text-error-primary md:px-6">{t('cancelBatchFailed')}</p>}

        {shown.length === 0 ? (
          <p className="px-4 py-8 text-sm text-tertiary md:px-6">{t('noBatchesYet')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>{t('batchNoLabel')}</th>
                  <th className={th}>{t('productLabel')}</th>
                  {!locationId && <th className={th}>{t('shopNameLabel')}</th>}
                  <th className={th}>{t('madeOnLabel')}</th>
                  <th className={th}>{t('packsSold')}</th>
                  <th className={th}>{t('packsLeft')}</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody>
                {shown.map((b) => (
                  <tr key={b.id} className="hover:bg-secondary">
                    <td className={cx(td, 'font-semibold whitespace-nowrap text-primary')}>{b.batch_no}</td>
                    <td className={cx(td, 'min-w-44 font-medium text-primary')}>{batchTitle(b)}</td>
                    {!locationId && <td className={cx(td, 'whitespace-nowrap')}>{shopName(b.location_id)}</td>}
                    <td className={cx(td, 'whitespace-nowrap')}>{dateFormatter.format(new Date(b.made_on))}</td>
                    {b.cancelled_at ? (
                      <td className={td} colSpan={3}>
                        {t('batchCancelled')}
                      </td>
                    ) : (
                      <>
                        <td className={td}>
                          <SoldBar sold={b.sold_count} made={b.quantity} />
                        </td>
                        <td className={cx(td, 'font-semibold text-primary tabular-nums')}>{b.quantity - b.sold_count}</td>
                        <td className={td}>
                          <div className="flex justify-end gap-2">
                            {confirmId === b.id ? (
                              <>
                                <Button size="sm" color="primary-destructive" isLoading={cancelling} onClick={() => handleCancel(b)}>
                                  {t('confirmCancelBatch')}
                                </Button>
                                <Button size="sm" color="secondary" onClick={() => setConfirmId(null)}>
                                  {t('back')}
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button size="sm" color="secondary" iconLeading={Printer} aria-label={t('printLabels')} onClick={() => setPrinting(b)}>
                                  {t('printShort')}
                                </Button>
                                <ButtonUtility size="sm" color="tertiary" icon={Eye} tooltip={t('viewPacks')} onClick={() => setViewing(b)} />
                                {b.sold_count === 0 && (
                                  <ButtonUtility
                                    size="sm"
                                    color="tertiary"
                                    icon={Trash01}
                                    tooltip={t('cancelBatch')}
                                    onClick={() => {
                                      setCancelFailed(false);
                                      setConfirmId(b.id);
                                    }}
                                  />
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {printing && productById.get(printing.product_id) && (
        <BatchLabels batch={printing} product={productById.get(printing.product_id)} onClose={() => setPrinting(null)} />
      )}
      {viewing && <BatchPacks batch={viewing} title={batchTitle(viewing)} shopName={shopName} onClose={() => setViewing(null)} />}
    </div>
  );
}
