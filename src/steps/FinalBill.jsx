import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Edit03, Minus, Package, Plus, Trash01 } from '@untitledui/icons';
import { Button } from '@/components/base/buttons/button';
import { ButtonUtility } from '@/components/base/buttons/button-utility';
import { ButtonGroup, ButtonGroupItem } from '@/components/base/button-group/button-group';
import { Input } from '@/components/base/input/input';
import { Toggle } from '@/components/base/toggle/toggle';
import { cx } from '@/utils/cx';
import { useLanguage, masalaTypeLabel } from '../i18n.jsx';
import PageHeader from '../components/shell/PageHeader.jsx';
import BackButton from '../components/shell/BackButton.jsx';
import ProductScanner from '../components/ProductScanner.jsx';
import { ProductThumb } from '../components/ProductThumb.jsx';
import { masalaTypeColorFor } from '../utils/masalaTypeColor.js';
import { STEP_QTY, addPackItem, addProductItem, removePack, roundQty, scannedQty, setItemQty } from '../orderItems.js';
import { QtyInput } from '../components/QtyInput.jsx';
import ScannedPacks from '../components/ScannedPacks.jsx';
import { detailsParts } from '../masalaDetails.js';
import { SELECTED_BRAND_BUTTON_GROUP } from '../components/LanguageToggle.jsx';

const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');


export function itemAmount(item, proformaBills) {
  if (item.kind === 'product') return Math.round(item.qty * item.unitPrice);
  return proformaBills[item.id]?.total ?? 0;
}

// Shows the customer the final bill with its estimated price (Change goes
// back to that masala's proforma), lets the counter add anything extra into
// this same bill, picks how (and, for UPI, who) they're paying, and confirms
// it -- only here is the bill actually saved.
export default function FinalBill({
  orderItems,
  proformaBills,
  masalaDetails = {},
  onChange,
  onEditItem,
  onBack,
  onNext,
  isSubmitting,
  pricingConfig,
  locationId,
  customer,
  onCustomerChange,
}) {
  const { t, lang } = useLanguage();
  const typeLabel = (ty) => masalaTypeLabel(t, ty, pricingConfig?.masala_types, lang);
  const itemsTotal = orderItems.reduce((sum, item) => sum + itemAmount(item, proformaBills), 0);
  // Shipping is a manual, online-only add-on (a courier/delivery charge the
  // operator types in, not priced by any recipe or product) -- it becomes
  // its own line on the final bill rather than being folded into any
  // item's own price (see App.jsx's handleConfirmOrder).
  const isOnlineOrder = customer.billingMode === 'online';
  const shippingCharge = isOnlineOrder ? Number(customer.shippingCharge) || 0 : 0;
  const total = itemsTotal + shippingCharge;
  const upiHandles = pricingConfig?.upi_handles || [];
  const needsUpiHandle = customer.paymentMethod === 'upi' && upiHandles.length > 0 && !customer.upiHandleId;
  const isPartPayment = customer.paidAmount != null;
  const needsPartPaymentFix = isPartPayment && !(customer.paidAmount > 0 && customer.paidAmount < total);

  function setPaymentMethod(method) {
    onCustomerChange({ ...customer, paymentMethod: method, upiHandleId: method === 'upi' ? customer.upiHandleId : null });
  }

  function setUpiHandle(handleId) {
    onCustomerChange({ ...customer, upiHandleId: handleId });
  }

  // Toggling on starts at half the total (a sensible first guess for "paid
  // some now"), rather than the full amount which would just mean "not a
  // part payment" -- the operator still edits it to whatever was actually
  // handed over.
  function togglePartPayment(on) {
    onCustomerChange({ ...customer, paidAmount: on ? Math.round(total / 2) : null });
  }

  function setPaidAmount(value) {
    onCustomerChange({ ...customer, paidAmount: value === '' ? 0 : Number(value) });
  }

  function setShippingCharge(value) {
    onCustomerChange({ ...customer, shippingCharge: value === '' ? null : Number(value) });
  }

  function addProduct(product) {
    onChange((items) => addProductItem(items, product));
  }

  function addPack(product, pack) {
    onChange((items) => addPackItem(items, product, pack));
  }

  function changeQty(item, delta) {
    const next = roundQty(item.qty + delta);
    if (next <= 0) {
      handleRemove(item.id);
      return;
    }
    onChange(setItemQty(orderItems, item.id, next));
  }

  function setQty(item, qty) {
    onChange(setItemQty(orderItems, item.id, qty));
  }

  function handleRemove(id) {
    onChange(orderItems.filter((item) => item.id !== id));
  }

  return (
    <>
      <PageHeader
        title={t('finalBillTitle')}
        description={t('finalBillHint')}
        actions={<BackButton onClick={onBack} />}
      />

      <div className="grid grid-cols-1 items-start gap-6 px-4 pt-8 lg:px-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section className="min-w-0 rounded-2xl bg-primary shadow-xs ring-1 ring-secondary ring-inset xl:col-start-1">
          <div className="flex items-baseline gap-2 border-b border-secondary px-5 py-5 lg:px-6">
            <h2 className="text-xl font-bold text-primary">{t('orderListTitle')}</h2>
            {orderItems.length > 0 && <span className="text-md font-semibold text-tertiary">· {orderItems.length}</span>}
          </div>

          {orderItems.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
              <span className="flex size-12 items-center justify-center rounded-xl bg-secondary text-fg-quaternary">
                <Package className="size-6" />
              </span>
              <p className="max-w-sm text-sm font-medium text-secondary">{t('finalBillEmpty')}</p>
            </div>
          ) : (
            <ul className="flex flex-col px-5 lg:px-6">
              <AnimatePresence initial={false}>
                {orderItems.map((item) => {
                  const isProduct = item.kind === 'product';
                  const color = masalaTypeColorFor(item.type);
                  const step = STEP_QTY[item.unit] ?? 1;
                  return (
                    <motion.li
                      key={item.id}
                      layout
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: 24 }}
                      transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                      className="flex flex-col gap-2.5 border-b border-secondary py-4 last:border-b-0"
                    >
                      <div className="flex items-center gap-4">
                        {isProduct ? (
                          <ProductThumb name={item.name} className="size-12 rounded-lg" />
                        ) : (
                          <span
                            className={cx(
                              'flex size-12 shrink-0 items-center justify-center rounded-lg text-sm font-bold tabular-nums',
                              color.bg,
                              color.text
                            )}
                          >
                            {item.qtyLabel}
                          </span>
                        )}
                        <div className="flex min-w-0 flex-1 flex-col">
                          <p className="text-md font-semibold text-primary">
                            {isProduct ? item.name : `${typeLabel(item.type)} · ${item.qtyLabel} kg`}
                          </p>
                          {!isProduct && detailsParts(masalaDetails[item.id], t).length > 0 && (
                            <p className="truncate text-sm text-tertiary">{detailsParts(masalaDetails[item.id], t).join(' · ')}</p>
                          )}
                        </div>
                        {!isProduct && (
                          <Button
                            color="secondary"
                            size="sm"
                            iconLeading={Edit03}
                            onClick={() => onEditItem(item.id)}
                            aria-label={t('changeItem')}
                            className="shrink-0"
                          >
                            <span className="hidden sm:inline">{t('changeItem')}</span>
                          </Button>
                        )}
                        <p className="shrink-0 text-lg font-bold text-primary tabular-nums">{inr(itemAmount(item, proformaBills))}</p>
                      </div>

                      {isProduct && (
                        <div className="flex items-center justify-between gap-3 sm:pl-16">
                          <div className="flex items-center gap-1.5">
                            <ButtonUtility
                              size="xs"
                              color="secondary"
                              tooltip={t('decreaseQty')}
                              icon={Minus}
                              isDisabled={item.packs?.length > 0 && item.qty <= scannedQty(item)}
                              onClick={() => changeQty(item, -step)}
                            />
                            <QtyInput item={item} label={t('quantityLabel')} onCommit={(qty) => setQty(item, qty)} />
                            <ButtonUtility
                              size="xs"
                              color="secondary"
                              tooltip={t('increaseQty')}
                              icon={Plus}
                              onClick={() => changeQty(item, step)}
                            />
                          </div>
                          <ButtonUtility size="xs" color="tertiary" tooltip={t('remove')} icon={Trash01} onClick={() => handleRemove(item.id)} />
                        </div>
                      )}
                      <ScannedPacks
                        item={item}
                        onRemove={(code) => onChange(removePack(orderItems, item.id, code))}
                        className="sm:pl-16"
                      />
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          )}
        </section>

        <section className="flex flex-col gap-4 rounded-2xl bg-primary p-5 shadow-xs ring-1 ring-secondary ring-inset xl:col-start-1 lg:p-6">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-secondary">{t('paymentMethodLabel')}</span>
            <ButtonGroup
              size="md"
              selectedKeys={[customer.paymentMethod]}
              onSelectionChange={(keys) => {
                const next = [...keys][0];
                if (next) setPaymentMethod(String(next));
              }}
              className="w-full max-w-sm [&>*]:flex-1 [&>*]:justify-center"
            >
              <ButtonGroupItem id="cash" className={SELECTED_BRAND_BUTTON_GROUP}>
                {t('paymentMethodCash')}
              </ButtonGroupItem>
              <ButtonGroupItem id="upi" className={SELECTED_BRAND_BUTTON_GROUP}>
                {t('paymentMethodUpi')}
              </ButtonGroupItem>
            </ButtonGroup>
          </div>

          {customer.paymentMethod === 'upi' && upiHandles.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-secondary">{t('upiHandleLabel')}</span>
              <div className="flex flex-wrap gap-2">
                {upiHandles.map((handle) => {
                  const active = customer.upiHandleId === handle.id;
                  return (
                    <button
                      key={handle.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setUpiHandle(handle.id)}
                      className={cx(
                        'rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-inset transition duration-100 ease-linear',
                        active
                          ? 'bg-brand-solid text-white shadow-sm ring-transparent'
                          : 'bg-primary text-secondary ring-secondary hover:bg-secondary'
                      )}
                    >
                      {handle.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-tertiary">{t('upiHandleHint')}</p>
            </div>
          )}

          {isOnlineOrder && (
            <div className="flex flex-col gap-2 border-t border-secondary pt-4">
              <Input
                size="sm"
                type="number"
                label={t('shippingChargeLabel')}
                placeholder="₹"
                value={String(customer.shippingCharge ?? '')}
                onChange={setShippingCharge}
                className="w-36"
              />
              <p className="text-xs text-tertiary">{t('shippingChargeHint')}</p>
            </div>
          )}

          <div className="flex flex-col gap-3 border-t border-secondary pt-4">
            <Toggle
              size="md"
              label={t('partPaymentToggleLabel')}
              isSelected={isPartPayment}
              onChange={togglePartPayment}
            />
            {isPartPayment && (
              <div className="flex flex-wrap items-end gap-3">
                <Input
                  size="sm"
                  type="number"
                  label={t('partPaymentAmountLabel')}
                  placeholder="₹"
                  value={String(customer.paidAmount ?? '')}
                  onChange={setPaidAmount}
                  isInvalid={needsPartPaymentFix}
                  className="w-36"
                />
                {!needsPartPaymentFix && (
                  <p className="pb-2 text-sm text-tertiary">
                    {t('partPaymentDueLabel')} <span className="font-semibold text-primary tabular-nums">{inr(total - customer.paidAmount)}</span>
                  </p>
                )}
              </div>
            )}
            {needsPartPaymentFix && <p className="text-sm text-error-primary">{t('partPaymentAmountHint')}</p>}
          </div>
        </section>

        {/* Second in the DOM so on narrower screens the total and Confirm sit
            right under the bill, not below the whole product grid. */}
        <aside className="flex flex-col gap-5 rounded-2xl bg-brand-solid p-6 text-white shadow-md xl:sticky xl:top-6 xl:col-start-2 xl:row-span-2 xl:row-start-1">
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium text-white/80">{t('estimatedTotal')}</p>
            <p className="text-display-md font-bold tabular-nums">{inr(total)}</p>
          </div>
          <button
            type="button"
            disabled={orderItems.length === 0 || isSubmitting || needsUpiHandle || needsPartPaymentFix}
            onClick={onNext}
            className="group flex w-full items-center justify-between gap-3 rounded-xl bg-white px-5 py-4 text-left text-fg-brand-primary shadow-sm transition duration-150 ease-linear hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="text-lg font-bold">{isSubmitting ? t('savingBill') : t('stepConfirm')}</span>
            <ArrowRight className="size-5 transition-transform duration-150 ease-linear group-hover:translate-x-1" />
          </button>
          <p className="text-sm text-white/75">{t('billIsFinalHint')}</p>
        </aside>

        <div className="min-w-0 xl:col-start-1">
          <ProductScanner
            orderItems={orderItems}
            onAdd={addProduct}
            onAddPack={addPack}
            locationId={locationId}
            title={t('addExtraTitle')}
            hint={t('addExtraHint')}
          />
        </div>
      </div>
    </>
  );
}
