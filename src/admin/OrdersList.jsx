import { useEffect, useMemo, useState } from 'react';
import { RefreshCw01, Trash01 } from '@untitledui/icons';
import { Table, TableCard } from '@/components/application/table/table';
import { Badge } from '@/components/base/badges/badges';
import { Button } from '@/components/base/buttons/button';
import { supabase } from '../supabaseClient.js';
import { useLanguage } from '../i18n.jsx';
import { groupBillsIntoOrders } from '../reorder.js';
import { deleteOrderRows, restoreRows } from '../orderLogger.js';

const isoDay = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => isoDay(new Date(Date.now() - n * 86400000));

// One row per order (a checkout's bill rows grouped by `created_at`, same
// grouping reorder.js/BillLedgerTable.jsx already use), not one row per
// item -- for the shop/owner "what's come in lately" view requested
// alongside the Customers tab. Defaults to the last 30 days when no range
// is given. `locationId` scopes to one shop (Shop Admin, and the public
// per-shop /orders page); omitted, it shows every shop (owner /admin).
export default function OrdersList({
  locationId,
  locations = [],
  fromDate,
  toDate,
  canDelete = false,
  showDeleted = false,
}) {
  const { t, lang } = useLanguage();
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState(supabase ? 'loading' : 'not_configured');
  const [reloadToken, setReloadToken] = useState(0);
  const [confirmKey, setConfirmKey] = useState(null);
  const [workingKey, setWorkingKey] = useState(null);

  const effectiveFrom = fromDate || daysAgo(30);
  const effectiveTo = toDate || isoDay(new Date());

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    setStatus('loading');

    async function run() {
      let query = supabase
        .from('bills')
        .select('*')
        .gte('order_date', effectiveFrom)
        .lte('order_date', effectiveTo)
        .order('created_at', { ascending: false });
      if (locationId) query = query.eq('location_id', locationId);
      query = showDeleted ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null);

      const { data, error } = await query;
      if (cancelled) return;
      if (error) {
        console.error('Orders list failed', error);
        setStatus('error');
        return;
      }
      setRows(data || []);
      setStatus('ready');
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [locationId, effectiveFrom, effectiveTo, showDeleted, reloadToken]);

  const orders = useMemo(() => groupBillsIntoOrders(rows), [rows]);

  function shopLabel(locId) {
    return locations.find((loc) => loc.id === locId)?.name || t('unknownShopLabel');
  }

  const dateFormatter = new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN' : 'en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

  // Any custom-masala item in the order makes it "Custom" even if it's
  // mixed with ready-made products -- "Ready-made" only when every item in
  // the order is a scanned product. A manual shipping charge row (see
  // App.jsx's handleConfirmOrder) isn't either kind, so it's ignored here
  // rather than forcing the order into "Custom" on its own.
  const orderType = (order) =>
    order.rows.some((r) => r.kind !== 'product' && r.kind !== 'shipping' && !r.product_id) ? 'custom' : 'product';

  async function handleDelete(order) {
    setWorkingKey(order.key);
    await deleteOrderRows(order.rows.map((r) => r.id));
    setWorkingKey(null);
    setConfirmKey(null);
    setReloadToken((v) => v + 1);
  }

  async function handleRestore(order) {
    setWorkingKey(order.key);
    await restoreRows(order.rows.map((r) => r.id));
    setWorkingKey(null);
    setReloadToken((v) => v + 1);
  }

  return (
    <TableCard.Root>
      <TableCard.Header title={t('ordersNavLink')} badge={status === 'ready' ? String(orders.length) : undefined} />

      {status === 'not_configured' && <p className="px-4 py-6 text-sm text-tertiary md:px-6">{t('notConfigured')}</p>}
      {status === 'loading' && <p className="px-4 py-6 text-sm text-tertiary md:px-6">{t('loadingResults')}</p>}
      {status === 'error' && <p className="px-4 py-6 text-sm text-error-primary md:px-6">{t('loadError')}</p>}
      {status === 'ready' && orders.length === 0 && (
        <p className="px-4 py-6 text-sm text-tertiary md:px-6">{t('noOrdersFound')}</p>
      )}

      {status === 'ready' && orders.length > 0 && (
        <Table aria-label={t('ordersNavLink')}>
          <Table.Header>
            <Table.Head id="billNo" label={t('tableBillNo')} isRowHeader />
            <Table.Head id="date" label={t('date')} />
            <Table.Head id="customer" label={t('tableCustomer')} />
            {!locationId && <Table.Head id="shop" label={t('shopNameLabel')} className="max-md:hidden" />}
            <Table.Head id="type" label={t('orderTypeLabel')} className="max-md:hidden" />
            <Table.Head id="total" label={t('tableTotal')} />
            {(canDelete || showDeleted) && <Table.Head id="actions" />}
          </Table.Header>
          <Table.Body items={orders.map((o) => ({ ...o, id: o.key }))}>
            {(order) => {
              const first = order.rows[0];
              const billLabel = first.order_no || first.bill_no || '—';
              const isCustom = orderType(order) === 'custom';
              return (
                <Table.Row id={order.key}>
                  <Table.Cell className="font-medium whitespace-nowrap text-primary">{billLabel}</Table.Cell>
                  <Table.Cell className="whitespace-nowrap">
                    {order.orderDate ? dateFormatter.format(new Date(order.orderDate)) : '—'}
                  </Table.Cell>
                  <Table.Cell>
                    <div className="whitespace-nowrap">
                      <p className="text-sm font-medium text-primary">{first.customer_name}</p>
                      <p className="text-sm text-tertiary">{first.phone}</p>
                    </div>
                  </Table.Cell>
                  {!locationId && (
                    <Table.Cell className="max-md:hidden">{shopLabel(first.location_id)}</Table.Cell>
                  )}
                  <Table.Cell className="max-md:hidden">
                    <Badge size="sm" color={isCustom ? 'brand' : 'gray'} type="color">
                      {isCustom ? t('orderTypeCustom') : t('orderTypeReadyMade')}
                    </Badge>
                  </Table.Cell>
                  <Table.Cell className="font-medium whitespace-nowrap text-primary tabular-nums">
                    {inr(order.total)}
                  </Table.Cell>
                  {(canDelete || showDeleted) && (
                    <Table.Cell className="px-4">
                      <div className="flex justify-end gap-2">
                        {showDeleted && (
                          <Button
                            size="sm"
                            color="secondary"
                            iconLeading={RefreshCw01}
                            isLoading={workingKey === order.key}
                            onClick={() => handleRestore(order)}
                          >
                            {t('restore')}
                          </Button>
                        )}
                        {canDelete && !showDeleted && confirmKey === order.key && (
                          <>
                            <Button size="sm" color="primary-destructive" isLoading={workingKey === order.key} onClick={() => handleDelete(order)}>
                              {t('confirmDelete')}
                            </Button>
                            <Button size="sm" color="secondary" onClick={() => setConfirmKey(null)}>
                              {t('cancel')}
                            </Button>
                          </>
                        )}
                        {canDelete && !showDeleted && confirmKey !== order.key && (
                          <Button
                            size="sm"
                            color="secondary-destructive"
                            iconLeading={Trash01}
                            aria-label={t('deleteOrder')}
                            onClick={() => setConfirmKey(order.key)}
                          />
                        )}
                      </div>
                    </Table.Cell>
                  )}
                </Table.Row>
              );
            }}
          </Table.Body>
        </Table>
      )}
    </TableCard.Root>
  );
}
