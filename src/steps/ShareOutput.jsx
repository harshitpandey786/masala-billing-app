import { Fragment, useEffect, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import QRCode from 'qrcode';
import { AlertCircle, CheckCircle, File06, Image01, MessageChatCircle, Printer, QrCode01, RefreshCw01 } from '@untitledui/icons';
import { Button } from '@/components/base/buttons/button';
import { TextArea } from '@/components/base/textarea/textarea';
import { useLanguage, customerText as bt, masalaTypeLabel, paymentMethodLabel } from '../i18n.jsx';
import { marathiIngredient, marathiName, marathiQty } from '../marathiNames.js';
import PageHeader from '../components/shell/PageHeader.jsx';
import { updateBillNotes, markBillsPaid } from '../orderLogger.js';
import { detailsParts } from '../masalaDetails.js';
import { orderedBills, showsIngredients, totalMakingCharge } from '../orderItems.js';
import { computeGstBreakup } from '../gst.js';
import { buildUpiLink } from '../upiQr.js';
import { uploadBillImage } from '../billImageStore.js';
import { buildBillMessage, whatsAppChatUrl } from '../whatsappMessage.js';
import pricingConfig from '../../data/pricing-config.json' with { type: 'json' };

const businessInfo = pricingConfig.business_info || {};

function safeFileName(customer, ext) {
  const base = `${customer.name || 'bill'}-${customer.date}`.trim().replace(/\s+/g, '_');
  return `${base}.${ext}`;
}

// The bill (image, PDF, print and WhatsApp message) is always in Marathi: it
// uses `bt` for its text, while the screen around it uses `t`, the shop's choice.
const productName = (bill) => marathiName(bill.type, bill.typeMr);
const billQty = (bill) =>
  bill.kind === 'product' ? marathiQty(bill.lineItems[0].qty, bill.lineItems[0].unit) : marathiQty(bill.qtyLabel, 'kg');

export default function ShareOutput({ customer, bills, onStartOver, pricingConfig, location }) {
  const { t } = useLanguage();
  const printRef = useRef(null);
  const imageUrlRef = useRef(null);
  const latestRunRef = useRef(0);
  const [status, setStatus] = useState('generating'); // generating | ready | error
  const [imageUrl, setImageUrl] = useState(null);
  const [imageBlob, setImageBlob] = useState(null);
  const [billLink, setBillLink] = useState(null); // null when the image isn't online
  const [linkPending, setLinkPending] = useState(true); // image still uploading
  const [pdfStatus, setPdfStatus] = useState('idle'); // idle | generating | error
  const [notes, setNotes] = useState('');
  const [upiQrUrl, setUpiQrUrl] = useState(null);
  const [paid, setPaid] = useState(false);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [shareResult, setShareResult] = useState(null); // null | copied | textOnly

  const grandTotal = bills.reduce((sum, b) => sum + b.total, 0);
  const itemBills = orderedBills(bills);
  const isMultiItem = itemBills.length > 1;
  const listIngredients = showsIngredients(bills);
  const fileName = safeFileName(customer, 'png');
  const billIds = bills.map((b) => b.id).filter(Boolean);

  // Multi-item orders get ONE combined items table (see render below) --
  // one making-charge line for every custom masala in the order, not one
  // per item, and the manual shipping charge (if any) pulled out of the
  // items list since it isn't a priced recipe/product line.
  const combinedMakingCharge = totalMakingCharge(bills);
  const shippingBill = bills.find((b) => b.kind === 'shipping');

  // A "Tax Invoice" with a GST breakup only makes sense once the shop has a
  // GSTIN on file (docs/supabase-setup.md §12c) -- otherwise this stays a
  // plain bill summary, same as before this feature existed.
  const gstin = location?.gstin;
  const gstBreakup = gstin ? computeGstBreakup(grandTotal, pricingConfig?.gst_rate_pct) : null;
  const invoiceNo = bills.find((b) => b.orderNo)?.orderNo || bills.find((b) => b.billNo)?.billNo;

  // Part payment (docs/supabase-setup.md §17c) -- the rest already went
  // onto the customer's khata balance in App.jsx's handleConfirmOrder.
  const isPartPayment = customer.paidAmount != null && customer.paidAmount < grandTotal;
  const dueAmount = grandTotal - (customer.paidAmount ?? 0);

  // Scan-and-pay QR, only once the operator picked UPI as the payment
  // method and a UPI id is on file to pay into -- the rotating handle they
  // picked on the final bill (Shreyas/Sachin/Didi/Mummy, see
  // data/pricing-config.json's upi_handles) if there is one, else the
  // shop's own VPA (docs/supabase-setup.md §14). There's no gateway here to
  // confirm it landed, so "Mark as paid" below is the operator's own
  // confirmation, not an automatic one.
  const upiHandles = pricingConfig?.upi_handles || [];
  const selectedHandle = upiHandles.find((h) => h.id === customer.upiHandleId);
  const upiVpa = selectedHandle?.vpa || location?.upi_vpa;
  const showUpiQr = !!upiVpa && customer.paymentMethod === 'upi';

  useEffect(() => {
    if (!showUpiQr) {
      setUpiQrUrl(null);
      return;
    }
    let cancelled = false;
    const link = buildUpiLink({
      vpa: upiVpa,
      payeeName: selectedHandle?.label || location?.name,
      amount: grandTotal,
      note: invoiceNo ? `Bill ${invoiceNo}` : customer.name,
    });
    QRCode.toDataURL(link, { margin: 1, width: 220 }).then((url) => {
      if (!cancelled) setUpiQrUrl(url);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showUpiQr, upiVpa, grandTotal, invoiceNo]);

  async function handleMarkPaid() {
    setMarkingPaid(true);
    await markBillsPaid(billIds);
    setMarkingPaid(false);
    setPaid(true);
  }

  async function generateImage() {
    // Only the newest run may set state: an older upload finishing late would
    // otherwise put a link to an out-of-date bill in the message.
    const run = ++latestRunRef.current;
    setStatus('generating');
    setBillLink(null);
    setLinkPending(true);
    try {
      // An English screen may not have loaded the Marathi font yet.
      await Promise.race([
        document.fonts.load("16px 'Noto Sans Devanagari Variable'", 'म').catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
      if (run !== latestRunRef.current) return;
      const canvas = await html2canvas(printRef.current, {
        backgroundColor: '#f0e4c8',
        scale: 2,
      });
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('canvas produced no blob');
      if (run !== latestRunRef.current) return;
      setShareResult(null); // an earlier copy no longer matches this image
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
      const url = URL.createObjectURL(blob);
      imageUrlRef.current = url;
      setImageUrl(url);
      setImageBlob(blob);
      setStatus('ready');
      // Share waits for this (printing doesn't), so the message only ever
      // carries a link that already works.
      const link = await uploadBillImage(blob);
      if (run !== latestRunRef.current) return;
      setBillLink(link);
      setLinkPending(false);
    } catch (err) {
      if (run !== latestRunRef.current) return;
      console.error('Bill image generation failed', err);
      setStatus('error');
    }
  }

  // Pre-generate as soon as the summary is on screen so Share/Download are a single
  // synchronous step from the user's click. Browsers drop the "user activation" that
  // window.open/navigator.share need if there's an async gap first, and html2canvas
  // alone takes 500ms+ -- too long to run inside the click handler itself.
  useEffect(() => {
    generateImage();
    return () => {
      latestRunRef.current += 1;
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-render the bill image (and save the note) a beat after the operator
  // stops typing -- debounced since html2canvas is too slow to run on every
  // keystroke. touchedNotesRef skips this on mount (generateImage() above
  // already covers the initial, note-less render) but still fires if they
  // type then clear the field back to empty.
  const touchedNotesRef = useRef(false);
  useEffect(() => {
    if (!touchedNotesRef.current) {
      touchedNotesRef.current = true;
      return;
    }
    // The current image and link no longer match the note being typed.
    latestRunRef.current += 1;
    setStatus('generating');
    const id = setTimeout(() => {
      generateImage();
      updateBillNotes(billIds, notes);
    }, 800);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes]);

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function handleDownload() {
    if (imageBlob) downloadBlob(imageBlob, fileName);
  }

  async function handleDownloadPdf() {
    setPdfStatus('generating');
    try {
      // Loaded on demand -- jsPDF is only needed for this one action, so it
      // shouldn't bloat the initial bundle every operator downloads up front.
      const { nodeToPdfBlob } = await import('../pdfExport.js');
      const blob = await nodeToPdfBlob(printRef.current);
      downloadBlob(blob, safeFileName(customer, 'pdf'));
      setPdfStatus('idle');
    } catch (err) {
      console.error('Bill PDF generation failed', err);
      setPdfStatus('error');
    }
  }

  // Prints the same bill image that gets shared, from a hidden frame so the
  // page around it (sidebar, buttons) never ends up on paper.
  function handlePrint() {
    if (!imageUrl) return;
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    doc.title = safeFileName(customer, 'png').replace(/\.png$/, '');
    const style = doc.createElement('style');
    style.textContent = '@page { margin: 8mm; } body { margin: 0; } img { display: block; width: 100%; }';
    doc.head.appendChild(style);
    const img = doc.createElement('img');
    img.onload = () => {
      frame.contentWindow.addEventListener('afterprint', () => frame.remove());
      frame.contentWindow.focus();
      frame.contentWindow.print();
    };
    img.src = imageUrl;
    doc.body.appendChild(img);
  }

  // Same rows as the combined bill table below: items, making charge, shipping.
  const billMessage = buildBillMessage({
    heading: bt('appName'),
    customerLine: [customer.name, customer.date, invoiceNo && `${bt('billNoLabel')} ${invoiceNo}`]
      .filter(Boolean)
      .join(' · '),
    rows: [
      ...itemBills.map((bill) =>
        bill.kind === 'product'
          ? { label: `${productName(bill)} (${billQty(bill)})`, amount: bill.total }
          : {
              label: `${masalaTypeLabel(bt, bill.type, pricingConfig?.masala_types, 'mr')} (${billQty(bill)})`,
              amount: bill.ingredientsSubtotal,
            }
      ),
      ...(combinedMakingCharge > 0 ? [{ label: bt('finalMakingCharge'), amount: combinedMakingCharge }] : []),
      ...(shippingBill ? [{ label: bt('shippingChargeLabel'), amount: shippingBill.total }] : []),
    ],
    totals: [
      { label: bt('total'), amount: grandTotal },
      ...(isPartPayment
        ? [
            { label: bt('partPaymentPaidLabel'), amount: customer.paidAmount },
            { label: bt('partPaymentDueLabel'), amount: dueAmount },
          ]
        : []),
    ],
    notes: notes && `${bt('billNotesLabel')}: ${notes}`,
    imageLink: billLink && { label: bt('viewBillLink'), url: billLink },
  });
  const chatUrl = whatsAppChatUrl(customer.phone, billMessage);

  // The share sheet attaches the image itself but can't be aimed at a number --
  // staff have to pick the contact -- so it's the second option, on phones and
  // tablets only (computers' share sheets often don't list WhatsApp).
  const imageFile = imageBlob ? new File([imageBlob], fileName, { type: 'image/png' }) : null;
  const canShareImage =
    !!imageFile && window.matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [imageFile] });

  // Copies the bill image, then opens the customer's own chat to paste it into:
  // no website can attach a file to a chat link. The message still has the
  // written bill and image link, in case the paste is missed or the copy fails.
  async function handleShare() {
    if (!imageBlob) return;
    let result = 'textOnly';
    try {
      // Must finish before the new tab opens: the browser refuses clipboard
      // writes from a page that has lost focus.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': imageBlob })]);
      result = 'copied';
    } catch (err) {
      console.warn('Could not copy the bill image', err);
    }
    setShareResult(result);
    // If the browser blocks this tab, the link shown under the button still works.
    const chat = window.open(chatUrl, '_blank');
    if (chat) chat.opener = null;
  }

  async function handleShareImage() {
    try {
      // Image only: some phones drop the picture when text is sent along with it.
      await navigator.share({ files: [imageFile] });
    } catch (err) {
      if (err.name !== 'AbortError') console.error('Share failed', err);
    }
  }

  return (
    <>
      <PageHeader
        title={isMultiItem ? t('combinedOrderSummary') : t('billSummary')}
        description={`${customer.name} · ${customer.phone} · ${t('grandTotal')} ₹${grandTotal}`}
        actions={
          <Button color="secondary" size="md" iconLeading={RefreshCw01} onClick={onStartOver}>
            {t('startNewOrder')}
          </Button>
        }
      />

      <div className="grid grid-cols-1 items-start gap-6 px-4 pt-8 lg:px-8 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="flex flex-col gap-4 rounded-xl bg-secondary p-4 ring-1 ring-secondary ring-inset sm:p-6">
          <div className="mx-auto w-full max-w-2xl overflow-hidden rounded-xl shadow-sm ring-1 ring-secondary">
            <div ref={printRef} lang="mr" className="printable-summary">
              <div className="bill-letterhead">
                <img src="/logo-mark.png" alt="Shindraj Masale logo" className="bill-letterhead-logo" />
                <div>
                  <h2 className="bill-letterhead-title">{bt('appName')}</h2>
                  <p className="bill-letterhead-tagline">{bt('tagline')}</p>
                  {gstin && (
                    <p className="bill-gstin-line">
                      {bt('taxInvoiceLabel')} · {bt('gstinLabel')}: {gstin}
                    </p>
                  )}
                </div>
              </div>

              <div className="customer-recap">
                <p>
                  <strong>{customer.name}</strong> — {customer.phone}
                </p>
                <p>
                  {customer.area} · {customer.date} ·{' '}
                  {customer.billingMode === 'online' ? bt('online') : bt('offline')}
                  {location?.name ? ` · ${marathiName(location.name)}` : ''}
                  {invoiceNo ? ` · ${gstin ? bt('invoiceNoLabel') : bt('billNoLabel')} ${invoiceNo}` : ''}
                </p>
                <p>
                  {bt('billMadeByLabel')}: {customer.pocName}
                  {customer.paymentMethod
                    ? ` · ${bt('paymentMethodLabel')}: ${paymentMethodLabel(bt, customer.paymentMethod)}${selectedHandle ? ` (${selectedHandle.label})` : ''}`
                    : ''}
                </p>
              </div>

              {notes && (
                <p className="bill-notes-recap">
                  <strong>{bt('billNotesLabel')}:</strong> {notes}
                </p>
              )}

              {isMultiItem ? (
                // A multi-item order is ONE bill -- one items table, one
                // combined making charge, one total -- not a separate table
                // and total banner per item (that read as several stacked
                // bills). A custom masala's ingredients go under its own row,
                // unless a ready-made product is on the bill too.
                <div className="bill-summary-block">
                  <table className="bill-table">
                    <thead>
                      <tr>
                        <th>{bt('particulars')}</th>
                        <th>{bt('quantity')}</th>
                        <th>{bt('amount')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {itemBills.map((bill) => (
                        <Fragment key={bill.orderItemId}>
                          <tr className={listIngredients ? 'masala-row' : undefined}>
                            <td>
                              {bill.kind === 'product'
                                ? productName(bill)
                                : masalaTypeLabel(bt, bill.type, pricingConfig?.masala_types, 'mr')}
                              {detailsParts(bill.details, t).length > 0 && (
                                <div className="bill-item-details-inline">
                                  {detailsParts(bill.details, t).join(' · ')}
                                </div>
                              )}
                            </td>
                            <td>{billQty(bill)}</td>
                            <td>₹{bill.kind === 'product' ? bill.total : bill.ingredientsSubtotal}</td>
                          </tr>
                          {listIngredients &&
                            bill.lineItems.map((line) => (
                              <tr key={line.code} className="ingredient-row">
                                <td>{marathiIngredient(line.code, pricingConfig?.rate_card)}</td>
                                <td>
                                  {marathiQty(line.qty, line.unit)}
                                </td>
                                <td>₹{line.amount}</td>
                              </tr>
                            ))}
                        </Fragment>
                      ))}
                      {combinedMakingCharge > 0 && (
                        <tr className="making-charge-row">
                          <td colSpan={2}>{bt('finalMakingCharge')}</td>
                          <td>₹{combinedMakingCharge}</td>
                        </tr>
                      )}
                      {shippingBill && (
                        <tr className="making-charge-row">
                          <td colSpan={2}>{bt('shippingChargeLabel')}</td>
                          <td>₹{shippingBill.total}</td>
                        </tr>
                      )}
                      <tr className="total-row">
                        <td colSpan={2}>{bt('total')}</td>
                        <td>₹{grandTotal}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              ) : (
                itemBills.map((bill) => (
                  <div key={bill.orderItemId} className="bill-summary-block">
                    <h3>
                      {bill.kind === 'product'
                        ? `${productName(bill)} — ${billQty(bill)}`
                        : `${masalaTypeLabel(bt, bill.type, pricingConfig?.masala_types, 'mr')} ${billQty(bill)}`}
                    </h3>
                    {detailsParts(bill.details, t).length > 0 && (
                      <p className="bill-item-details">{detailsParts(bill.details, t).join(' · ')}</p>
                    )}
                    <table className="bill-table">
                      <thead>
                        <tr>
                          <th>{bt('particulars')}</th>
                          <th>{bt('quantity')}</th>
                          <th>{bt('amount')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bill.lineItems.map((line) => (
                          <tr key={line.code}>
                            <td>
                              {bill.kind === 'product'
                                ? productName(bill)
                                : marathiIngredient(line.code, pricingConfig?.rate_card)}
                            </td>
                            <td>
                              {marathiQty(line.qty, line.unit)}
                            </td>
                            <td>₹{line.amount}</td>
                          </tr>
                        ))}
                        {bill.kind !== 'product' && (
                          <>
                            <tr className="subtotal-row">
                              <td colSpan={2}>{bt('ingredientsSubtotal')}</td>
                              <td>₹{bill.ingredientsSubtotal}</td>
                            </tr>
                            <tr className="making-charge-row">
                              <td colSpan={2}>{bt('makingCharge')}</td>
                              <td>₹{bill.makingCharge}</td>
                            </tr>
                          </>
                        )}
                        {shippingBill && (
                          <tr className="making-charge-row">
                            <td colSpan={2}>{bt('shippingChargeLabel')}</td>
                            <td>₹{shippingBill.total}</td>
                          </tr>
                        )}
                        <tr className="total-row">
                          <td colSpan={2}>{bt('total')}</td>
                          <td>₹{grandTotal}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ))
              )}

              {isPartPayment && (
                <div className="bill-tax-breakup">
                  <div className="bill-tax-breakup-row">
                    <span>{bt('partPaymentPaidLabel')}</span>
                    <span>₹{customer.paidAmount}</span>
                  </div>
                  <div className="bill-tax-breakup-row">
                    <span>{bt('partPaymentDueLabel')}</span>
                    <span>₹{dueAmount}</span>
                  </div>
                </div>
              )}

              {gstBreakup && (
                <div className="bill-tax-breakup">
                  <div className="bill-tax-breakup-row">
                    <span>{bt('taxableValueLabel')}</span>
                    <span>₹{gstBreakup.taxableValue.toFixed(2)}</span>
                  </div>
                  <div className="bill-tax-breakup-row">
                    <span>{bt('cgstLabel')}</span>
                    <span>₹{gstBreakup.cgst.toFixed(2)}</span>
                  </div>
                  <div className="bill-tax-breakup-row">
                    <span>{bt('sgstLabel')}</span>
                    <span>₹{gstBreakup.sgst.toFixed(2)}</span>
                  </div>
                </div>
              )}

              {(businessInfo.address || businessInfo.follow_us) && (
                <div className="bill-footer">
                  {businessInfo.address && <p>{businessInfo.address}</p>}
                  {businessInfo.follow_us && (
                    <p>
                      {bt('followUsAt')}: {businessInfo.follow_us}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        <aside className="flex flex-col rounded-xl bg-primary shadow-xs ring-1 ring-secondary ring-inset xl:sticky xl:top-6">
          {showUpiQr && (
            <div className="flex flex-col items-center gap-3 border-b border-secondary px-5 py-5">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
                <QrCode01 className="size-4.5 shrink-0" />
                {t('scanToPayLabel')}
              </p>
              {upiQrUrl ? (
                <img src={upiQrUrl} alt={t('scanToPayLabel')} className="size-44 rounded-lg ring-1 ring-secondary" />
              ) : (
                <div className="flex size-44 items-center justify-center rounded-lg bg-secondary text-sm text-tertiary">
                  {t('loadingResults')}
                </div>
              )}
              <p className="text-lg font-bold text-primary tabular-nums">₹{grandTotal}</p>
              {paid ? (
                <span className="flex items-center gap-1.5 text-sm font-semibold text-success-primary">
                  <CheckCircle className="size-4 shrink-0" />
                  {t('paymentConfirmedLabel')}
                </span>
              ) : (
                <Button size="md" color="secondary" className="w-full" onClick={handleMarkPaid} isLoading={markingPaid}>
                  {t('markAsPaidButton')}
                </Button>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2 border-b border-secondary px-5 py-5">
            <Button
              size="lg"
              iconLeading={Printer}
              onClick={handlePrint}
              isDisabled={status !== 'ready'}
              className="w-full"
            >
              {t('printBill')}
            </Button>
            <Button
              size="lg"
              iconLeading={MessageChatCircle}
              onClick={handleShare}
              isDisabled={status !== 'ready' || linkPending}
              isLoading={status === 'generating' || (status === 'ready' && linkPending)}
              className="w-full"
            >
              {t('shareToWhatsapp')}
            </Button>
            {canShareImage && (
              <Button color="secondary" size="md" iconLeading={Image01} onClick={handleShareImage} isDisabled={status !== 'ready'} className="w-full">
                {t('shareImage')}
              </Button>
            )}
            {/* Shown before the click too: WhatsApp covers this page right after it. */}
            <p role="status" className="text-sm text-secondary">
              {t({ copied: 'billCopiedHint', textOnly: 'billTextOnlyHint' }[shareResult] || 'billPasteHint')}{' '}
              {shareResult && (
                <a href={chatUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                  {t('openWhatsapp')}
                </a>
              )}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button color="secondary" size="md" iconLeading={Image01} onClick={handleDownload} isDisabled={status !== 'ready'}>
                {t('downloadImage')}
              </Button>
              <Button color="secondary" size="md" iconLeading={File06} onClick={handleDownloadPdf} isLoading={pdfStatus === 'generating'}>
                {pdfStatus === 'generating' ? t('preparingPdf') : t('downloadPdf')}
              </Button>
            </div>
            {status === 'generating' && <p className="text-sm text-tertiary">{t('preparingImage')}</p>}
            {(status === 'error' || pdfStatus === 'error') && (
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-1.5 text-sm text-error-primary">
                  <AlertCircle className="size-4 shrink-0" />
                  {t('couldNotGenerateImage')}
                </p>
                {status === 'error' && (
                  <Button color="link-color" size="sm" onClick={generateImage}>
                    {t('retry')}
                  </Button>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1.5 border-b border-secondary px-5 py-5">
            <TextArea
              label={t('billNotesLabel')}
              value={notes}
              onChange={setNotes}
              placeholder={t('billNotesPlaceholder')}
              rows={3}
              hint={t('billNotesHint')}
            />
          </div>

          {status === 'ready' && imageUrl && (
            <div className="flex flex-col gap-2 px-5 py-5">
              <p className="text-sm font-medium text-secondary">{t('sharedImagePreview')}</p>
              <img src={imageUrl} alt="Generated bill preview" className="w-full rounded-lg ring-1 ring-secondary" />
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
