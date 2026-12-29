import test from 'node:test';
import assert from 'node:assert/strict';
import { orderedBills, showsIngredients, totalMakingCharge } from './orderItems.js';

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
