// One tap on a product adds a sensible amount for its unit; the -/+ then
// nudges by a finer step for things sold by weight.
export const TAP_QTY = { piece: 1, kg: 1, g: 100 };
export const STEP_QTY = { piece: 1, kg: 0.25, g: 50 };
export const roundQty = (n) => Math.round(n * 1000) / 1000;

// A delivery charge is saved as a bill row of its own, but it isn't something
// the customer ordered: one masala plus delivery is still a one-item order.
export function orderedBills(bills) {
  return bills.filter((bill) => bill.kind !== 'shipping');
}

// A custom masala's ingredients stay off the bill when a ready-made product is
// on it too; each masala is then one line. Delivery alone doesn't hide them.
export function showsIngredients(bills) {
  return !bills.some((bill) => bill.kind === 'product');
}

// Doesn't check `kind`: a custom masala's bill has none until it's saved, and
// products and delivery have no making charge to add.
export function totalMakingCharge(bills) {
  return bills.reduce((sum, bill) => sum + (bill.makingCharge || 0), 0);
}

export function unitAbbrev(unit) {
  if (unit === 'piece') return 'pcs';
  if (unit === 'kg') return 'kg';
  return 'g';
}

// Tapping a product already in the order adds one more of it instead of a
// second line.
export function addProductItem(orderItems, product) {
  const add = TAP_QTY[product.unit] ?? 1;
  const existing = orderItems.find((i) => i.kind === 'product' && i.productId === product.id);
  if (existing) {
    return orderItems.map((i) => (i.id === existing.id ? { ...i, qty: roundQty(i.qty + add) } : i));
  }
  return [
    ...orderItems,
    {
      id: crypto.randomUUID(),
      kind: 'product',
      productId: product.id,
      name: product.name_en,
      nameMr: product.name_mr,
      unit: product.unit,
      qty: add,
      unitPrice: Number(product.price),
    },
  ];
}
