import { useEffect, useState } from 'react';
import { CheckCircle, Plus, X } from '@untitledui/icons';
import { BadgeWithIcon } from '@/components/base/badges/badges';
import { Button } from '@/components/base/buttons/button';
import { Input } from '@/components/base/input/input';
import { NativeSelect } from '@/components/base/select/select-native';
import { supabase } from '../supabaseClient.js';
import { useLanguage } from '../i18n.jsx';
import { INVENTORY_ENABLED } from '../siteConfig.js';

const th = 'border-b border-secondary bg-secondary px-4 py-3 text-left text-xs font-semibold whitespace-nowrap text-tertiary md:px-6';
const td = 'border-b border-secondary px-4 py-3 align-middle text-sm text-tertiary md:px-6';

function generateBarcode() {
  return `MB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

// New ready-made products start "effectively unlimited" in stock everywhere
// (see AdminProducts.jsx) rather than 0, so they don't show as out of stock
// at every other shop before anyone there has touched this one's numbers.
const READY_MADE_IN_STOCK_QTY = 999;

async function seedStockEverywhere(productId, locations) {
  if (locations.length === 0) return;
  const rows = locations.map((loc) => ({ product_id: productId, location_id: loc.id, qty_on_hand: READY_MADE_IN_STOCK_QTY }));
  await supabase.from('stock_levels').upsert(rows, { onConflict: 'product_id,location_id' });
}

// This shop's own price + stock for every active ready-made/loose product,
// plus the ability to add a new ready-made product or edit an existing
// one's name/unit. The product catalog itself (name, unit, barcode) is
// shared across shops (see AdminProducts.jsx, the owner's equivalent of this
// page) -- adding or renaming a product here changes it for every shop, the
// same way adding a masala type in AdminPricing does. Price and stock stay
// per-shop, in `stock_levels`, scoped to this one `locationId` (see
// docs/supabase-setup.md §9).
export default function ShopProductPricing({ locationId }) {
  const { t } = useLanguage();
  const [products, setProducts] = useState([]);
  const [stockLevels, setStockLevels] = useState([]);
  const [locations, setLocations] = useState([]);
  const [status, setStatus] = useState(supabase ? 'loading' : 'not_configured');
  const [edits, setEdits] = useState({});
  const [savingKey, setSavingKey] = useState(null);
  const [savedFlash, setSavedFlash] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newProduct, setNewProduct] = useState({ name_en: '', name_mr: '', unit: 'piece', price: '', barcode: '' });
  const [addError, setAddError] = useState('');
  const [adding, setAdding] = useState(false);

  async function loadAll() {
    if (!supabase) return;
    setStatus('loading');
    const [p, s, l] = await Promise.all([
      supabase.from('products').select('*').eq('is_active', true).order('name_en'),
      supabase.from('stock_levels').select('*').eq('location_id', locationId),
      supabase.from('locations').select('id, name'),
    ]);
    if (p.error || s.error || l.error) {
      console.error('Failed to load shop product pricing', p.error || s.error || l.error);
      setStatus('error');
      return;
    }
    setProducts(p.data || []);
    setStockLevels(s.data || []);
    setLocations(l.data || []);
    setStatus('ready');
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationId]);

  function flash() {
    setSavedFlash(t('saved'));
    setTimeout(() => setSavedFlash(''), 1500);
  }

  function stockFor(productId) {
    return stockLevels.find((s) => s.product_id === productId);
  }
  function fieldFor(product, field, fallback) {
    const key = `${product.id}:${field}`;
    if (edits[key] !== undefined) return edits[key];
    const stock = stockFor(product.id);
    return stock?.[field] ?? fallback;
  }
  function setField(productId, field, value) {
    setEdits((prev) => ({ ...prev, [`${productId}:${field}`]: value }));
  }
  function isDirty(product, field, fallback) {
    const key = `${product.id}:${field}`;
    if (edits[key] === undefined) return false;
    const stock = stockFor(product.id);
    return Number(edits[key]) !== Number(stock?.[field] ?? fallback);
  }

  async function saveField(product, field, fallback) {
    const key = `${product.id}:${field}`;
    const value = Number(edits[key] ?? stockFor(product.id)?.[field] ?? fallback);
    setSavingKey(key);
    const { error } = await supabase
      .from('stock_levels')
      .upsert({ product_id: product.id, location_id: locationId, [field]: value }, { onConflict: 'product_id,location_id' });
    setSavingKey(null);
    if (error) {
      console.error('Failed to save shop product pricing', error);
      return;
    }
    setEdits((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    loadAll();
    flash();
  }

  // Name/unit live on the shared `products` row, not this shop's
  // `stock_levels` row, so these edit the catalog itself (every shop sees
  // the new name) the same way AdminProducts.jsx's table does.
  function productFieldFor(product, field) {
    const key = `${product.id}:product:${field}`;
    return edits[key] !== undefined ? edits[key] : product[field] ?? '';
  }
  function setProductField(productId, field, value) {
    setEdits((prev) => ({ ...prev, [`${productId}:product:${field}`]: value }));
  }
  function isProductFieldDirty(product, field) {
    const key = `${product.id}:product:${field}`;
    return edits[key] !== undefined && String(edits[key]) !== String(product[field] ?? '');
  }

  async function saveProductField(product, field) {
    const key = `${product.id}:product:${field}`;
    const value = edits[key];
    setSavingKey(key);
    const payload = field === 'name_mr' ? { name_mr: value || null } : { [field]: value };
    const { error } = await supabase.from('products').update(payload).eq('id', product.id);
    setSavingKey(null);
    if (error) {
      console.error('Failed to save product', error);
      return;
    }
    setEdits((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    loadAll();
    flash();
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
    setAdding(true);
    const barcode = newProduct.barcode.trim() || generateBarcode();
    const { data, error } = await supabase
      .from('products')
      .insert({
        barcode,
        name_en: newProduct.name_en.trim(),
        name_mr: newProduct.name_mr.trim() || null,
        category: 'ready_made',
        unit: newProduct.unit,
        price: Number(newProduct.price),
      })
      .select()
      .single();
    if (error) {
      setAdding(false);
      setAddError(error.message);
      return;
    }
    await seedStockEverywhere(data.id, locations);
    // This shop set its own price when adding it, which may differ from the
    // just-seeded default -- save it explicitly instead of relying on the
    // product's global `price` fallback.
    await supabase
      .from('stock_levels')
      .upsert(
        { product_id: data.id, location_id: locationId, price: Number(newProduct.price) },
        { onConflict: 'product_id,location_id' }
      );
    setAdding(false);
    setNewProduct({ name_en: '', name_mr: '', unit: 'piece', price: '', barcode: '' });
    setShowAddForm(false);
    loadAll();
    flash();
  }

  if (status === 'not_configured') return null;

  const unitOptions = [
    { value: 'piece', label: t('unitPiece') },
    { value: 'kg', label: t('unitKg') },
    { value: 'g', label: t('unitGram') },
  ];

  function cell(product, field, fallback, label) {
    const key = `${product.id}:${field}`;
    return (
      <div className="flex items-center gap-2">
        <Input
          size="sm"
          type="number"
          aria-label={label}
          value={String(fieldFor(product, field, fallback))}
          onChange={(v) => setField(product.id, field, v)}
          className="w-24"
        />
        {isDirty(product, field, fallback) && (
          <Button size="sm" color="secondary" onClick={() => saveField(product, field, fallback)} isLoading={savingKey === key}>
            {t('save')}
          </Button>
        )}
      </div>
    );
  }

  return (
    <section className="overflow-hidden rounded-xl bg-primary shadow-xs ring-1 ring-secondary ring-inset">
      <div className="flex items-center justify-between gap-4 border-b border-secondary px-4 py-5 md:px-6">
        <h2 className="text-lg font-semibold text-primary">{t('shopProductPricingTitle')}</h2>
        <div className="flex items-center gap-3">
          {savedFlash && (
            <BadgeWithIcon type="pill-color" color="success" size="md" iconLeading={CheckCircle}>
              {savedFlash}
            </BadgeWithIcon>
          )}
          {status === 'ready' && (
            <Button size="sm" color="secondary" iconLeading={showAddForm ? X : Plus} onClick={() => setShowAddForm((v) => !v)}>
              {showAddForm ? t('cancel') : t('addProduct')}
            </Button>
          )}
        </div>
      </div>

      {showAddForm && (
        <div className="flex flex-col gap-3 border-b border-secondary bg-secondary px-4 py-4 md:px-6">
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
            <Button size="sm" iconLeading={Plus} onClick={addProduct} isLoading={adding}>
              {t('addItem')}
            </Button>
          </div>
          {addError && <p className="text-sm text-error-primary">{addError}</p>}
        </div>
      )}

      {status === 'loading' && <p className="px-4 py-6 text-sm text-tertiary md:px-6">{t('loadingResults')}</p>}
      {status === 'error' && <p className="px-4 py-6 text-sm text-error-primary md:px-6">{t('loadError')}</p>}

      {status === 'ready' && products.length === 0 && (
        <p className="px-4 py-6 text-sm text-tertiary md:px-6">{t('noProductsYetHint')}</p>
      )}

      {status === 'ready' && products.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>{t('tableNameEn')}</th>
                <th className={th}>{t('tableNameMr')}</th>
                <th className={th}>{t('unitLabel')}</th>
                <th className={th}>{t('priceLabel')}</th>
                {INVENTORY_ENABLED && <th className={th}>{t('stockHereLabel')}</th>}
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-secondary">
                  <td className={`${td} font-medium text-primary`}>
                    <div className="flex items-center gap-2">
                      <Input
                        size="sm"
                        aria-label={t('tableNameEn')}
                        value={String(productFieldFor(p, 'name_en'))}
                        onChange={(v) => setProductField(p.id, 'name_en', v)}
                        className="min-w-36"
                      />
                      {isProductFieldDirty(p, 'name_en') && (
                        <Button
                          size="sm"
                          color="secondary"
                          onClick={() => saveProductField(p, 'name_en')}
                          isLoading={savingKey === `${p.id}:product:name_en`}
                        >
                          {t('save')}
                        </Button>
                      )}
                    </div>
                  </td>
                  <td className={td}>
                    <div className="flex items-center gap-2">
                      <Input
                        size="sm"
                        aria-label={t('tableNameMr')}
                        value={String(productFieldFor(p, 'name_mr'))}
                        onChange={(v) => setProductField(p.id, 'name_mr', v)}
                        className="min-w-36"
                      />
                      {isProductFieldDirty(p, 'name_mr') && (
                        <Button
                          size="sm"
                          color="secondary"
                          onClick={() => saveProductField(p, 'name_mr')}
                          isLoading={savingKey === `${p.id}:product:name_mr`}
                        >
                          {t('save')}
                        </Button>
                      )}
                    </div>
                  </td>
                  <td className={td}>
                    <div className="flex items-center gap-2">
                      <NativeSelect
                        size="sm"
                        aria-label={t('unitLabel')}
                        value={productFieldFor(p, 'unit')}
                        onChange={(e) => setProductField(p.id, 'unit', e.target.value)}
                        className="w-28"
                        options={unitOptions}
                      />
                      {isProductFieldDirty(p, 'unit') && (
                        <Button
                          size="sm"
                          color="secondary"
                          onClick={() => saveProductField(p, 'unit')}
                          isLoading={savingKey === `${p.id}:product:unit`}
                        >
                          {t('save')}
                        </Button>
                      )}
                    </div>
                  </td>
                  <td className={td}>{cell(p, 'price', p.price, t('priceLabel'))}</td>
                  {INVENTORY_ENABLED && <td className={td}>{cell(p, 'qty_on_hand', 0, t('stockHereLabel'))}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
