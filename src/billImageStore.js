import { supabase } from './supabaseClient.js';
import { SHOP_ORIGIN } from './siteConfig.js';

const BUCKET = 'bill-images';
const UPLOAD_TIMEOUT_MS = 5000;

/**
 * Puts the bill image online (docs/supabase-setup.md §18) and returns the link
 * to send the customer, or null if that wasn't possible -- not set up, offline,
 * or too slow. Never throws: the bill can always be shared without a link.
 *
 * The random name is what keeps a bill private: anyone with the link can open
 * it, but the links can't be guessed or listed.
 */
export async function uploadBillImage(blob) {
  if (!supabase) return null;
  let timer;
  try {
    const name = `${crypto.randomUUID()}.png`;
    const { error } = await Promise.race([
      supabase.storage.from(BUCKET).upload(name, blob, { contentType: 'image/png' }),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ error: new Error('timed out') }), UPLOAD_TIMEOUT_MS);
      }),
    ]);
    if (error) {
      console.error('Bill image not put online -- see docs/supabase-setup.md §18', error);
      return null;
    }
    // vercel.json forwards /b/* to the bucket, so customers see the shop's own address.
    return `${SHOP_ORIGIN}/b/${name}`;
  } catch (err) {
    console.error('Bill image not put online', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
