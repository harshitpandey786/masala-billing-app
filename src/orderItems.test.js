import test from 'node:test';
import assert from 'node:assert/strict';
import { orderedBills, totalMakingCharge } from './orderItems.js';

test('a delivery charge does not count as an ordered item', () => {
  const masala = { kind: 'custom', type: 'malvani' };
  const packet = { kind: 'product', type: 'Garam Masala' };
  const shipping = { kind: 'shipping', total: 120 };
  assert.deepEqual(orderedBills([shipping, masala]), [masala]);
  assert.deepEqual(orderedBills([masala, shipping, packet]), [masala, packet]);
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
