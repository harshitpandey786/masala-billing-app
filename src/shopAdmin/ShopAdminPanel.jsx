import { useState } from 'react';
import { Lock01 } from '@untitledui/icons';
import { Button } from '@/components/base/buttons/button';
import PageHeader from '../components/shell/PageHeader.jsx';
import ShopAdminLogin from './ShopAdminLogin.jsx';
import AdminPricing from '../admin/AdminPricing.jsx';
import ShopProductPricing from './ShopProductPricing.jsx';
import Batches from '../admin/Batches.jsx';
import OrdersList from '../admin/OrdersList.jsx';
import CustomerList from '../admin/CustomerList.jsx';
import CustomerDetail from '../admin/CustomerDetail.jsx';
import { deleteCustomerBills, restoreCustomerBills } from '../orderLogger.js';
import { useLanguage } from '../i18n.jsx';

// The shop's own pricing/product-price editor, opened from the shop app's
// sidebar. It sits behind a second, shop-specific password (separate from the
// billing login every counter employee uses) and is always scoped to the shop
// already logged in on this device -- there is no shop picker and no way to
// reach another shop's prices or the owner's dashboard from here.
//
// The unlock lives only in this component's state, never in storage: leaving
// the section, reloading, or pressing Lock all close it again, so a shared
// counter computer doesn't stay unlocked for the next person.
const SECTIONS = ['pricing', 'batches', 'orders', 'customers'];
const SECTION_LABEL = { pricing: 'pricingManagerTitle', batches: 'batchesTitle', orders: 'ordersNavLink', customers: 'customersNavLink' };

export default function ShopAdminPanel({ location }) {
  const { t } = useLanguage();
  const [authed, setAuthed] = useState(false);
  const [section, setSection] = useState('pricing');
  const [selectedPhone, setSelectedPhone] = useState(null);

  return (
    <>
      <PageHeader
        title={t('shopAdminTitle')}
        description={location.name}
        actions={
          authed && (
            <Button color="secondary" iconLeading={Lock01} onClick={() => setAuthed(false)}>
              {t('lockShopAdmin')}
            </Button>
          )
        }
      />

      <div className="flex flex-col gap-6 px-4 pt-6 pb-12 lg:px-8">
        {authed ? (
          <>
            <div role="tablist" className="flex w-fit flex-wrap gap-1 rounded-xl bg-primary p-1 shadow-xs ring-1 ring-secondary ring-inset">
              {SECTIONS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={section === id}
                  onClick={() => {
                    setSection(id);
                    setSelectedPhone(null);
                  }}
                  className={
                    section === id
                      ? 'rounded-lg bg-brand-solid px-3.5 py-2 text-sm font-semibold text-white shadow-sm'
                      : 'rounded-lg px-3.5 py-2 text-sm font-semibold text-tertiary hover:bg-secondary hover:text-secondary'
                  }
                >
                  {t(SECTION_LABEL[id])}
                </button>
              ))}
            </div>

            {section === 'pricing' && (
              <>
                <AdminPricing key={location.id} locationId={location.id} />
                <ShopProductPricing key={location.id} locationId={location.id} />
              </>
            )}

            {section === 'batches' && <Batches key={location.id} locationId={location.id} />}

            {section === 'orders' && <OrdersList key={location.id} locationId={location.id} canDelete />}

            {section === 'customers' && (
              selectedPhone ? (
                <CustomerDetail
                  phone={selectedPhone}
                  demoMode={false}
                  onBack={() => setSelectedPhone(null)}
                  location={location}
                  onDeleteCustomer={(phone) => deleteCustomerBills(phone, { locationId: location.id })}
                />
              ) : (
                <CustomerList
                  key={location.id}
                  demoMode={false}
                  showStats={false}
                  onSelectCustomer={setSelectedPhone}
                  onDeleteCustomer={(phone) => deleteCustomerBills(phone, { locationId: location.id })}
                  onRestoreCustomer={(phone) => restoreCustomerBills(phone, { locationId: location.id })}
                />
              )
            )}
          </>
        ) : (
          <div className="flex min-h-[65vh] items-center justify-center">
            <ShopAdminLogin location={location} onUnlock={() => setAuthed(true)} />
          </div>
        )}
      </div>
    </>
  );
}
