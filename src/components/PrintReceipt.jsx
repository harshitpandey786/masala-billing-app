import { Fragment } from 'react';
import { createPortal } from 'react-dom';
import { billText as bt, masalaTypeLabel, paymentMethodLabel } from '../i18n.jsx';
import { marathiIngredient } from '../marathiNames.js';
import { detailsParts } from '../masalaDetails.js';
import { orderedBills, showsIngredients, totalMakingCharge, unitAbbrev } from '../orderItems.js';
import bundledConfig from '../../data/pricing-config.json' with { type: 'json' };

const lineQty = (line) => `${line.qty} ${unitAbbrev(line.unit)}`;

function Row({ label, qty, amount, className }) {
  return (
    <tr className={className}>
      <td>{label}</td>
      {qty != null && <td>{qty}</td>}
      <td>{amount == null ? '' : `₹${amount}`}</td>
    </tr>
  );
}

/**
 * The bill as it comes out of the shop's thermal printer: one column of large
 * black text, sized to the roll (receipt.css). Printed as real text, not as the
 * WhatsApp picture, which is far too wide to read once shrunk to a roll. Sits
 * directly in <body>, hidden on screen, and is all that prints on this page.
 */
export default function PrintReceipt({
  customer, bills, invoiceNo, location, gstBreakup, dueAmount, notes, paymentHandle, pricingConfig,
}) {
  const items = orderedBills(bills);
  const listIngredients = showsIngredients(bills);
  const isMultiItem = items.length > 1;
  const makingCharge = totalMakingCharge(bills);
  const shipping = bills.find((b) => b.kind === 'shipping');
  const total = bills.reduce((sum, b) => sum + b.total, 0);
  const { address, follow_us: followUs } = bundledConfig.business_info || {};
  const gstin = location?.gstin;
  const payment =
    customer.paymentMethod &&
    paymentMethodLabel(bt, customer.paymentMethod) + (paymentHandle ? ` (${paymentHandle})` : '');

  return createPortal(
    <div className="receipt" lang="en">
      {/* Here rather than in receipt.css so other pages keep their margins. No
          paper size: naming one makes the browser shrink the bill to fit. */}
      <style>{'@page { margin: 0; }'}</style>

      <div className="receipt-paper">
        <header>
          <img src="/logo-receipt.png" alt={bt('appName')} />
          {location?.name && <p className="receipt-shop">{location.name}</p>}
          {address && <p>{address}</p>}
          {gstin && (
            <p>
              {bt('taxInvoiceLabel')} · {bt('gstinLabel')}: {gstin}
            </p>
          )}
        </header>

        <section className="receipt-details">
          <div className="receipt-pair">
            <span>{invoiceNo && `${gstin ? bt('invoiceNoLabel') : bt('billNoLabel')} ${invoiceNo}`}</span>
            <span>{customer.date}</span>
          </div>
          <p className="receipt-customer">{customer.name}</p>
          <p>{[customer.phone, customer.area].filter(Boolean).join(' · ')}</p>
          {payment && <p>{bt('paymentMethodLabel')}: {payment}</p>}
          {customer.pocName && <p>{bt('billMadeByLabel')}: {customer.pocName}</p>}
        </section>

        {notes && <p className="receipt-notes">{bt('billNotesLabel')}: {notes}</p>}

        <table>
          <thead>
            <tr>
              <th>{bt('particulars')}</th>
              <th>{bt('quantity')}</th>
              <th>₹</th>
            </tr>
          </thead>
          <tbody>
            {items.map((bill) => {
              const details = detailsParts(bill.details, bt).join(' · ');
              const isProduct = bill.kind === 'product';
              const name = isProduct ? bill.type : masalaTypeLabel(bt, bill.type, pricingConfig?.masala_types, 'en');
              // On its own, a masala's ingredients are totalled below the list instead.
              const amount = isProduct ? bill.total : isMultiItem ? bill.ingredientsSubtotal : null;
              return (
                <Fragment key={bill.orderItemId}>
                  <Row
                    className="receipt-item"
                    label={
                      <>
                        {name}
                        {details && <div className="receipt-item-note">{details}</div>}
                      </>
                    }
                    qty={isProduct ? lineQty(bill.lineItems[0]) : `${bill.qtyLabel} kg`}
                    amount={amount}
                  />
                  {listIngredients &&
                    bill.lineItems.map((line) => (
                      <Row
                        key={line.code}
                        label={marathiIngredient(line.code, pricingConfig?.rate_card)}
                        qty={lineQty(line)}
                        amount={line.amount}
                      />
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>

        {/* A table of its own, so the large total doesn't squeeze the names above. */}
        <table className="receipt-sums">
          <tbody>
            {listIngredients && !isMultiItem && (
              <Row label={bt('ingredientsSubtotal')} amount={items[0]?.ingredientsSubtotal} />
            )}
            {makingCharge > 0 && (
              <Row label={bt(isMultiItem ? 'finalMakingCharge' : 'makingCharge')} amount={makingCharge} />
            )}
            {shipping && <Row label={bt('shippingChargeLabel')} amount={shipping.total} />}
            <Row className="receipt-total" label={bt('total')} amount={total} />
            {dueAmount > 0 && (
              <>
                <Row label={bt('partPaymentPaidLabel')} amount={customer.paidAmount} />
                <Row label={bt('partPaymentDueLabel')} amount={dueAmount} />
              </>
            )}
            {gstBreakup && (
              <>
                <Row label={bt('taxableValueLabel')} amount={gstBreakup.taxableValue.toFixed(2)} />
                <Row label={bt('cgstLabel')} amount={gstBreakup.cgst.toFixed(2)} />
                <Row label={bt('sgstLabel')} amount={gstBreakup.sgst.toFixed(2)} />
              </>
            )}
          </tbody>
        </table>

        <footer>
          <p>{bt('tagline')}</p>
          {followUs && <p>{bt('followUsAt')}: {followUs}</p>}
        </footer>
      </div>
    </div>,
    document.body
  );
}
