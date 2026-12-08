import { supabase } from './supabaseClient.js';
import { hasDetails } from './masalaDetails.js';

// Supabase calls never block or throw into the UI -- if it isn't configured,
// the insert fails, or it's just slow, billing itself still works and we log
// to the console instead. This timeout guards the one await in the flow
// (logOrderToSupabase, which the operator waits on before reaching Share) so
// a flaky connection can't leave them stuck on the confirm button.
const SUPABASE_TIMEOUT_MS = 4000;

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve({ data: null, error: new Error('timed out') }), ms)),
  ]);
}

/**
 * Logs a completed order to Supabase -- one row per bill in `bills`, with its
 * full ingredient breakdown nested as JSON in `line_items`. Returns the
 * inserted rows' id/bill_no in the same order as `bills`, or null entries if
 * logging wasn't possible (not configured, failed, or timed out) -- the bill
 * number is then just not shown rather than blocking anything.
 *
 * `location` is the shop logged in on this device ({ id, name }, or null if
 * not configured yet) -- its name is written to the legacy `store` column so
 * existing channel-breakdown analytics keeps working, and its id to the new
 * `location_id` column for precise per-shop joins and stock tracking.
 */
export async function logOrderToSupabase(customer, bills, location) {
  if (!supabase) {
    console.warn('Supabase is not configured -- skipping order logging.');
    return bills.map(() => null);
  }

  // One order-wide bill code (LBG-001, ...), not one per line item -- see
  // docs/supabase-setup.md §17b. Only shops with a `code` set get one;
  // others just keep the old numeric bill_no until theirs is set.
  let orderNo = null;
  if (location?.code) {
    try {
      const { data, error } = await withTimeout(
        supabase.rpc('next_order_no', { p_location_id: location.id, p_code: location.code }),
        SUPABASE_TIMEOUT_MS
      );
      if (error) console.error('Failed to generate order number', error);
      else orderNo = data ?? null;
    } catch (err) {
      console.error('Failed to generate order number', err);
    }
  }

  const billRows = bills.map((bill) => ({
    order_date: customer.date,
    customer_name: customer.name,
    phone: customer.phone,
    area: customer.area,
    poc_name: customer.pocName,
    billing_mode: customer.billingMode,
    payment_method: customer.paymentMethod ?? null,
    store: location?.name ?? null,
    location_id: location?.id ?? null,
    kind: bill.kind || 'custom',
    product_id: bill.productId ?? null,
    masala_type: bill.kind === 'product' ? null : bill.type,
    quantity_kg: bill.kind === 'product' ? null : bill.qtyLabel,
    ingredients_subtotal: bill.ingredientsSubtotal,
    making_charge: bill.makingCharge,
    total: bill.total,
    line_items: bill.lineItems.map((line) => ({
      code: line.code,
      qty: line.qty,
      unit: line.unit,
      amount: line.amount,
    })),
    // Only sent when there is something to save, so orders without step 2
    // details work even before the `details` column exists.
    ...(hasDetails(bill.details) ? { details: bill.details } : {}),
    ...(orderNo ? { order_no: orderNo } : {}),
    // Part payment (docs/supabase-setup.md §17c): null/omitted means "paid
    // in full", same as before this feature existed.
    ...(customer.paidAmount != null ? { paid_amount: customer.paidAmount } : {}),
  }));

  const insert = (rows) =>
    withTimeout(supabase.from('bills').insert(rows).select('id, bill_no, order_no'), SUPABASE_TIMEOUT_MS);

  // Columns added after the original `bills` table -- if a migration for
  // one hasn't been run yet, strip just that column and retry rather than
  // losing the whole order over it. Checked in sequence so both can be
  // missing at once (e.g. a fresh install that's only run some of
  // docs/supabase-setup.md) without needing a retry per combination.
  const OPTIONAL_COLUMNS = [
    ['details', 'docs/supabase-setup.md §11'],
    ['payment_method', 'docs/supabase-setup.md §13'],
    ['order_no', 'docs/supabase-setup.md §17b'],
    ['paid_amount', 'docs/supabase-setup.md §17c'],
  ];

  try {
    let rows = billRows;
    let { data, error } = await insert(rows);
    for (const [column, doc] of OPTIONAL_COLUMNS) {
      if (error && new RegExp(column).test(error.message || '') && rows.some((row) => column in row)) {
        console.error(`Bill ${column} not saved -- add the \`${column}\` column (${doc})`, error);
        rows = rows.map((row) => {
          const { [column]: _omit, ...rest } = row;
          return rest;
        });
        ({ data, error } = await insert(rows));
      }
    }
    if (error || !data) {
      console.error('Failed to log order to Supabase', error);
      return bills.map(() => null);
    }
    return data.map((row) => ({ id: row.id, billNo: row.bill_no, orderNo: row.order_no ?? null }));
  } catch (err) {
    console.error('Failed to log order to Supabase', err);
    return bills.map(() => null);
  }
}

/**
 * Best-effort update of the shop's notes ("less chilli", etc.) on already
 * logged bill rows -- fire-and-forget, same resilience rules as above. Every
 * row from one order gets the same notes, same as the customer fields that
 * are already duplicated per bill row in this one-row-per-bill schema.
 */
export async function updateBillNotes(billIds, notes) {
  if (!supabase || billIds.length === 0) return;
  try {
    const { error } = await supabase.from('bills').update({ notes }).in('id', billIds);
    if (error) {
      console.error('Failed to save bill notes to Supabase', error);
    }
  } catch (err) {
    console.error('Failed to save bill notes to Supabase', err);
  }
}

/**
 * Flips the UPI QR's "Mark as paid" button (see ShareOutput.jsx / §14) --
 * there's no payment gateway here to confirm this automatically, so it's
 * the operator's own confirmation (seeing the payment land in their UPI
 * app) being recorded. Best-effort, same resilience rule as everything else
 * here: a failure (including the `paid` column not existing yet) just means
 * the tick doesn't stick, never that the bill itself is at risk.
 */
export async function markBillsPaid(billIds) {
  if (!supabase || billIds.length === 0) return { error: null };
  try {
    const { error } = await supabase.from('bills').update({ paid: true }).in('id', billIds);
    if (error) console.error('Failed to mark bill paid in Supabase', error);
    return { error };
  } catch (err) {
    console.error('Failed to mark bill paid in Supabase', err);
    return { error: err };
  }
}

/**
 * Soft delete (docs/supabase-setup.md §17a) -- every list/aggregate read of
 * `bills` filters out `deleted_at is not null`, so this just hides the rows
 * rather than removing them; `restoreRows` undoes it. Used both for "delete
 * this order" (every row sharing one order's id set) and "delete this
 * customer" (every row for a phone, see `deleteCustomerBills` below).
 */
export async function deleteOrderRows(billIds) {
  if (!supabase || billIds.length === 0) return { error: null };
  try {
    const { error } = await supabase
      .from('bills')
      .update({ deleted_at: new Date().toISOString() })
      .in('id', billIds);
    if (error) console.error('Failed to delete order in Supabase', error);
    return { error };
  } catch (err) {
    console.error('Failed to delete order in Supabase', err);
    return { error: err };
  }
}

export async function restoreRows(billIds) {
  if (!supabase || billIds.length === 0) return { error: null };
  try {
    const { error } = await supabase.from('bills').update({ deleted_at: null }).in('id', billIds);
    if (error) console.error('Failed to restore order in Supabase', error);
    return { error };
  } catch (err) {
    console.error('Failed to restore order in Supabase', err);
    return { error: err };
  }
}

/**
 * Deleting "a customer" soft-deletes their bill rows -- every shop's when
 * `locationId` is omitted (master `/admin`, full access), or just one
 * shop's own rows for that phone when scoped (Shop Admin -- leaves that
 * customer's history at other shops untouched).
 */
export async function deleteCustomerBills(phone, { locationId } = {}) {
  if (!supabase || !phone) return { error: null };
  try {
    let query = supabase.from('bills').update({ deleted_at: new Date().toISOString() }).eq('phone', phone);
    if (locationId) query = query.eq('location_id', locationId);
    const { error } = await query;
    if (error) console.error('Failed to delete customer in Supabase', error);
    return { error };
  } catch (err) {
    console.error('Failed to delete customer in Supabase', err);
    return { error: err };
  }
}

// Mirrors deleteCustomerBills, for the master admin's undo.
export async function restoreCustomerBills(phone, { locationId } = {}) {
  if (!supabase || !phone) return { error: null };
  try {
    let query = supabase.from('bills').update({ deleted_at: null }).eq('phone', phone);
    if (locationId) query = query.eq('location_id', locationId);
    const { error } = await query;
    if (error) console.error('Failed to restore customer in Supabase', error);
    return { error };
  } catch (err) {
    console.error('Failed to restore customer in Supabase', err);
    return { error: err };
  }
}
