import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBillMessage, formatPhoneForWhatsApp, whatsAppChatUrl } from './whatsappMessage.js';

test('phone numbers become full international numbers', () => {
  assert.equal(formatPhoneForWhatsApp('90000 00000'), '919000000000');
  assert.equal(formatPhoneForWhatsApp('09000000000'), '919000000000');
  assert.equal(formatPhoneForWhatsApp('+91 90000-00000'), '919000000000');
  assert.equal(formatPhoneForWhatsApp('12345'), '');
  assert.equal(formatPhoneForWhatsApp(undefined), '');
});

const bill = {
  heading: 'Shindraj Masale',
  customerLine: 'Test · 2026-12-28',
  rows: [{ label: 'Garam Masala (1 kg)', amount: 500 }],
  totals: [{ label: 'Total', amount: 500 }],
};

test('the message carries every item and the total', () => {
  assert.equal(
    buildBillMessage(bill),
    '*Shindraj Masale*\nTest · 2026-12-28\n\nGaram Masala (1 kg): ₹500\n\n*Total: ₹500*'
  );
});

test('the image link comes last, on a line of its own', () => {
  const message = buildBillMessage({ ...bill, imageLink: { label: 'View bill', url: 'https://example.com/b/1.png' } });
  assert.ok(message.endsWith('*Total: ₹500*\n\nView bill:\nhttps://example.com/b/1.png'));
});

test('a very long order drops the item list but keeps the total', () => {
  const rows = Array.from({ length: 80 }, () => ({ label: 'गरम मसाला', amount: 500 }));
  const message = buildBillMessage({ ...bill, rows });
  assert.ok(!message.includes('गरम'));
  assert.ok(message.includes('*Total: ₹500*'));
});

test('the chat link goes to the customer and keeps the text intact', () => {
  const url = new URL(whatsAppChatUrl('9000000000', 'A & B: ₹5'));
  assert.equal(url.pathname, '/919000000000');
  assert.equal(url.searchParams.get('text'), 'A & B: ₹5');
});
