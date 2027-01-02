import { supabase } from './supabaseClient.js';
import { getProductsByIds, lookupProductByBarcode } from './productLookup.js';
import { isPackCode, normalizePackCode } from './packLabels.js';

// Batches of labelled packs -- see docs/supabase-setup.md §19. Every pack has
// its own code, so a sale is recorded against one exact pack.

const PAGE = 1000; // Supabase returns at most this many rows per request.

// Before §19 has been run the tables simply aren't there.
const isNotSetUp = (error) => ['42P01', 'PGRST205', 'PGRST202'].includes(error?.code);

async function fetchAll(buildQuery) {
  const rows = [];
  for (;;) {
    const { data, error } = await buildQuery().range(rows.length, rows.length + PAGE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

/**
 * What a scanned or typed code stands for:
 * - `{ status: 'product', product }` -- a product's own barcode
 * - `{ status: 'pack', product, pack, otherShop }` -- one labelled pack
 * - `{ status: 'sold' | 'cancelled' | 'inactive' | 'unknown' | 'failed' }`
 */
export async function resolveScan(rawCode, locationId) {
  const code = String(rawCode).trim();
  if (!isPackCode(code)) {
    const product = await lookupProductByBarcode(code, locationId);
    return product ? { status: 'product', product } : { status: 'unknown' };
  }
  if (!supabase) return { status: 'unknown' };
  try {
    const { data: pack, error } = await supabase
      .from('batch_pack_status')
      .select('*')
      .eq('code', normalizePackCode(code))
      .maybeSingle();
    if (error) {
      if (isNotSetUp(error)) return { status: 'unknown' };
      throw error;
    }
    if (!pack) return { status: 'unknown' };
    if (pack.cancelled) return { status: 'cancelled' };
    if (pack.sold) return { status: 'sold', billNo: pack.order_no || pack.bill_no };
    const [product] = await getProductsByIds([pack.product_id], locationId);
    // A pack size in kg means nothing once the product is sold per piece.
    if (!product || product.unit !== pack.unit) return { status: 'inactive' };
    return {
      status: 'pack',
      product,
      pack: { code: pack.code, size: Number(pack.pack_size) },
      otherShop: pack.location_id !== locationId,
    };
  } catch (err) {
    console.error('Pack lookup failed', err);
    return { status: 'failed' };
  }
}

// Sales that couldn't be recorded (shop offline) wait here and are sent again
// later, so a dropped connection doesn't leave sold packs showing as unsold.
const QUEUE_KEY = 'shindraj_unsent_pack_sales';

function readQueue() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY)) || [];
  } catch {
    return [];
  }
}

function writeQueue(entries) {
  try {
    if (entries.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(entries));
    else localStorage.removeItem(QUEUE_KEY);
  } catch {
    // localStorage unavailable -- nothing to retry from.
  }
}

export async function sendPendingPackSales() {
  if (!supabase) return;
  for (const entry of readQueue()) {
    try {
      const { error } = await supabase.rpc('sell_batch_packs', {
        p_location_id: entry.locationId,
        p_sales: entry.sales,
      });
      if (error) throw error;
    } catch (err) {
      console.error('Pack sale not recorded yet, will retry', err);
      return;
    }
    // Re-read: another sale may have been queued while this one was sending.
    writeQueue(readQueue().filter((e) => e.id !== entry.id));
  }
}

/** Marks scanned packs as sold. `sales` is [{ code, billId }]. */
export async function recordPackSales(locationId, sales) {
  if (!supabase || sales.length === 0) return;
  const soldAt = new Date().toISOString();
  writeQueue([
    ...readQueue(),
    {
      id: crypto.randomUUID(),
      locationId: locationId ?? null,
      sales: sales.map((s) => ({ code: s.code, bill_id: s.billId ?? null, sold_at: soldAt })),
    },
  ]);
  await sendPendingPackSales();
}

/** Every batch with its sold count, newest first; one shop's when given. */
export async function listBatches(locationId) {
  try {
    const batches = await fetchAll(() => {
      const query = supabase.from('product_batch_summary').select('*').order('created_at', { ascending: false });
      return locationId ? query.eq('location_id', locationId) : query;
    });
    return { batches: batches.map((b) => ({ ...b, pack_size: Number(b.pack_size) })) };
  } catch (error) {
    if (!isNotSetUp(error)) console.error('Failed to load batches', error);
    return { error: isNotSetUp(error) ? 'not_set_up' : 'failed' };
  }
}

export async function listBatchPacks(batchId) {
  const { data, error } = await supabase.from('batch_pack_status').select('*').eq('batch_id', batchId).order('serial');
  if (error) console.error('Failed to load packs', error);
  return error ? null : data;
}

export async function createBatch({ productId, locationId, packSize, quantity, madeOn }) {
  const { data, error } = await supabase.rpc('create_product_batch', {
    p_product_id: productId,
    p_location_id: locationId,
    p_pack_size: packSize,
    p_quantity: quantity,
    p_made_on: madeOn,
  });
  if (error) console.error('Failed to create batch', error);
  return error ? null : data;
}

/** False when it couldn't be cancelled, e.g. a pack was sold meanwhile. */
export async function cancelBatch(batchId) {
  const { data, error } = await supabase.rpc('cancel_product_batch', { p_batch_id: batchId });
  if (error) console.error('Failed to cancel batch', error);
  return !error && data === true;
}
