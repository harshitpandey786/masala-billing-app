import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPackItem,
  addProductItem,
  orderedBills,
  removePack,
  setItemQty,
  showsIngredients,
  totalMakingCharge,
} from './orderItems.js';

test('a delivery charge does not count as an ordered item', () => {
  const masala = { kind: 'custom', type: 'malvani' };
  const packet = { kind: 'product', type: 'Garam Masala' };
  const shipping = { kind: 'shipping', total: 120 };
  assert.deepEqual(orderedBills([shipping, masala]), [masala]);
  assert.deepEqual(orderedBills([masala, shipping, packet]), [masala, packet]);
});

test('ingredients are hidden only when a ready-made product is on the bill', () => {
  const masala = { type: 'malvani' };
  const packet = { kind: 'product' };
  const shipping = { kind: 'shipping' };
  assert.equal(showsIngredients([masala]), true);
  assert.equal(showsIngredients([masala, shipping]), true);
  assert.equal(showsIngredients([masala, { type: 'ghati' }, shipping]), true);
  assert.equal(showsIngredients([masala, packet]), false);
  assert.equal(showsIngredients([packet, masala, shipping]), false);
});

test('the making charge counts masalas straight from the proforma, which have no kind', () => {
  const bills = [
    { type: 'malvani', makingCharge: 200 },
    { type: 'ghati', makingCharge: 400 },
    { kind: 'product', makingCharge: 0 },
    { kind: 'shipping', makingCharge: null },
  ];
  assert.equal(totalMakingCharge(bills), 600);
});

const aagri = { id: 'p1', name_en: 'Aagri Koli Masala', unit: 'kg', price: 800 };

test('each scanned pack adds its own weight, and only once', () => {
  let items = addPackItem([], aagri, { code: 'B0001-001', size: 0.25 });
  items = addPackItem(items, aagri, { code: 'B0001-002', size: 0.25 });
  items = addPackItem(items, aagri, { code: 'B0001-002', size: 0.25 });
  assert.equal(items.length, 1);
  assert.equal(items[0].qty, 0.5);
  assert.deepEqual(items[0].packs.map((p) => p.code), ['B0001-001', 'B0001-002']);
});

test('the quantity stays at or above what was scanned', () => {
  const items = addPackItem(addProductItem([], aagri), aagri, { code: 'B0001-001', size: 0.25 });
  const id = items[0].id;
  assert.equal(items[0].qty, 1.25);
  assert.equal(setItemQty(items, id, 0.25)[0].qty, 0.25);
  assert.equal(setItemQty(items, id, 0.2)[0].qty, 1.25);
});

test('removing a scanned pack takes off its weight, and the last one the line', () => {
  let items = addPackItem([], aagri, { code: 'B0001-001', size: 0.25 });
  items = addPackItem(items, aagri, { code: 'B0001-002', size: 0.5 });
  const id = items[0].id;
  items = removePack(items, id, 'B0001-001');
  assert.equal(items[0].qty, 0.5);
  assert.deepEqual(removePack(items, id, 'B0001-002'), []);
});
