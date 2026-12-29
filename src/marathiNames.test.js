import test from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../data/shindraj-catalog.json' with { type: 'json' };
import pricing from '../data/pricing-config.json' with { type: 'json' };
import { marathiIngredient, marathiName, marathiQty } from './marathiNames.js';

const LATIN = /[a-z]/i;

test('every product in the catalog has a full Marathi name', () => {
  assert.deepEqual(catalog.map((p) => marathiName(p.name_en)).filter((name) => LATIN.test(name)), []);
});

test('every ingredient in a recipe has a Marathi name, even without the dashboard names', () => {
  const codes = new Set(Object.values(pricing.recipes).flat().map((line) => line.code));
  assert.deepEqual([...codes].map((code) => marathiIngredient(code)).filter((name) => LATIN.test(name)), []);
});

test('pack sizes and quantities are in Marathi', () => {
  assert.equal(marathiName('Tea Masala - 100 gm'), 'चहा मसाला - 100 ग्रॅम');
  assert.equal(marathiName('Chole Masala - Super Value 1kg Pack'), 'छोले मसाला - सुपर व्हॅल्यू 1 किलो पॅक');
  assert.equal(marathiName('Chicken 65 Masala - Pack of 2'), 'चिकन 65 मसाला - 2 चा पॅक');
  assert.equal(marathiQty(2, 'piece'), '2 नग');
  assert.equal(marathiQty(0.5, 'kg'), '0.5 किलो');
});

test('a saved Marathi name wins, and unknown words are left as typed', () => {
  assert.equal(marathiName('Fish Fry', 'मासळी फ्राय'), 'मासळी फ्राय');
  assert.equal(marathiName('Xyz Masala', ' '), 'Xyz मसाला');
  assert.equal(marathiIngredient('HLD', { HLD: { name_mr: 'हळद' } }), 'हळद');
  assert.equal(marathiName('मालवणी मसाला'), 'मालवणी मसाला');
});
