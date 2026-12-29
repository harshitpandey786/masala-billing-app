import { Fragment, useEffect, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { AlertCircle, CheckCircle, DownloadCloud01, Plus, Printer, X } from '@untitledui/icons';
import { BadgeWithIcon } from '@/components/base/badges/badges';
import { Button } from '@/components/base/buttons/button';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Input } from '@/components/base/input/input';
import { NativeSelect } from '@/components/base/select/select-native';
import { supabase } from '../supabaseClient.js';
import { useLanguage } from '../i18n.jsx';
import { INVENTORY_ENABLED } from '../siteConfig.js';
import { ProductThumb } from '../components/ProductThumb.jsx';
import shindrajCatalog from '../../data/shindraj-catalog.json' with { type: 'json' };

const th = 'border-b border-secondary bg-secondary px-4 py-3 text-left text-xs font-semibold whitespace-nowrap text-tertiary';
const td = 'border-b border-secondary px-4 py-3 align-middle text-sm text-tertiary';

function generateBarcode() {
  return `MB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

// Ready-made packaged goods (vs. loose items sold by weight) are treated as
// always available rather than something the shop tracks down to the unit --
// new ones start at this "effectively unlimited" stock per shop instead of
// the usual 0, so they don't show as out of stock before anyone has touched
// the Stock by Shop grid.
const READY_MADE_IN_STOCK_QTY = 999;

async function seedReadyMadeStock(productIds, locations) {
  if (productIds.length === 0 || locations.length === 0) return;
  const rows = [];
  for (const productId of productIds) {
    for (const loc of locations) {
      rows.push({ product_id: productId, location_id: loc.id, qty_on_hand: READY_MADE_IN_STOCK_QTY });
    }
  }
  for (let i = 0; i < rows.length; i += 200) {
    await supabase.from('stock_levels').upsert(rows.slice(i, i + 200), { onConflict: 'product_id,location_id' });
  }
}

// Prints `count` copies of the same product's barcode label on one page, laid
// out in a grid so they can be cut apart and stuck on each unit of a batch --
// e.g. "making 40 packets of Malvani ready-made today" prints 40 labels in
// one go instead of one at a time.
function printBarcodeLabels(product, count) {
  const canvas = document.createElement('canvas');
  JsBarcode(canvas, product.barcode, { format: 'CODE128', displayValue: true, fontSize: 14, height: 50 });
  const dataUrl = canvas.toDataURL('image/png');
  const win = window.open('', '_blank', 'width=640,height=480');
  if (!win) return;
  const label = `
    <div class="label">
      <div class="name">${product.name_en}</div>
      <div class="price">₹${product.price}</div>
      <img src="${dataUrl}" alt="barcode" />
    </div>`;
  win.document.write(`
    <html>
      <head>
        <title>${product.name_en}</title>
        <style>
          body { font-family: sans-serif; margin: 16px; }
          .sheet { display: flex; flex-wrap: wrap; gap: 10px; }
          .label {
            width: 190px;
            padding: 10px;
            border: 1px dashed #999;
            border-radius: 8px;
            text-align: center;
          }
          .name { font-weight: 600; font-size: 13px; margin-bottom: 2px; }
          .price { font-size: 12px; margin-bottom: 6px; }
          .label img { max-width: 100%; }
        </style>
      </head>
      <body>
        <div class="sheet">${label.repeat(count)}</div>
        <script>window.onload = () => window.print();</script>
      </body>
    </html>
  `);
  win.document.close();
}

function SubHeader({ title, actions }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-lg font-bold text-primary">{title}</h3>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

// Owner-editable product catalog (ready-made + loose items), each with a
// unique barcode scanned at the till (see productLookup.js /
// OrderBuilder.jsx), plus per-shop stock levels. Same load/edit/save pattern
// as AdminPricing.jsx's ingredient rate card.
export default function AdminProducts() {
  const { t } = useLanguage();
  const [products, setProducts] = useState([]);
  const [locations, setLocations] = useState([]);
  const [stockLevels, setStockLevels] = useState([]);
  const [status, setStatus] = useState(supabase ? 'loading' : 'not_configured');
  const [savedFlash, setSavedFlash] = useState('');
  const [showHidden, setShowHidden] = useState(false);

  async function loadAll() {
    if (!supabase) return;
    setStatus('loading');
    const [p, l, s] = await Promise.all([
      supabase.from('products').select('*').order('created_at'),
      supabase.from('locations').select('id, name').order('name'),
      supabase.from('stock_levels').select('*'),
    ]);
    if (p.error || l.error || s.error) {
      console.error('Failed to load products', p.error || l.error || s.error);
      setStatus('error');
      return;
    }
    setProducts(p.data || []);
    setLocations(l.data || []);
    setStockLevels(s.data || []);
    setStatus('ready');
  }

  useEffect(() => {
    loadAll();
  }, []);

  function flash(label) {
    setSavedFlash(label);
    setTimeout(() => setSavedFlash(''), 1500);
  }

  if (status === 'not_configured') return null;

  // Retired products stay in the table (past bills point at them) but are
  // switched off -- keep them out of the way unless asked for.
  const hiddenCount = products.filter((p) => !p.is_active).length;
  const shownProducts = showHidden ? products : products.filter((p) => p.is_active);

  return (
    <section className="rounded-2xl bg-primary shadow-xs ring-1 ring-secondary ring-inset">
      {/* The page header already names this section; this row only carries
          the "saved" confirmation. */}
      {savedFlash && (
        <div className="flex items-center justify-end gap-4 border-b border-secondary px-4 py-4 md:px-6">
          <BadgeWithIcon type="pill-color" color="success" size="md" iconLeading={CheckCircle}>
            {savedFlash}
          </BadgeWithIcon>
        </div>
      )}

      <div className="flex flex-col gap-8 px-4 py-5 md:px-6 md:py-6">
        {status === 'loading' && <p className="text-sm text-tertiary">{t('loadingResults')}</p>}
        {status === 'error' && <p className="text-sm text-error-primary">{t('loadError')}</p>}

        {status === 'ready' && (
          <>
            {hiddenCount > 0 && (
              <div className="flex justify-end">
                <Button size="sm" color={showHidden ? 'primary' : 'secondary'} onClick={() => setShowHidden((v) => !v)}>
                  {showHidden ? t('hideHiddenProducts') : t('showHiddenProducts').replace('{count}', hiddenCount)}
                </Button>
              </div>
            )}

            <ProductTable
              products={shownProducts}
              allProducts={products}
              locations={locations}
              onChanged={loadAll}
              onSaved={() => flash(t('saved'))}
            />

            <StockGrid
              products={shownProducts}
              locations={locations}
              stockLevels={stockLevels}
              onChanged={loadAll}
              onSaved={() => flash(t('saved'))}
            />
          </>
        )}
      </div>
    </section>
  );
}

function ProductTable({ products, allProducts, locations, onChanged, onSaved }) {
  const { t } = useLanguage();
  const [edits, setEdits] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newProduct, setNewProduct] = useState({
    barcode: '',
    name_en: '',
    name_mr: '',
    category: 'ready_made',
    unit: 'piece',
    price: '',
    batchQty: '',
  });
  const [addError, setAddError] = useState('');
  const [printQty, setPrintQty] = useState({});
  const [catalogPreview, setCatalogPreview] = useState(null); // { newItems, skipCount } | { done: true, addedCount } | null
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');

  const categoryOptions = [
    { value: 'ready_made', label: t('readyMadeLabel') },
    { value: 'loose', label: t('looseLabel') },
  ];
  const unitOptions = [
    { value: 'piece', label: t('unitPiece') },
    { value: 'kg', label: t('unitKg') },
    { value: 'g', label: t('unitGram') },
  ];

  function fieldFor(p, field) {
    return edits[p.id]?.[field] !== undefined ? edits[p.id][field] : p[field] ?? '';
  }
  function setField(id, field, value) {
    setEdits((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  }
  function isDirty(p) {
    const e = edits[p.id];
    if (!e) return false;
    return Object.entries(e).some(([k, v]) => String(v) !== String(p[k] ?? ''));
  }

  async function saveRow(p) {
    const e = edits[p.id];
    if (!e) return;
    setSavingId(p.id);
    const payload = {};
    if (e.name_en !== undefined) payload.name_en = e.name_en;
    if (e.name_mr !== undefined) payload.name_mr = e.name_mr || null;
    if (e.category !== undefined) payload.category = e.category;
    if (e.unit !== undefined) payload.unit = e.unit;
    if (e.price !== undefined) payload.price = Number(e.price);
    if (e.is_active !== undefined) payload.is_active = !!e.is_active;
    const { error } = await supabase.from('products').update(payload).eq('id', p.id);
    setSavingId(null);
    if (error) {
      console.error('Failed to save product', error);
      return;
    }
    setEdits((prev) => {
      const next = { ...prev };
      delete next[p.id];
      return next;
    });
    onChanged();
    onSaved();
  }

  async function addProduct() {
    setAddError('');
    if (!newProduct.name_en.trim()) {
      setAddError(t('productNameRequired'));
      return;
    }
    if (!newProduct.price || Number(newProduct.price) <= 0) {
      setAddError(t('pricingPriceRequired'));
      return;
    }
    const barcode = newProduct.barcode.trim() || generateBarcode();
    const { data, error } = await supabase
      .from('products')
      .insert({
        barcode,
        name_en: newProduct.name_en.trim(),
        name_mr: newProduct.name_mr.trim() || null,
        category: newProduct.category,
        unit: newProduct.unit,
        price: Number(newProduct.price),
      })
      .select()
      .single();
    if (error) {
      setAddError(error.message);
      return;
    }
    if (data.category === 'ready_made') await seedReadyMadeStock([data.id], locations);
    const batchQty = Number(newProduct.batchQty);
    if (batchQty > 0) printBarcodeLabels(data, batchQty);
    setNewProduct({
      barcode: '',
      name_en: '',
      name_mr: '',
      category: 'ready_made',
      unit: 'piece',
      price: '',
      batchQty: '',
    });
    setShowAddForm(false);
    onChanged();
    onSaved();
  }

  // Compares the owner's price list (data/shindraj-catalog.json) against
  // what's already here, matching on name_en so re-running it after the
  // list grows only adds what's missing.
  function openCatalogPreview() {
    setImportError('');
    const existingNames = new Set(allProducts.map((p) => p.name_en.trim().toLowerCase()));
    const newItems = shindrajCatalog.filter((c) => !existingNames.has(c.name_en.trim().toLowerCase()));
    setCatalogPreview({ newItems, skipCount: shindrajCatalog.length - newItems.length });
  }

  async function confirmCatalogImport() {
    if (!catalogPreview?.newItems?.length) return;
    setImporting(true);
    setImportError('');
    const rows = catalogPreview.newItems.map((c) => ({
      barcode: generateBarcode(),
      name_en: c.name_en,
      name_mr: null,
      category: c.category,
      unit: c.unit,
      price: c.price,
    }));
    const insertedIds = [];
    const chunkSize = 50;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const { data, error } = await supabase.from('products').insert(rows.slice(i, i + chunkSize)).select('id');
      if (error) {
        console.error('Failed to import catalog', error);
        setImportError(error.message);
        setImporting(false);
        onChanged();
        return;
      }
      insertedIds.push(...data.map((r) => r.id));
    }
    await seedReadyMadeStock(insertedIds, locations);
    setImporting(false);
    setCatalogPreview({ done: true, addedCount: rows.length });
    onChanged();
    onSaved();
  }

  return (
    <div className="flex flex-col gap-3">
      <SubHeader
        title={t('productsTableTitle')}
        actions={
          <>
            <Button size="sm" color="secondary" iconLeading={DownloadCloud01} onClick={openCatalogPreview}>
              {t('importCatalogButton')}
            </Button>
            <Button
              size="sm"
              color="secondary"
              iconLeading={showAddForm ? X : Plus}
              onClick={() => setShowAddForm((v) => !v)}
            >
              {showAddForm ? t('cancel') : t('addProduct')}
            </Button>
          </>
        }
      />

      {catalogPreview && (
        <div className="flex flex-col gap-3 rounded-lg bg-secondary p-4 ring-1 ring-secondary ring-inset">
          {catalogPreview.done ? (
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-sm font-medium text-success-primary">
                <CheckCircle className="size-4 shrink-0" />
                {t('importCatalogDone')} {catalogPreview.addedCount}
              </p>
              <Button size="sm" color="secondary" onClick={() => setCatalogPreview(null)}>
                {t('cancel')}
              </Button>
            </div>
          ) : catalogPreview.newItems.length === 0 ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-tertiary">{t('importCatalogUpToDate')}</p>
              <Button size="sm" color="secondary" onClick={() => setCatalogPreview(null)}>
                {t('cancel')}
              </Button>
            </div>
          ) : (
            <>
              <p className="text-sm text-secondary">
                {t('importCatalogNewCount')} <span className="font-semibold text-primary">{catalogPreview.newItems.length}</span>
                {catalogPreview.skipCount > 0 && (
                  <>
                    {' '}
                    &middot; {t('importCatalogSkipCount')} <span className="font-medium">{catalogPreview.skipCount}</span>
                  </>
                )}
              </p>
              {importError && (
                <p className="flex items-center gap-2 text-sm text-error-primary">
                  <AlertCircle className="size-4 shrink-0" />
                  {importError}
                </p>
              )}
              <div className="flex gap-2">
                <Button size="sm" iconLeading={DownloadCloud01} onClick={confirmCatalogImport} isLoading={importing}>
                  {t('importCatalogConfirm')}
                </Button>
                <Button size="sm" color="secondary" onClick={() => setCatalogPreview(null)} isDisabled={importing}>
                  {t('cancel')}
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {showAddForm && (
        <div className="flex flex-col gap-3 rounded-lg bg-secondary p-4 ring-1 ring-secondary ring-inset">
          <div className="flex flex-wrap items-end gap-3">
            <Input
              size="sm"
              label={t('tableNameEn')}
              value={newProduct.name_en}
              onChange={(v) => setNewProduct({ ...newProduct, name_en: v })}
              className="w-48"
            />
            <Input
              size="sm"
              label={t('tableNameMr')}
              value={newProduct.name_mr}
              onChange={(v) => setNewProduct({ ...newProduct, name_mr: v })}
              className="w-48"
            />
            <NativeSelect
              size="sm"
              label={t('categoryLabel')}
              value={newProduct.category}
              onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })}
              className="w-40"
              options={categoryOptions}
            />
            <NativeSelect
              size="sm"
              label={t('unitLabel')}
              value={newProduct.unit}
              onChange={(e) => setNewProduct({ ...newProduct, unit: e.target.value })}
              className="w-32"
              options={unitOptions}
            />
            <Input
              size="sm"
              type="number"
              label={t('priceLabel')}
              placeholder="₹"
              value={newProduct.price}
              onChange={(v) => setNewProduct({ ...newProduct, price: v })}
              className="w-28"
            />
            <Input
              size="sm"
              label={t('barcodeLabel')}
              placeholder={t('barcodeOptionalPlaceholder')}
              value={newProduct.barcode}
              onChange={(v) => setNewProduct({ ...newProduct, barcode: v })}
              className="w-52"
            />
            <Input
              size="sm"
              type="number"
              label={t('batchQtyLabel')}
              placeholder={t('batchQtyPlaceholder')}
              value={newProduct.batchQty}
              onChange={(v) => setNewProduct({ ...newProduct, batchQty: v })}
              className="w-44"
            />
            <Button size="sm" iconLeading={Plus} onClick={addProduct}>
              {t('addItem')}
            </Button>
          </div>
          {addError && <p className="text-sm text-error-primary">{addError}</p>}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg ring-1 ring-secondary ring-inset">
        <table className="w-full">
          <thead>
            <tr>
              <th className={th}>{t('tableNameEn')}</th>
              <th className={th}>{t('tableNameMr')}</th>
              <th className={th}>{t('categoryLabel')}</th>
              <th className={th}>{t('unitLabel')}</th>
              <th className={th}>{t('priceLabel')}</th>
              <th className={th}>{t('barcodeLabel')}</th>
              <th className={th}>{t('activeLabel')}</th>
              <th className={th}></th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className="hover:bg-secondary">
                <td className={td}>
                  <div className="flex items-center gap-3">
                    <ProductThumb name={p.name_en} className="size-9 rounded-md" />
                    <Input
                      size="sm"
                      aria-label={t('tableNameEn')}
                      value={String(fieldFor(p, 'name_en'))}
                      onChange={(v) => setField(p.id, 'name_en', v)}
                      className="min-w-40"
                    />
                  </div>
                </td>
                <td className={td}>
                  <Input
                    size="sm"
                    aria-label={t('tableNameMr')}
                    value={String(fieldFor(p, 'name_mr'))}
                    onChange={(v) => setField(p.id, 'name_mr', v)}
                    className="min-w-40"
                  />
                </td>
                <td className={td}>
                  <NativeSelect
                    size="sm"
                    aria-label={t('categoryLabel')}
                    value={fieldFor(p, 'category')}
                    onChange={(e) => setField(p.id, 'category', e.target.value)}
                    className="w-36"
                    options={categoryOptions}
                  />
                </td>
                <td className={td}>
                  <NativeSelect
                    size="sm"
                    aria-label={t('unitLabel')}
                    value={fieldFor(p, 'unit')}
                    onChange={(e) => setField(p.id, 'unit', e.target.value)}
                    className="w-28"
                    options={unitOptions}
                  />
                </td>
                <td className={td}>
                  <Input
                    size="sm"
                    type="number"
                    aria-label={t('priceLabel')}
                    value={String(fieldFor(p, 'price'))}
                    onChange={(v) => setField(p.id, 'price', v)}
                    className="w-24"
                  />
                </td>
                <td className={`${td} font-mono text-xs whitespace-nowrap`}>{p.barcode}</td>
                <td className={td}>
                  <Checkbox
                    aria-label={t('activeLabel')}
                    isSelected={!!fieldFor(p, 'is_active')}
                    onChange={(checked) => setField(p.id, 'is_active', checked)}
                  />
                </td>
                <td className={td}>
                  <div className="flex items-center justify-end gap-2">
                    {isDirty(p) && (
                      <Button size="sm" color="secondary" onClick={() => saveRow(p)} isLoading={savingId === p.id}>
                        {t('save')}
                      </Button>
                    )}
                    <Input
                      size="sm"
                      type="number"
                      aria-label={t('batchQtyLabel')}
                      value={String(printQty[p.id] ?? 1)}
                      onChange={(v) => setPrintQty((prev) => ({ ...prev, [p.id]: v }))}
                      className="w-20"
                    />
                    <Button
                      size="sm"
                      color="secondary"
                      iconLeading={Printer}
                      onClick={() => printBarcodeLabels(p, Math.max(1, Number(printQty[p.id] ?? 1)))}
                      className="whitespace-nowrap"
                    >
                      {t('printLabel')}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Price now lives per (product, shop) in `stock_levels.price`, right next to
// the per-shop stock count it already tracked -- so each cell edits two
// independent fields (price, qty_on_hand) instead of one. See
// docs/supabase-setup.md §9.
function StockGrid({ products, locations, stockLevels, onChanged, onSaved }) {
  const { t } = useLanguage();
  const [edits, setEdits] = useState({});
  const [savingKey, setSavingKey] = useState(null);
  const [markingInStock, setMarkingInStock] = useState(false);

  async function markAllReadyMadeInStock() {
    const readyMadeIds = products.filter((p) => p.category === 'ready_made').map((p) => p.id);
    setMarkingInStock(true);
    await seedReadyMadeStock(readyMadeIds, locations);
    setMarkingInStock(false);
    setEdits({});
    onChanged();
    onSaved();
  }

  function cellKey(productId, locationId, field) {
    return `${productId}:${locationId}:${field}`;
  }
  function stockFor(productId, locationId) {
    return stockLevels.find((s) => s.product_id === productId && s.location_id === locationId);
  }
  function fieldValue(product, locationId, field, fallback) {
    const key = cellKey(product.id, locationId, field);
    if (edits[key] !== undefined) return edits[key];
    return stockFor(product.id, locationId)?.[field] ?? fallback;
  }
  function isDirty(product, locationId, field, fallback) {
    const key = cellKey(product.id, locationId, field);
    if (edits[key] === undefined) return false;
    const current = stockFor(product.id, locationId)?.[field] ?? fallback;
    return Number(edits[key]) !== Number(current);
  }

  async function saveCell(product, locationId, field, fallback) {
    const key = cellKey(product.id, locationId, field);
    const value = Number(edits[key] ?? stockFor(product.id, locationId)?.[field] ?? fallback);
    setSavingKey(key);
    const { error } = await supabase
      .from('stock_levels')
      .upsert(
        { product_id: product.id, location_id: locationId, [field]: value },
        { onConflict: 'product_id,location_id' }
      );
    setSavingKey(null);
    if (error) {
      console.error('Failed to save stock level', error);
      return;
    }
    setEdits((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    onChanged();
    onSaved();
  }

  if (locations.length === 0) {
    return <p className="text-sm text-tertiary">{t(INVENTORY_ENABLED ? 'noLocationsYetHint' : 'noLocationsForPricesHint')}</p>;
  }

  function Cell({ product, locationId, field, fallback, label }) {
    const key = cellKey(product.id, locationId, field);
    const value = fieldValue(product, locationId, field, fallback);
    const qty = Number(value);
    const showOutOfStock = field === 'qty_on_hand' && qty <= 0;
    return (
      <div className="flex items-center gap-2">
        <Input
          size="sm"
          type="number"
          aria-label={label}
          value={String(value)}
          onChange={(v) => setEdits((prev) => ({ ...prev, [key]: v }))}
          className="w-24"
        />
        {showOutOfStock && (
          <span className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap text-fg-error-primary">
            <span className="size-1.5 shrink-0 rounded-full bg-fg-error-primary" />
            {t('outOfStockShort')}
          </span>
        )}
        {isDirty(product, locationId, field, fallback) && (
          <Button
            size="sm"
            color="secondary"
            onClick={() => saveCell(product, locationId, field, fallback)}
            isLoading={savingKey === key}
          >
            {t('save')}
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <SubHeader
        title={t(INVENTORY_ENABLED ? 'stockGridTitle' : 'priceGridTitle')}
        actions={
          INVENTORY_ENABLED && (
            <Button size="sm" color="secondary" onClick={markAllReadyMadeInStock} isLoading={markingInStock}>
              {t('markReadyMadeInStock')}
            </Button>
          )
        }
      />
      <div className="overflow-x-auto rounded-lg ring-1 ring-secondary ring-inset">
        <table className="w-full">
          <thead>
            <tr>
              <th className={th}>{t('tableNameEn')}</th>
              {locations.map((loc) => (
                <th key={loc.id} colSpan={INVENTORY_ENABLED ? 2 : 1} className={`${th} border-l text-secondary`}>
                  {loc.name}
                </th>
              ))}
            </tr>
            <tr>
              <th className={th}></th>
              {locations.map((loc) => (
                <Fragment key={loc.id}>
                  <th className={`${th} border-l`}>{t('priceLabel')}</th>
                  {INVENTORY_ENABLED && <th className={th}>{t('quantity')}</th>}
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className="hover:bg-secondary">
                <td className={`${td} font-medium whitespace-nowrap text-primary`}>
                  <div className="flex items-center gap-3">
                    <ProductThumb name={p.name_en} className="size-9 rounded-md" />
                    {p.name_en}
                  </div>
                </td>
                {locations.map((loc) => (
                  <Fragment key={loc.id}>
                    <td className={`${td} border-l`}>
                      {Cell({ product: p, locationId: loc.id, field: 'price', fallback: p.price, label: t('priceLabel') })}
                    </td>
                    {INVENTORY_ENABLED && (
                      <td className={td}>
                        {Cell({ product: p, locationId: loc.id, field: 'qty_on_hand', fallback: 0, label: t('quantity') })}
                      </td>
                    )}
                  </Fragment>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
