import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import CustomerDetails from './steps/CustomerDetails.jsx';
import OrderBuilder from './steps/OrderBuilder.jsx';
import BillGenerator from './steps/BillGenerator.jsx';
import FinalBill from './steps/FinalBill.jsx';
import OrderTypeChoice from './steps/OrderTypeChoice.jsx';
import MasalaDetails from './steps/MasalaDetails.jsx';
import ShareOutput from './steps/ShareOutput.jsx';
import LocationLogin from './steps/LocationLogin.jsx';
import { logOrderToSupabase } from './orderLogger.js';
import { decrementStock } from './productLookup.js';
import { recordPackSales, sendPendingPackSales } from './batches.js';
import { INVENTORY_ENABLED } from './siteConfig.js';
import { fetchPricingConfig } from './pricingData.js';
import { getStoredLocation, clearStoredLocation } from './locationSession.js';
import { supabase } from './supabaseClient.js';
import { clearReorder, readReorder, resolveReorder } from './reorder.js';
import { addLedgerEntry } from './creditLedger.js';
import { useAutoUpdate } from './appUpdate.js';
import { preloadBill } from './billCanvas.js';
import { useLanguage } from './i18n.jsx';
import { ArrowRight, Check, Lock01, QrCode01, ReceiptCheck, ShoppingCart01, Users01 } from '@untitledui/icons';
import Batches from './admin/Batches.jsx';
import ShopAdminPanel from './shopAdmin/ShopAdminPanel.jsx';
import { Button } from '@/components/base/buttons/button';
import { cx } from '@/utils/cx';
import ShopSidebarFooter from './components/shell/ShopSidebarFooter.jsx';
import AppShell from './components/shell/AppShell.jsx';
import PageHeader from './components/shell/PageHeader.jsx';
import staticPricingConfig from '../data/pricing-config.json' with { type: 'json' };

// Customer details come right after picking the order type, before the
// order itself is built -- one distinct screen per step, so each gets its
// own slot (unlike the old flow, where choosing the type and building the
// order shared one slot, and the final bill/confirm doubled up on another).
// For a ready-made order that front-loaded screen would ask the shopkeeper
// for the customer's name/phone/area before they've even picked a product,
// so that case defers it: order first, customer details right before the
// final bill (see customerAtEnd below).
const STEP_KEY_FOR_SCREEN = {
  choose: 'stepOrderType',
  customer: 'stepCustomer',
  order: 'stepOrder',
  details: 'stepDetails',
  proforma: 'stepProforma',
  review: 'stepFinalBill',
  share: 'stepFinalBill',
};
const EARLY_CUSTOMER_STEP_KEYS = ['stepOrderType', 'stepCustomer', 'stepOrder', 'stepDetails', 'stepProforma', 'stepFinalBill'];
const LATE_CUSTOMER_STEP_KEYS = ['stepOrderType', 'stepOrder', 'stepDetails', 'stepProforma', 'stepCustomer', 'stepFinalBill'];

const todayISO = () => new Date().toISOString().slice(0, 10);

// billingMode now comes from which shop is logged in, not a per-bill toggle:
// the "Online" shop (see AdminLocations.jsx's Online shop switch) always
// bills online, every other shop always bills offline.
const emptyCustomer = (location) => ({
  name: '',
  phone: '',
  area: '',
  pocName: '',
  billingMode: location?.is_online ? 'online' : 'offline',
  paymentMethod: 'cash',
  upiHandleId: null,
  // Part payment (docs/supabase-setup.md §17c): null means paid in full.
  // Set to an amount less than the total to leave the rest on khata.
  paidAmount: null,
  // A manual delivery/courier charge, added to online orders only -- null
  // (or 0) means there isn't one. Becomes its own line on the final bill,
  // never folded into any item's own price.
  shippingCharge: null,
  date: todayISO(),
});

const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');

// /shop-admin used to be a page of its own. Old bookmarks (and the Customers
// page's sidebar link) still land here and open the Shop Admin section, then
// the address is tidied back to the shop's main link. /batches works the same.
const viewFromUrl = () => {
  const path = window.location.pathname;
  if (path.startsWith('/shop-admin')) return 'shopAdmin';
  if (path.startsWith('/batches')) return 'batches';
  return null;
};
const initialView = () => viewFromUrl() ?? 'billing';

// A ready-made/loose product is already fully priced the moment it's added
// (fixed price × qty, no ingredient breakdown to edit), so it never needs the
// proforma step -- at confirm it's converted straight into the same bill
// shape custom items end up with (lineItems/ingredientsSubtotal/
// makingCharge/total), just with one synthetic line item. This is what lets
// ShareOutput render every bill generically regardless of where it came from.
function synthesizeProductBill(item) {
  const amount = Math.round(item.qty * item.unitPrice);
  return {
    orderItemId: item.id,
    kind: 'product',
    type: item.name,
    typeMr: item.nameMr,
    qtyLabel: `${item.qty} ${item.unit === 'piece' ? 'pcs' : item.unit}`,
    recipeKey: null,
    lineItems: [{ code: item.name, qty: item.qty, unit: item.unit, amount }],
    ingredientsSubtotal: amount,
    makingCharge: 0,
    total: amount,
    productId: item.productId,
    productQty: item.qty,
    packs: item.packs || [],
  };
}

export default function App() {
  const { t } = useLanguage();
  const reduceMotion = useReducedMotion();
  const [location, setLocation] = useState(getStoredLocation);
  useEffect(() => {
    preloadBill();
    sendPendingPackSales();
  }, []);
  // 'billing', 'shopAdmin' or 'batches'. Switching sections keeps any bill in progress,
  // since all billing state lives here rather than in the step components.
  const [view, setView] = useState(initialView);

  useEffect(() => {
    if (viewFromUrl()) window.history.replaceState(null, '', '/');
  }, []);
  const [step, setStep] = useState('start');
  const [customer, setCustomer] = useState(() => emptyCustomer(location));
  const [orderItems, setOrderItems] = useState([]);
  // Which tab the first step shows: 'custom' masala or 'readymade' products.
  const [orderMode, setOrderMode] = useState('custom');
  // True when the order started as ready-made products: the customer details
  // screen is skipped right after "choose" and shown just before the final
  // bill instead, once goToNextProforma runs out of custom items to detail.
  const [customerAtEnd, setCustomerAtEnd] = useState(false);
  // Per custom-masala item id: the priced bill from its proforma, and the raw
  // edits behind it, so "Change" on the final bill reopens it as it was left.
  const [proformaBills, setProformaBills] = useState({});
  const [proformaEdits, setProformaEdits] = useState({});
  // Per custom-masala item id: what the customer asked for in step 2.
  const [masalaDetails, setMasalaDetails] = useState({});
  const [editingId, setEditingId] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [bills, setBills] = useState([]);
  // Starts as the bundled file (synchronous, so the Order step never blocks)
  // and swaps to Supabase's live pricing as soon as that fetch resolves --
  // if it never resolves (offline, misconfigured), billing just keeps using
  // whatever shipped in the last deploy, same as before this feature existed.
  const [pricingConfig, setPricingConfig] = useState(staticPricingConfig);
  const [pricingLoaded, setPricingLoaded] = useState(false);
  // An "Order again" handed over from the Customers page, applied once this
  // shop's live pricing is in so custom masala maps onto today's recipes.
  const [pendingReorder, setPendingReorder] = useState(readReorder);
  const [reorderInfo, setReorderInfo] = useState(null);

  // Re-fetch on the way back from Shop Admin too, so a price just changed
  // there is used on the very next bill.
  useEffect(() => {
    if (!location || view !== 'billing') return;
    let cancelled = false;
    fetchPricingConfig(location.id).then((cfg) => {
      if (cancelled) return;
      setPricingConfig(cfg);
      setPricingLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [location, view]);

  useEffect(() => {
    if (!pendingReorder || !location || !pricingLoaded) return;
    let cancelled = false;
    clearReorder();
    resolveReorder(pendingReorder, { locationId: location.id, pricingConfig }).then(({ items, skipped }) => {
      if (cancelled) return;
      setCustomer({ ...emptyCustomer(location), ...pendingReorder.customer });
      setOrderItems(items);
      setOrderMode(items.some((i) => i.kind === 'custom') ? 'custom' : 'readymade');
      setCustomerAtEnd(false);
      setProformaBills({});
      setProformaEdits({});
      setMasalaDetails({});
      setBills([]);
      setReorderInfo({ fromDate: pendingReorder.fromDate, skipped });
      setView('billing');
      setStep('order');
      setPendingReorder(null);
    });
    return () => {
      cancelled = true;
    };
  }, [pendingReorder, location, pricingLoaded, pricingConfig]);

  // Only the start screen has nothing to lose to a reload.
  useAutoUpdate(view === 'billing' && step === 'start' && !pendingReorder);

  function handleStartOver() {
    setStep('start');
    setCustomer(emptyCustomer(location));
    setOrderItems([]);
    setCustomerAtEnd(false);
    setProformaBills({});
    setProformaEdits({});
    setMasalaDetails({});
    setEditingId(null);
    setBills([]);
    setReorderInfo(null);
  }

  // Logging out also drops any bill in progress, so whoever signs in next
  // never sees the previous person's customer or cart.
  function handleLogOut() {
    clearStoredLocation();
    handleStartOver();
    setView('billing');
    setLocation(null);
  }

  // Opens the details (step 2) for the next custom masala that doesn't have
  // a proforma yet, or the final bill once they all do.
  function goToNextProforma(saved = proformaBills) {
    const next = orderItems.find((i) => i.kind === 'custom' && !saved[i.id]);
    if (next) {
      setEditingId(next.id);
      setStep('details');
      return;
    }
    setStep(customerAtEnd ? 'customer' : 'review');
  }

  function handleDetailsSaved(details) {
    setMasalaDetails({ ...masalaDetails, [editingId]: details });
    setStep('proforma');
  }

  function handleProformaSaved(bill, edits) {
    const saved = { ...proformaBills, [editingId]: bill };
    setProformaBills(saved);
    setProformaEdits({ ...proformaEdits, [editingId]: edits });
    goToNextProforma(saved);
  }

  function handleEditItem(id) {
    setEditingId(id);
    setStep('proforma');
  }

  // Only here is the bill saved -- once confirmed, from the final bill
  // screen, it's final.
  async function handleConfirmOrder() {
    setConfirming(true);
    const finalBills = orderItems.map((item) =>
      item.kind === 'product'
        ? synthesizeProductBill(item)
        : { ...proformaBills[item.id], details: masalaDetails[item.id] ?? null }
    );
    // A manual shipping charge (online orders, FinalBill.jsx) is its own
    // bill row -- same one-row-per-bill schema as everything else -- so it
    // gets its own line on the shared bill instead of being folded into
    // another item's price, and flows into every total/ledger figure below
    // that already sums `finalBills`/`bill.total`.
    const shippingCharge = Number(customer.shippingCharge) || 0;
    if (shippingCharge > 0) {
      finalBills.push({
        orderItemId: 'shipping',
        kind: 'shipping',
        type: null,
        qtyLabel: null,
        recipeKey: null,
        lineItems: [],
        ingredientsSubtotal: null,
        makingCharge: null,
        total: shippingCharge,
        details: null,
      });
    }
    const logged = await logOrderToSupabase(customer, finalBills, location);
    if (INVENTORY_ENABLED) {
      const productLines = finalBills
        .filter((b) => b.kind === 'product')
        .map((b) => ({ productId: b.productId, qty: b.productQty }));
      decrementStock(location?.id, productLines);
    }
    recordPackSales(
      location?.id,
      finalBills.flatMap((b, i) => (b.packs || []).map((p) => ({ code: p.code, billId: logged[i]?.id })))
    );
    // "Credit" is a payment method, not just a note -- the customer now
    // owes this bill's total, so it goes straight into their khata balance
    // instead of the shop having to remember to log it separately.
    const invoiceLabel = logged.find((b) => b?.orderNo)?.orderNo || logged.find((b) => b?.billNo)?.billNo;
    if (customer.paymentMethod === 'credit') {
      addLedgerEntry({
        phone: customer.phone,
        customerName: customer.name,
        locationId: location?.id,
        entryType: 'charge',
        amount: finalBills.reduce((sum, b) => sum + b.total, 0),
        note: invoiceLabel ? `${t('billNoLabel')} ${invoiceLabel}` : null,
      });
    }
    // Part payment (docs/supabase-setup.md §17c): whatever wasn't paid now
    // goes straight onto the customer's existing khata balance, same as a
    // full credit sale above -- just for the remainder instead of the
    // whole total.
    const grandTotal = finalBills.reduce((sum, b) => sum + b.total, 0);
    if (customer.paidAmount != null && customer.paidAmount < grandTotal) {
      addLedgerEntry({
        phone: customer.phone,
        customerName: customer.name,
        locationId: location?.id,
        entryType: 'charge',
        amount: grandTotal - customer.paidAmount,
        note: invoiceLabel ? t('partPaymentNote').replace('{billNo}', invoiceLabel) : t('partPaymentNoteNoBillNo'),
      });
    }
    setBills(
      finalBills.map((b, i) => ({
        ...b,
        id: logged[i]?.id ?? null,
        billNo: logged[i]?.billNo ?? null,
        orderNo: logged[i]?.orderNo ?? null,
      }))
    );
    setConfirming(false);
    setStep('share');
  }

  if (!location) {
    return <LocationLogin onLoggedIn={setLocation} />;
  }

  const stepLabelKeys = customerAtEnd ? LATE_CUSTOMER_STEP_KEYS : EARLY_CUSTOMER_STEP_KEYS;
  const screenStepIndex = stepLabelKeys.indexOf(STEP_KEY_FOR_SCREEN[step]);
  const screenSteps = screenStepIndex === -1 ? [] : [screenStepIndex];
  const customItems = orderItems.filter((i) => i.kind === 'custom');
  const editingItem = step === 'proforma' || step === 'details' ? orderItems.find((i) => i.id === editingId) : null;

  const sections = [
    {
      label: t('navCounter'),
      items: [
        {
          label: t('generateNewBill'),
          icon: ShoppingCart01,
          current: view === 'billing',
          onClick: () => setView('billing'),
        },
        { label: t('customersNavLink'), icon: Users01, href: '/customers' },
        { label: t('ordersNavLink'), icon: ReceiptCheck, href: '/orders' },
      ],
    },
    {
      label: t('navShop'),
      items: [
        {
          label: t('shopAdminLink'),
          icon: Lock01,
          current: view === 'shopAdmin',
          onClick: () => setView('shopAdmin'),
        },
        {
          label: t('batchesNavLink'),
          icon: QrCode01,
          current: view === 'batches',
          onClick: () => setView('batches'),
        },
      ],
    },
  ];

  const footer = <ShopSidebarFooter location={location} onLogOut={handleLogOut} />;

  return (
    <AppShell sections={sections} subtitle={t('tagline')} footer={footer}>
      {view === 'shopAdmin' && <ShopAdminPanel key={location.id} location={location} />}

      {view === 'batches' && (
        <>
          <PageHeader title={t('batchesTitle')} description={t('batchesPageHint')} />
          <div className="px-4 pt-6 pb-12 lg:px-8">
            <Batches key={location.id} locationId={location.id} />
          </div>
        </>
      )}

      {view === 'billing' && step !== 'start' && (
        <nav aria-label={t('billingStepsLabel')} className="px-4 pt-6 lg:px-8">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-2">
            {stepLabelKeys.map((labelKey, i) => {
              const active = screenSteps.includes(i);
              const done = i < Math.min(...screenSteps);
              return (
                <li key={labelKey} className="flex items-center gap-2">
                  <span
                    className={cx(
                      'flex size-7 items-center justify-center rounded-full text-sm font-bold',
                      active && 'bg-brand-solid text-white shadow-sm',
                      done && 'bg-brand-secondary text-brand-secondary',
                      !active && !done && 'bg-secondary text-quaternary ring-1 ring-secondary ring-inset'
                    )}
                  >
                    {done ? <Check className="size-4" /> : i + 1}
                  </span>
                  <span
                    className={cx(
                      'text-sm font-semibold',
                      active ? 'text-primary' : 'hidden text-tertiary md:inline'
                    )}
                  >
                    {t(labelKey)}
                  </span>
                  {i < stepLabelKeys.length - 1 && <span className="mx-1 h-px w-4 bg-border-secondary sm:w-8" />}
                </li>
              );
            })}
          </ol>
        </nav>
      )}

      {view === 'billing' && (
        <motion.div
          key={step === 'proforma' || step === 'details' ? `${step}-${editingId}` : step}
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
          className="pb-12"
        >
          {step === 'start' && (
            <>
              <PageHeader title={location.name} description={t('startScreenHint')} />
              <div className="flex flex-col gap-5 px-4 pt-8 lg:px-8">
                <button
                  type="button"
                  onClick={() => setStep('choose')}
                  className="group relative flex w-full items-center justify-between gap-5 overflow-hidden rounded-xl bg-brand-solid px-6 py-7 text-left shadow-md transition duration-150 ease-linear hover:bg-brand-solid_hover"
                >
                  <div
                    className="pointer-events-none absolute inset-y-0 right-0 w-40 bg-cover bg-center opacity-25 [mask-image:linear-gradient(to_left,black,transparent)]"
                    style={{ backgroundImage: "url('/products/5745.jpg')" }}
                  />
                  <div className="relative flex items-center gap-5">
                    <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white ring-1 ring-white/25">
                      <ShoppingCart01 className="size-6" />
                    </span>
                    <div className="flex flex-col gap-1">
                      <p className="text-xl font-bold text-white">{t('generateNewBill')}</p>
                      <p className="max-w-md text-sm text-white/80">{t('startScreenDetail')}</p>
                    </div>
                  </div>
                  <span className="relative flex size-14 shrink-0 items-center justify-center rounded-full bg-white text-fg-brand-primary transition-transform duration-150 ease-linear group-hover:translate-x-1">
                    <ArrowRight className="size-5" />
                  </span>
                </button>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setView('shopAdmin')}
                    className="group flex w-full items-center gap-3 rounded-xl bg-primary px-5 py-3.5 text-left shadow-xs ring-1 ring-secondary ring-inset transition duration-150 ease-linear hover:bg-secondary"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-fg-brand-primary ring-1 ring-secondary ring-inset">
                      <Lock01 className="size-4.5" />
                    </span>
                    <div className="flex min-w-0 flex-col">
                      <p className="text-sm font-semibold text-primary">{t('shopAdminLink')}</p>
                      <p className="truncate text-xs text-tertiary">{t('shopAdminLoginHint')}</p>
                    </div>
                    <ArrowRight className="ml-auto size-4 shrink-0 text-fg-quaternary transition-transform duration-150 ease-linear group-hover:translate-x-1" />
                  </button>

                  <a
                    href="/customers"
                    className="group flex w-full items-center gap-3 rounded-xl bg-primary px-5 py-3.5 text-left shadow-xs ring-1 ring-secondary ring-inset transition duration-150 ease-linear hover:bg-secondary"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-fg-brand-primary ring-1 ring-secondary ring-inset">
                      <Users01 className="size-4.5" />
                    </span>
                    <div className="flex min-w-0 flex-col">
                      <p className="text-sm font-semibold text-primary">{t('customersNavLink')}</p>
                      <p className="truncate text-xs text-tertiary">{t('customersCardHint')}</p>
                    </div>
                    <ArrowRight className="ml-auto size-4 shrink-0 text-fg-quaternary transition-transform duration-150 ease-linear group-hover:translate-x-1" />
                  </a>
                </div>
              </div>
            </>
          )}

          {step === 'choose' && (
            <OrderTypeChoice
              onChoose={(mode) => {
                setOrderMode(mode);
                setCustomerAtEnd(mode === 'readymade');
                setStep(mode === 'readymade' ? 'order' : 'customer');
              }}
              onBack={() => setStep('start')}
            />
          )}

          {step === 'customer' && (
            <CustomerDetails
              customer={customer}
              onChange={setCustomer}
              onBack={() => setStep(customerAtEnd ? 'order' : 'choose')}
              onNext={() => setStep(customerAtEnd ? 'review' : 'order')}
            />
          )}

          {step === 'order' && (
            <OrderBuilder
              orderItems={orderItems}
              onChange={setOrderItems}
              onBack={() => setStep(customerAtEnd ? 'choose' : 'customer')}
              onNext={() => goToNextProforma()}
              mode={orderMode}
              onModeChange={setOrderMode}
              pricingConfig={pricingConfig}
              locationId={location.id}
              customer={customer}
              reorderInfo={reorderInfo}
            />
          )}

          {editingItem && step === 'details' && (
            <MasalaDetails
              key={editingItem.id}
              orderItem={editingItem}
              itemNumber={customItems.indexOf(editingItem) + 1}
              itemCount={customItems.length}
              initialDetails={masalaDetails[editingItem.id]}
              onNext={handleDetailsSaved}
              onBack={() => setStep(proformaBills[editingItem.id] ? 'proforma' : 'order')}
              pricingConfig={pricingConfig}
            />
          )}

          {editingItem && step === 'proforma' && (
            <BillGenerator
              key={editingItem.id}
              orderItem={editingItem}
              itemNumber={customItems.indexOf(editingItem) + 1}
              itemCount={customItems.length}
              isLast={!customItems.some((i) => i.id !== editingItem.id && !proformaBills[i.id])}
              initialEdits={proformaEdits[editingItem.id]}
              details={masalaDetails[editingItem.id]}
              onConfirm={handleProformaSaved}
              onBack={() => setStep('details')}
              pricingConfig={pricingConfig}
            />
          )}

          {step === 'review' && (
            <FinalBill
              orderItems={orderItems}
              proformaBills={proformaBills}
              masalaDetails={masalaDetails}
              onChange={setOrderItems}
              onEditItem={handleEditItem}
              onBack={() => setStep(customerAtEnd ? 'customer' : 'order')}
              onNext={handleConfirmOrder}
              isSubmitting={confirming}
              pricingConfig={pricingConfig}
              locationId={location.id}
              customer={customer}
              onCustomerChange={setCustomer}
            />
          )}

          {step === 'share' && (
            <ShareOutput
              customer={customer}
              bills={bills}
              onStartOver={handleStartOver}
              pricingConfig={pricingConfig}
              location={location}
            />
          )}
        </motion.div>
      )}
    </AppShell>
  );
}
