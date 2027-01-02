import test from 'node:test';
import assert from 'node:assert/strict';
import { LABEL_SIZES, chunk, isPackCode, moduleSize, packCode, packCodes, packSizeLabel } from './packLabels.js';

test('pack codes keep counting past their padding', () => {
  assert.equal(packCode('B0012', 7), 'B0012-007');
  assert.equal(packCode('B0012', 1000), 'B0012-1000');
  assert.deepEqual(packCodes('B0012', 9, 11), ['B0012-009', 'B0012-010', 'B0012-011']);
});

test('product barcodes are not taken for pack codes', () => {
  assert.equal(isPackCode(' b0012-007 '), true);
  assert.equal(isPackCode('B12345-1000'), true);
  assert.equal(isPackCode('MB-C2D032E9'), false);
  assert.equal(isPackCode('8901234567890'), false);
});

test('pack sizes read the way they are said', () => {
  assert.equal(packSizeLabel(0.25, 'kg'), '250 g');
  assert.equal(packSizeLabel(1.5, 'kg'), '1.5 kg');
  assert.equal(packSizeLabel(1, 'piece'), null);
});

test('a QR fits every label size in whole printer dots, and a too-small barcode is refused', () => {
  for (const size of LABEL_SIZES) {
    const mm = moduleSize(size, 'qr');
    assert.ok(mm >= 0.5);
    assert.equal(mm % 0.125, 0);
  }
  assert.equal(moduleSize({ width: 50, height: 25 }, 'barcode', 145), 0.25);
  assert.equal(moduleSize({ width: 38, height: 25 }, 'barcode', 145), null);
});

test('labels are split into rows', () => {
  assert.deepEqual(chunk([1, 2, 3], 2), [[1, 2], [3]]);
});
