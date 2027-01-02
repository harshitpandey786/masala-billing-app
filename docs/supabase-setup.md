# Supabase setup

The billing app has no backend, so it writes completed orders straight to
Supabase from the browser using the public "anon" key.

The app now also ships an **owner dashboard** (`/admin`) that searches past
orders, which needs that same anon key to be able to *read* rows too (see
[§6](#6-enable-the-owner-search-dashboard-admin)). Once that's turned on,
the read access applies to anyone who has the anon key -- which is anyone
who opens the app, since it ships in the browser JS. The `/admin` password
only gates the dashboard's UI; it is not a substitute for real row security.
Treat it as a deterrent against casual snooping, not as protecting the data
from someone who goes looking for the key in the network tab.

## 1. Create a Supabase project

1. Go to [supabase.com](https://supabase.com) and sign in / create an account.
2. **New project** — pick an org, name it (e.g. "shindraj-billing"), set a
   database password (save it somewhere, you won't need it for this setup but
   Supabase requires one), pick a region close to your users.
3. In the **Security** section of the create-project form:
   - **Enable Data API**: keep checked (required -- this is what `supabase-js`
     talks to).
   - **Automatically expose new tables**: uncheck it. The SQL below grants
     access to just the `bills` table explicitly, which is safer than every
     future table being auto-exposed to the public API.
   - **Enable automatic RLS**: leave unchecked -- the SQL below enables RLS on
     the `bills` table explicitly.
4. Create the project and wait for provisioning (~2 minutes).

## 2. Create the `bills` table

One row per confirmed bill (customer + order summary), with its full
ingredient breakdown (code, quantity, unit, amount) nested as JSON in the
`line_items` column -- so the table stays one-row-per-bill and easy to scan
in the Table Editor, while still capturing every ingredient on the bill.

(An earlier version of this used a second `bill_line_items` table with one
row per ingredient. That's a more "correct" relational design for
aggregating across bills in SQL, but it's harder to browse directly --
JSON-per-bill won this tradeoff for how this data actually gets used.)

1. In the project, open the **SQL Editor** (left sidebar).
2. Paste and run this:

```sql
create table public.bills (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_date date not null,
  customer_name text not null,
  phone text not null,
  area text,
  poc_name text,
  billing_mode text,
  store text,
  masala_type text,
  quantity_kg text,
  ingredients_subtotal numeric,
  making_charge numeric,
  total numeric,
  line_items jsonb
);

alter table public.bills enable row level security;

create policy "Allow anonymous inserts"
  on public.bills
  for insert
  to anon
  with check (true);

-- Needed because "Automatically expose new tables" is off: RLS policies
-- control which rows are visible/writable, but the anon role still needs
-- this base grant before it can touch the table via the API at all.
grant usage on schema public to anon;
grant insert on public.bills to anon;
```

This creates one row per confirmed bill (so a 2-item order writes 2 rows).
The RLS policy only allows inserting new rows via the public key -- reading
the data back requires logging into the Supabase dashboard directly.

### If you already ran the older two-table version

Run this instead to migrate in place (keeps existing rows, just reshapes
the schema):

```sql
alter table public.bills add column line_items jsonb;
alter table public.bills alter column id set default gen_random_uuid();
drop table public.bill_line_items;

-- Optional: clean up test rows created while verifying the connection
delete from public.bills where customer_name in (
  'Test Customer', 'App Flow Test', 'Direct Client Test',
  'Network Verify Test', 'Fetch Intercept Test'
);
```

## 3. Get the API credentials

1. **Project Settings → API** (left sidebar, gear icon).
2. Copy the **Project URL** and the **anon / public** key (not the
   `service_role` key -- that one must never go in client-side code).

## 4. Wire the credentials into the app

Set two environment variables:

- **Local dev**: create `.env.local` in the project root (gitignored) with:
  ```
  VITE_SUPABASE_URL=<project URL>
  VITE_SUPABASE_ANON_KEY=<anon key>
  VITE_ADMIN_PASSWORD=<pick a password for the /admin dashboard>
  ```
  then restart `npm run dev`.
- **Vercel**: Project → Settings → Environment Variables → add
  `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_ADMIN_PASSWORD` →
  redeploy.

`VITE_ADMIN_PASSWORD` gates the `/admin` search dashboard (see §6). Like the
other `VITE_`-prefixed variables it ends up in the shipped JS, so pick
something that keeps out casual lookers rather than something you'd reuse
anywhere sensitive.

Until both are set, the app runs exactly as before and just skips the
Supabase write silently (check the browser console for a one-line warning).

## 5. Add export-friendly views (for sharing data with the client)

The `bills` table itself is right for the app (fast inserts, flexible JSON),
but exporting it straight to CSV dumps `line_items` as a raw JSON string in
each cell -- unreadable in Excel/Sheets. These two read-only views present
the same data flattened out, so exporting one of them to CSV just works.

Run this once in the **SQL Editor**:

```sql
-- One row per bill, no JSON -- the quick export for customer/spend data.
create view public.bill_summaries as
select
  id,
  created_at,
  order_date,
  customer_name,
  phone,
  area,
  poc_name,
  billing_mode,
  store,
  masala_type,
  quantity_kg,
  ingredients_subtotal,
  making_charge,
  total
from public.bills
order by created_at desc;

-- One row per ingredient per bill, flattened out of line_items -- for
-- ingredient-level detail in a normal spreadsheet shape.
create view public.bill_ingredients as
select
  b.id as bill_id,
  b.order_date,
  b.customer_name,
  b.phone,
  b.masala_type,
  b.quantity_kg,
  item ->> 'code' as ingredient_code,
  (item ->> 'qty')::numeric as qty,
  item ->> 'unit' as unit,
  (item ->> 'amount')::numeric as amount
from public.bills b,
  jsonb_array_elements(b.line_items) as item
order by b.order_date desc, b.id;
```

These aren't granted to the `anon` role, so they're not reachable through
the app's public API -- only visible to whoever's logged into the Supabase
dashboard directly, same access level as the `bills` table itself.

## Viewing and sharing the logged data

Supabase dashboard → **Table Editor** → pick `bill_summaries` or
`bill_ingredients` from the table list on the left (views show up alongside
tables) → **Export data** (top right) → CSV. That's what to hand off to the
client on whatever cadence they need it.

If you want raw SQL instead (e.g. to filter to a date range first):

```sql
select * from public.bill_summaries where order_date >= '2026-07-01';
select * from public.bill_ingredients where ingredient_code = 'GTDC';
```

You can also connect a BI/marketing tool directly to the Postgres database
and point it at these views if the client wants something more automated
than manual CSV exports down the line.

## 6. Enable the owner search dashboard (`/admin`)

The app's `/admin` page lets the owner search every customer's order
history -- by name or phone, optionally filtered by date -- and see the
same line-item detail that's on each bill. It reads straight from the
`bills` table using the anon key, which today can only **insert**. Run this
once to also let it **read**:

```sql
create policy "Allow anonymous reads"
  on public.bills
  for select
  to anon
  using (true);

grant select on public.bills to anon;
```

Then set `VITE_ADMIN_PASSWORD` as described in §4. Opening `/admin` asks for
that password before showing anything; it's stored in the browser's session
storage (cleared when the tab closes) rather than persisted, so it has to be
re-entered each time the dashboard is opened fresh.

**Security note:** this SELECT policy makes every row in `bills` readable by
the anon key, which ships in the app's public JS bundle -- the `/admin`
password is a UI gate, not row-level security. Anyone who extracts the anon
key from the network tab can query the table directly regardless of the
password. That's an acceptable tradeoff for a small shop's internal tool,
but if the data ever needs real protection (hiding it from someone who goes
looking, not just from accidental stumbling), the fix is to move the search
behind a server endpoint that checks the password server-side and queries
with the `service_role` key instead -- ask for that upgrade if it becomes
necessary.

## 7. Bill numbers and special-instructions notes

Each bill gets an auto-incrementing `bill_no` (separate from the `id` UUID
primary key, which stays the real identity) and a free-text `notes` column
the operator can fill in on the Share screen (e.g. "less chilli") after a
bill is confirmed -- it's saved with a short debounce and baked into the
shared bill image. Run this once if upgrading an older `bills` table that
predates these columns:

```sql
alter table public.bills add column if not exists bill_no bigint generated by default as identity;
alter table public.bills add column if not exists notes text;
```

Notes are written *after* the insert (bill confirmation inserts the row
first, to get the bill number back; the notes field updates it a moment
later), which needs its own narrowly-scoped UPDATE grant -- anon still can't
touch prices, totals, or customer info, only this one column:

```sql
create policy "Allow anonymous notes updates"
  on public.bills
  for update
  to anon
  using (true)
  with check (true);

grant update (notes) on public.bills to anon;
```

**Gotcha:** after running a `GRANT`/`CREATE POLICY` statement, Supabase's API
layer (PostgREST) can take a moment to notice the new privilege and will
return `permission denied` (`42501`) until it does. If a fresh grant doesn't
seem to work immediately, run `NOTIFY pgrst, 'reload schema';` to force it.

## 8. Multi-shop login, barcoded products, and per-shop stock

> Stock counts are switched off in the app for now: see `INVENTORY_ENABLED` in
> `src/siteConfig.js`. `stock_levels` is still needed, since it also holds each
> shop's product prices.

Adds: a shop login per physical location (so every bill is tagged with the
shop that made it, with no manual picker), a barcode-scannable product
catalog for ready-made/loose items sold alongside custom masala, and
per-shop stock levels that decrement automatically when a scanned product
is billed.

Run this once in the **SQL Editor**:

```sql
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  login_username text not null unique,
  login_password text not null,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  barcode text not null unique,
  name_en text not null,
  name_mr text,
  category text not null default 'ready_made', -- 'ready_made' | 'loose'
  unit text not null default 'piece',           -- 'piece' | 'kg' | 'g'
  price numeric not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.stock_levels (
  product_id uuid not null references public.products(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  qty_on_hand numeric not null default 0,
  updated_at timestamptz not null default now(),
  primary key (product_id, location_id)
);

alter table public.bills add column if not exists location_id uuid references public.locations(id);
alter table public.bills add column if not exists kind text not null default 'custom';
alter table public.bills add column if not exists product_id uuid references public.products(id);

alter table public.locations enable row level security;
alter table public.products enable row level security;
alter table public.stock_levels enable row level security;

-- Logging in checks username+password against this table directly from the
-- browser (anon key) -- same tradeoff as the /admin password: this policy
-- gates nothing but the UI, not real row security.
create policy "Allow anonymous read" on public.locations for select to anon using (true);
create policy "Allow anonymous read/write" on public.products for all to anon using (true) with check (true);
create policy "Allow anonymous read/write" on public.stock_levels for all to anon using (true) with check (true);

grant usage on schema public to anon;
grant select on public.locations to anon;
grant select, insert, update on public.products to anon;
grant select, insert, update on public.stock_levels to anon;

-- Atomic stock decrement, called once per sold product line right after a
-- bill logs successfully. Floors at 0 instead of going negative.
create or replace function public.decrement_stock(p_product_id uuid, p_location_id uuid, p_qty numeric)
returns void language sql as $$
  insert into public.stock_levels (product_id, location_id, qty_on_hand)
  values (p_product_id, p_location_id, -p_qty)
  on conflict (product_id, location_id)
  do update set qty_on_hand = greatest(public.stock_levels.qty_on_hand - p_qty, 0),
                updated_at = now();
$$;

grant execute on function public.decrement_stock to anon;
```

Then open `/admin` → **Shops** section to create a username/password for each
physical shop, and **Products** to add ready-made/loose items (a barcode is
auto-generated if you leave it blank) and set starting stock per shop.

**Security note:** same as the rest of this file -- `login_password` is
compared as plain text from the browser with the anon key. That's an
acceptable tradeoff for gating a shop till, same level as the single
`VITE_ADMIN_PASSWORD` used for `/admin` -- not a substitute for real auth if
the data ever needs stronger protection.

## 9. Per-shop pricing, a shop-admin password, and per-shop product prices

This is the three-tier access redesign: `/admin` becomes the **owner/master**
dashboard (full access to every shop, never linked from the billing app), a
**Shop Admin** section inside each shop's billing app gives that shop password-gated access to **only its
own** masala pricing and **only its own** product prices, and the masala
pricing tables (`ingredients`, `masala_types`, `recipes`, `recipe_lines`,
`pricing_settings`), which were one shared list for the whole business, fork
into one independent copy per shop.

**Before running this:** these tables were created outside this doc (no
earlier section here documents their schema), so the columns below are
inferred from the app code (`AdminPricing.jsx`, `pricingData.js`) rather than
copied from an original `create table`. Open **Table Editor** first and
confirm `ingredients`/`masala_types`/`recipes`/`recipe_lines`/
`pricing_settings` actually have these columns before running the migration;
adjust the column list below if your project's schema differs. This also
forks data, so it's worth taking a Supabase backup (**Database → Backups**)
or exporting these 5 tables to CSV first.

The migration **renames** the old shared tables to `..._pre_multishop`
rather than dropping them, so nothing is destroyed even if a step fails
partway — only drop those backup tables yourself, by hand, once you've
confirmed every shop's pricing looks right in each shop's Shop Admin section and in `/admin`.

```sql
begin;

-- Preserve the current shared tables untouched, under a new name.
alter table public.ingredients rename to ingredients_pre_multishop;
alter table public.masala_types rename to masala_types_pre_multishop;
alter table public.recipes rename to recipes_pre_multishop;
alter table public.recipe_lines rename to recipe_lines_pre_multishop;
alter table public.pricing_settings rename to pricing_settings_pre_multishop;

-- Recreate each one scoped to a shop (location_id), one row per shop per item.
create table public.ingredients (
  location_id uuid not null references public.locations(id) on delete cascade,
  code text not null,
  name_en text,
  name_mr text,
  price_per_kg numeric,
  price_per_piece numeric,
  is_addon boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (location_id, code)
);

create table public.masala_types (
  location_id uuid not null references public.locations(id) on delete cascade,
  key text not null,
  label_en text not null,
  label_mr text,
  sort_order int not null default 0,
  primary key (location_id, key)
);

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations(id) on delete cascade,
  masala_type text not null,
  qty_label text not null,
  qty_value numeric not null,
  fixed_making_charge numeric,
  sort_order int not null default 0,
  foreign key (location_id, masala_type) references public.masala_types (location_id, key)
);

create table public.recipe_lines (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  ingredient_code text not null,
  unit text not null,
  default_qty numeric not null,
  is_core_chili boolean not null default false,
  row_order int not null default 0
);

create table public.pricing_settings (
  location_id uuid primary key references public.locations(id) on delete cascade,
  making_charge_per_kg numeric not null default 0
);

-- Fork the old shared price list into an identical copy for every shop that
-- exists today, so nobody's prices silently change on migration day.
insert into public.ingredients (location_id, code, name_en, name_mr, price_per_kg, price_per_piece, is_addon)
select loc.id, i.code, i.name_en, i.name_mr, i.price_per_kg, i.price_per_piece, i.is_addon
from public.ingredients_pre_multishop i
cross join public.locations loc;

insert into public.masala_types (location_id, key, label_en, label_mr, sort_order)
select loc.id, m.key, m.label_en, m.label_mr, m.sort_order
from public.masala_types_pre_multishop m
cross join public.locations loc;

insert into public.recipes (location_id, masala_type, qty_label, qty_value, fixed_making_charge, sort_order)
select loc.id, r.masala_type, r.qty_label, r.qty_value, r.fixed_making_charge, r.sort_order
from public.recipes_pre_multishop r
cross join public.locations loc;

insert into public.recipe_lines (recipe_id, ingredient_code, unit, default_qty, is_core_chili, row_order)
select new_r.id, rl.ingredient_code, rl.unit, rl.default_qty, rl.is_core_chili, rl.row_order
from public.recipe_lines_pre_multishop rl
join public.recipes_pre_multishop old_r on old_r.id = rl.recipe_id
cross join public.locations loc
join public.recipes new_r
  on new_r.location_id = loc.id
 and new_r.masala_type = old_r.masala_type
 and new_r.qty_label = old_r.qty_label;

insert into public.pricing_settings (location_id, making_charge_per_kg)
select loc.id, coalesce((select making_charge_per_kg from public.pricing_settings_pre_multishop limit 1), 0)
from public.locations loc;

-- Same anon read/write pattern already used for products/stock_levels.
alter table public.ingredients enable row level security;
alter table public.masala_types enable row level security;
alter table public.recipes enable row level security;
alter table public.recipe_lines enable row level security;
alter table public.pricing_settings enable row level security;

create policy "Allow anonymous read/write" on public.ingredients for all to anon using (true) with check (true);
create policy "Allow anonymous read/write" on public.masala_types for all to anon using (true) with check (true);
create policy "Allow anonymous read/write" on public.recipes for all to anon using (true) with check (true);
create policy "Allow anonymous read/write" on public.recipe_lines for all to anon using (true) with check (true);
create policy "Allow anonymous read/write" on public.pricing_settings for all to anon using (true) with check (true);

grant usage on schema public to anon;
grant select, insert, update, delete on public.ingredients to anon;
grant select, insert, update, delete on public.masala_types to anon;
grant select, insert, update, delete on public.recipes to anon;
grant select, insert, update, delete on public.recipe_lines to anon;
grant select, insert, update, delete on public.pricing_settings to anon;

-- A second, shop-specific password for /shop-admin (separate from the
-- billing login above). Null until the owner sets one per shop in /admin.
alter table public.locations add column if not exists admin_password text;

-- Per-shop product pricing: price now lives per (product, shop) instead of
-- one shared products.price. products.price is kept as a fallback default
-- for a shop that hasn't set its own price for an item yet.
alter table public.stock_levels add column if not exists price numeric;

update public.stock_levels sl
set price = p.price
from public.products p
where sl.product_id = p.id and sl.price is null;

commit;
```

Then:
- In `/admin` → **Shops**, set an admin password for each shop (this is what
  unlocks that shop's own Shop Admin section, separate from its billing
  username/password).
- In `/admin` → **Pricing** and **Products**, pick a shop from the new
  selector to edit that shop's recipes/ingredient rates and per-shop product
  prices/stock.
- In each shop's billing app, **Shop Admin** in the sidebar asks for that
  shop's admin password, then edits only that shop's pricing and product
  prices. It locks again as soon as you leave it, so the counter's other staff
  can't change prices. (The old `/shop-admin` address now just opens this
  section.)

Once every shop's numbers look right, you can drop the renamed backup tables
by hand (`drop table public.ingredients_pre_multishop;` etc.) — they're not
read by the app and only exist as a rollback safety net.

## 10. Let /admin actually edit shops

`AdminLocations.jsx` (`/admin` → **Shops**) has always called `.insert()` and
`.update()` on `public.locations` -- adding a shop, changing its billing
username/password, and setting its admin password all go through there. But
§8 only ever granted `anon` **select** on that table, so every one of those
writes has been silently rejected by Postgres (RLS denies it, the request
errors, and the UI -- which didn't surface that error -- just looked like
nothing happened). This is almost certainly why an admin-password edit
"didn't take."

Run once in the **SQL Editor**:

```sql
create policy "Allow anonymous insert" on public.locations for insert to anon with check (true);
create policy "Allow anonymous update" on public.locations for update to anon using (true) with check (true);

grant insert, update on public.locations to anon;
```

Delete is deliberately left out -- nothing in `/admin` deletes a shop, so
`anon` has no reason to be able to. After running this, editing a shop's
admin password (or adding a new shop) in `/admin` → **Shops** should save
immediately.

## 11. Save each custom masala's step 2 details

Billing step 2 ("get into the details") records, for each custom masala, how
spicy the customer wants it, which ingredients they want extra, which they
don't want, and a short note. It's saved on that masala's bill row as JSON,
for example:

```json
{ "spice": "hot", "extra": ["GTDC"], "without": ["LSN"], "note": "coarse grind" }
```

Run once in the **SQL Editor**:

```sql
alter table public.bills add column if not exists details jsonb;
```

No new policy or grant is needed: §2 already lets `anon` insert into
`bills`, which covers the new column. Until this is run, bills still save
normally; only the details are left off (the browser console logs a
"Bill details not saved" error when that happens).

## 12. Low-stock alerts, credit/khata ledger, and GST invoicing

Four features added together, each independent of the others -- run any
subset of this section and only the matching feature lights up (everything
else keeps working exactly as before, same resilience rule as the rest of
this app).

**12a. Low-stock alerts** -- a reorder threshold per product (shared across
shops, same as the rest of the product catalog), checked against each
shop's own `stock_levels.qty_on_hand`:

```sql
alter table public.products add column if not exists reorder_level numeric not null default 5;
```

No new policy/grant needed -- §2/§8 already let `anon` update `products`.
Until this is run, the Products page's reorder-level column just won't
save (shows the same "running low" threshold of 5 for everyone, client-side
default).

**12b. Credit / khata ledger** -- one row per charge or payment against a
customer's running balance. Scoped to `phone` (customers are shared across
shops, see §9's note on that), not to one shop, so any shop can see and add
to the same customer's balance.

```sql
create table public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  entry_date date not null default current_date,
  phone text not null,
  customer_name text not null,
  location_id uuid references public.locations(id),
  entry_type text not null, -- 'charge' (customer now owes more) | 'payment' (they paid some back)
  amount numeric not null,
  note text
);

alter table public.credit_ledger enable row level security;

create policy "Allow anonymous read/write" on public.credit_ledger for all to anon using (true) with check (true);

grant usage on schema public to anon;
grant select, insert on public.credit_ledger to anon;
```

Until this table exists, the Khata card on a customer's profile shows as
not configured rather than erroring.

**12c. GST-compliant invoices** -- a GSTIN per shop (blank for a shop not
GST-registered, which simply hides the tax breakup on its bills) and a GST
rate per shop (defaults to 5%, the common slab for spice/masala HSN 0910,
but editable since actual registration/slab varies):

```sql
alter table public.locations add column if not exists gstin text;
alter table public.pricing_settings add column if not exists gst_rate_pct numeric not null default 5;
```

No new policy/grant needed -- §9/§10 already let `anon` read/write
`pricing_settings` and update `locations`. The tax breakup shown on the
bill is computed by splitting the existing (unchanged) total into taxable
value + CGST/SGST -- it assumes an intra-state sale (the common case for a
single-city shop) and does not change what the customer is charged, only
how that total is itemized for the GST-registered shop's records.

Then set each shop's GSTIN in `/admin` → **Shops**, and its GST rate in
**Pricing** (owner) or **Shop Admin** (shop) alongside the making charge.

**12d. Customer win-back / retention** -- no schema change. It's computed
client-side from the existing `bills` table (customers whose last order is
older than 45 days), shown on the owner's Analytics page with a one-click
WhatsApp nudge.

## 13. Payment method on the bill (Cash / UPI / Credit)

How the customer actually paid, separate from `billing_mode` (which is the
sales channel -- Online/Offline -- not how payment was collected):

```sql
alter table public.bills add column if not exists payment_method text; -- 'cash' | 'upi' | 'credit'
```

No new policy/grant needed -- §2 already lets `anon` insert into `bills`.
Until this is run, bills still save normally; only the payment method is
left off (same fallback behavior as §11's `details` column -- the browser
console logs a "Payment method not saved" error when that happens).

Payment method is now picked on the **Final Bill** screen (the last step,
right before Confirm), not at Customer Details. **Credit** was removed as a
pickable option there -- only Cash and UPI remain -- so the `credit_ledger`
charge-on-credit code in `handleConfirmOrder` (App.jsx) is currently dormant
rather than deleted, in case Credit comes back as an admin-only entry later.

## 15. Online as its own shop, not a per-bill toggle

The Online/Offline switch on every bill is gone. Instead, `billing_mode` is
now set automatically from which shop is logged in -- make one `locations`
row the online "shop" (any name; login username/password like any other
shop) and flip its **Online shop** switch in `/admin` → **Shops**:

```sql
alter table public.locations add column if not exists is_online boolean not null default false;
```

No new policy/grant needed -- §9/§10 already let `anon` read/update
`locations`. Until this is run, every shop just keeps billing Offline (the
old default), same fail-quiet behavior as the rest of this app.

## 14. UPI QR on the bill (scan-and-pay, no gateway)

A shop's own UPI id (VPA -- e.g. `shindrajmasale@okaxis`) and a `paid` flag
per bill, so the Share screen can show a QR with that bill's amount
pre-filled and let the operator mark it paid once they see the payment land
in their own UPI app:

```sql
alter table public.locations add column if not exists upi_vpa text;
alter table public.bills add column if not exists paid boolean not null default false;
```

No new policy/grant needed -- §9/§10 already let `anon` update `locations`,
and §2 already lets `anon` insert/update `bills` (the `notes` update grant
from §7 only covers that one column, though, so marking a bill paid needs
its own narrow grant):

```sql
grant update (paid) on public.bills to anon;
```

Then set each shop's UPI VPA in `/admin` → **Shops**, next to its GSTIN.
Until both run, the bill screen just doesn't show a QR or the Mark as Paid
button -- nothing else changes, same fail-quiet rule as the rest of this
app.

**Rotating personal UPI handles.** When UPI is picked on the Final Bill
screen, the counter also picks *who* it's going to (e.g. Shreyas, Sachin,
Didi, Mummy) and the QR is built for that person's own VPA instead of the
shop's. Each shop keeps its own list -- Online's handles aren't offered at
Lalbagh, and so on. Managed live in `/admin` → **Shops**, below the shops
table: pick a shop from the selector there, then add, rename, edit, or
remove that shop's own handles, any time, no redeploy needed (see §16).

## 16. Rotating UPI handles table, per shop

```sql
create table if not exists public.upi_handles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  location_id uuid references public.locations(id),
  label text not null,
  vpa text,
  unique (location_id, label)
);

alter table public.upi_handles enable row level security;

create policy "Allow anonymous read/write" on public.upi_handles for all to anon using (true) with check (true);

grant usage on schema public to anon;
grant select, insert, update, delete on public.upi_handles to anon;
```

**If you already ran an earlier version of this table** (global, no
`location_id`, with a plain `unique` on `label`), bring it up to date and
drop the four unscoped seed rows instead (they're not tied to any shop, so
the per-shop picker in `/admin` will never show them, and `fetchPricingConfig`
only reads a shop's own rows):

```sql
alter table public.upi_handles drop constraint if exists upi_handles_label_key;
alter table public.upi_handles add column if not exists location_id uuid references public.locations(id);
alter table public.upi_handles add constraint upi_handles_location_label_key unique (location_id, label);
delete from public.upi_handles where location_id is null;
```

Then re-add Shreyas/Sachin/Didi/Mummy (or whoever) per shop from `/admin` →
**Shops** directly, picking the shop first.

Until this table exists, or a shop's list in it is empty, that shop's picker
falls back to the four bundled placeholders in `data/pricing-config.json`'s
`upi_handles` (all with blank VPAs), so UPI can still be picked but shows no
working QR. Once a shop has rows of its own, those take over for that shop.

**What this is, and isn't:** the QR pays directly into the shop's own bank
account via UPI, with zero transaction fees and no sign-up -- it's a
dynamic version of the static QR code many shops already have taped to the
counter. It cannot confirm payment automatically; the operator still
confirms it the normal way (their own phone's payment notification/sound)
and taps Mark as Paid. Real auto-confirmation needs a payment gateway
account (Razorpay, PhonePe Business, etc.), which needs its own business
KYC/bank linking the shop would set up directly with that provider, charges
a per-transaction fee, and -- since this app has no backend -- would need a
small serverless function to hold the API key and receive the webhook. Not
built here; ask for it if/when that trade-off is worth making.

## 17. Soft delete, shop-coded bill numbers, part payment

Three independent additions, same "run any subset, everything else keeps
working" rule as §12.

**17a. Soft delete** -- orders and customers are never hard-deleted; a
delete just stamps `deleted_at`, so Admin can always restore one:

```sql
alter table public.bills add column if not exists deleted_at timestamptz;
```

Until this is run, the delete buttons in Shop Admin and `/admin` simply
fail (console error) rather than removing anything. No new policy/grant
needed -- §2 already lets `anon` update `bills` broadly... actually it
doesn't (only `notes`/`paid` have narrow update grants so far), so this
also needs its own narrow grant:

```sql
grant update (deleted_at) on public.bills to anon;
```

**17b. Shop-coded bill numbers** -- a short code per shop (`LBG`, `SWR`,
`KRD`, `OLN`, ...) and a per-shop sequence, combined into one order-wide
number (`LBG-001`) shared by every line item of that order -- unlike the
old `bill_no` (§7), which is one global sequence per *row*.

```sql
alter table public.locations add column if not exists code text;
alter table public.bills add column if not exists order_no text;

create table if not exists public.location_bill_counters (
  location_id uuid primary key references public.locations(id) on delete cascade,
  next_seq int not null default 1
);

alter table public.location_bill_counters enable row level security;
create policy "Allow anonymous read/write" on public.location_bill_counters for all to anon using (true) with check (true);
grant usage on schema public to anon;
grant select, insert, update on public.location_bill_counters to anon;

-- Atomic per-shop counter, same pattern as decrement_stock (§8): the
-- insert-or-increment and the read happen in one statement so two bills
-- confirmed at the same shop in the same second never collide.
create or replace function public.next_order_no(p_location_id uuid, p_code text)
returns text language plpgsql as $$
declare v_seq int;
begin
  insert into public.location_bill_counters (location_id, next_seq) values (p_location_id, 2)
  on conflict (location_id) do update set next_seq = location_bill_counters.next_seq + 1
  returning next_seq - 1 into v_seq;
  -- lpad also cuts longer text down to the length given, so a plain 3 here
  -- would turn order 1000 into a second 100.
  return p_code || '-' || lpad(v_seq::text, greatest(3, length(v_seq::text)), '0');
end;
$$;

grant execute on function public.next_order_no to anon;
grant update (order_no) on public.bills to anon;
```

Then set each shop's **Shop Code** in `/admin` → **Shops**. A shop with no
code keeps showing the old numeric bill number until one is set; numbering
starts at `001` from whenever the code is set, with no attempt to
renumber past bills.

**17c. Part payment** -- how much of the total was actually collected at
confirm time; the rest is added to that customer's existing khata balance
(§12b), collectible the same way any credit sale already is:

```sql
alter table public.bills add column if not exists paid_amount numeric;
```

No new policy/grant needed -- §2 already lets `anon` insert this column on
`bills`. Until this is run, bills still save normally; only the paid
amount is left off (same fallback behavior as §11/§13).

## 18. Bill image links in the WhatsApp message (no longer used)

Since 2026-12-29 the app neither uploads bill images nor puts a link in the
message. The bucket and the `/b/` rewrite stay only so links already sent to
customers keep opening. The rest of this section is how it worked.

A WhatsApp chat link can't carry an image, so the bill image is stored here
and the message carries a link to it. Run this once in the SQL Editor:

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bill-images', 'bill-images', true, 5242880, array['image/png'])
on conflict (id) do nothing;

create policy "Allow anonymous bill image uploads"
  on storage.objects for insert to anon
  with check (bucket_id = 'bill-images');
```

Until this is run, bills still share normally, just without the link.

**Do not add a `select` policy for this bucket.** Files in a public bucket open
by their link without one; adding it would let anyone list every bill.

**Good to know:**
- Anyone who has a bill's link can open it, including someone it was forwarded
  to. The names are random, so links can't be guessed.
- As with the other tables, anyone who extracts the anon key can upload PNG
  files here. They can't list, replace or delete what's there.
- An image is saved each time a bill reaches the share screen or its note
  changes. Deleting an order in the app doesn't delete its image; do that in
  the dashboard under **Storage** → **bill-images**.
- `vercel.json` forwards `/b/<file>` on the shop site to this bucket. Update the
  address there if the Supabase project ever changes.

## 19. Batches, pack labels, and sold-per-batch tracking

A batch is "50 packs of 250 g Aagri Koli Masala for Lalbaug". Creating one
gives it a number (`B0012`) and every pack its own code (`B0012-001` to
`B0012-050`), printed as a QR or barcode sticker. Scanning a pack at billing
adds it to the bill, and confirming the bill marks that exact pack as sold.

This is separate from the stock counts in §8 (`INVENTORY_ENABLED`), which stay
off.

Run this once in the SQL Editor. It is safe to run again:

```sql
alter table public.bills add column if not exists deleted_at timestamptz;

create sequence if not exists public.product_batch_seq;

create table if not exists public.product_batches (
  id uuid primary key default gen_random_uuid(),
  batch_no text not null unique,
  product_id uuid not null references public.products(id),
  location_id uuid not null references public.locations(id),
  pack_size numeric not null check (pack_size > 0), -- in `unit`: 0.25 = 250 g of a kg product
  unit text not null,                               -- the product's unit when the labels were made
  quantity int not null check (quantity between 1 and 1000),
  made_on date not null default current_date,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.batch_packs (
  code text primary key,
  batch_id uuid not null references public.product_batches(id) on delete cascade,
  serial int not null,
  sold_at timestamptz,
  sold_location_id uuid references public.locations(id),
  bill_id uuid references public.bills(id) on delete set null,
  unique (batch_id, serial)
);

alter table public.product_batches enable row level security;
alter table public.batch_packs enable row level security;

drop policy if exists "Allow anonymous read" on public.product_batches;
create policy "Allow anonymous read" on public.product_batches for select to anon using (true);
drop policy if exists "Allow anonymous read" on public.batch_packs;
create policy "Allow anonymous read" on public.batch_packs for select to anon using (true);

-- Read only: every change goes through the three functions below.
grant usage on schema public to anon;
grant select on public.product_batches, public.batch_packs to anon;

-- A pack whose bill was deleted counts as unsold again, and as sold once more
-- if that bill is restored.
create or replace view public.batch_pack_status with (security_invoker = true) as
select p.code, p.serial, p.batch_id, b.batch_no, b.product_id, b.location_id, b.pack_size, b.unit,
       b.cancelled_at is not null as cancelled,
       (p.sold_at is not null and bill.deleted_at is null) as sold,
       p.sold_at, p.sold_location_id, bill.order_no, bill.bill_no
from public.batch_packs p
join public.product_batches b on b.id = p.batch_id
left join public.bills bill on bill.id = p.bill_id;

create or replace view public.product_batch_summary with (security_invoker = true) as
select b.id, b.batch_no, b.product_id, b.location_id, b.pack_size, b.unit, b.quantity, b.made_on,
       b.cancelled_at, b.created_at,
       (count(*) filter (where s.sold))::int as sold_count,
       max(s.sold_at) filter (where s.sold) as last_sold_at
from public.product_batches b
join public.batch_pack_status s on s.batch_id = b.id
group by b.id;

grant select on public.batch_pack_status, public.product_batch_summary to anon;

-- The batch and all its pack codes are created together or not at all.
create or replace function public.create_product_batch(
  p_product_id uuid, p_location_id uuid, p_pack_size numeric, p_quantity int, p_made_on date
) returns public.product_batches
language plpgsql security definer set search_path = '' as $$
declare
  v_seq text := nextval('public.product_batch_seq')::text;
  v_unit text;
  v_batch public.product_batches;
begin
  select unit into strict v_unit from public.products where id = p_product_id;
  insert into public.product_batches (batch_no, product_id, location_id, pack_size, unit, quantity, made_on)
  values ('B' || lpad(v_seq, greatest(4, length(v_seq)), '0'), p_product_id, p_location_id,
          p_pack_size, v_unit, p_quantity, coalesce(p_made_on, current_date))
  returning * into v_batch;
  insert into public.batch_packs (code, batch_id, serial)
  select v_batch.batch_no || '-' || lpad(n::text, greatest(3, length(n::text)), '0'), v_batch.id, n
  from generate_series(1, p_quantity) n;
  return v_batch;
end;
$$;

-- p_sales is [{"code": "B0012-007", "bill_id": "...", "sold_at": "..."}].
-- Returns the codes it marked; a pack that is already sold is left alone.
create or replace function public.sell_batch_packs(p_location_id uuid, p_sales jsonb)
returns setof text
language sql security definer set search_path = '' as $$
  update public.batch_packs p
  set sold_at = coalesce((s->>'sold_at')::timestamptz, now()),
      sold_location_id = p_location_id,
      bill_id = (s->>'bill_id')::uuid
  from jsonb_array_elements(p_sales) s
  where p.code = s->>'code'
    and (p.sold_at is null
         or exists (select 1 from public.bills b where b.id = p.bill_id and b.deleted_at is not null))
  returning p.code;
$$;

-- For a batch made by mistake. Refused (returns false) once a pack is sold.
create or replace function public.cancel_product_batch(p_batch_id uuid)
returns boolean
language sql security definer set search_path = '' as $$
  with done as (
    update public.product_batches b set cancelled_at = now()
    where b.id = p_batch_id and b.cancelled_at is null
      and not exists (select 1 from public.batch_pack_status s where s.batch_id = b.id and s.sold)
    returning 1
  )
  select exists (select 1 from done);
$$;

grant execute on function public.create_product_batch to anon;
grant execute on function public.sell_batch_packs to anon;
grant execute on function public.cancel_product_batch to anon;

notify pgrst, 'reload schema';
```

Until this is run, billing works as before and the Batches page says it isn't
set up yet.

Same security level as the rest of this file: anyone who extracts the anon key
can call these functions.
