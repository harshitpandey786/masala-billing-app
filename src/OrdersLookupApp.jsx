import { useState } from 'react';
import { Lock01, Receipt, ShoppingCart01, Users01 } from '@untitledui/icons';
import AppShell from './components/shell/AppShell.jsx';
import PageHeader from './components/shell/PageHeader.jsx';
import OrdersList from './admin/OrdersList.jsx';
import ShopSidebarFooter from './components/shell/ShopSidebarFooter.jsx';
import LocationLogin from './steps/LocationLogin.jsx';
import { getStoredLocation, clearStoredLocation } from './locationSession.js';
import { useLanguage } from './i18n.jsx';

// Front-of-house "what's come in lately" view, read-only -- the same shop
// sign-in as billing and Customers, but scoped to this shop's own orders
// (unlike Customers, which is deliberately shared across shops). Deleting
// an order needs the shop's admin password, so that lives in Shop Admin
// instead of here.
export default function OrdersLookupApp() {
  const { t } = useLanguage();
  const [location, setLocation] = useState(getStoredLocation);

  if (!location) return <LocationLogin onLoggedIn={setLocation} />;

  function handleLogOut() {
    clearStoredLocation();
    setLocation(null);
  }

  const sections = [
    {
      label: t('appName'),
      items: [
        { label: t('backToBilling'), href: '/', icon: ShoppingCart01 },
        { label: t('customersNavLink'), href: '/customers', icon: Users01 },
        { label: t('ordersNavLink'), href: '/orders', icon: Receipt, current: true },
        { label: t('shopAdminLink'), href: '/shop-admin', icon: Lock01 },
      ],
    },
  ];

  return (
    <AppShell
      sections={sections}
      subtitle={t('ordersNavLink')}
      footer={<ShopSidebarFooter location={location} onLogOut={handleLogOut} />}
    >
      <PageHeader title={t('ordersNavLink')} description={location.name} />
      <div className="px-4 pt-6 pb-12 lg:px-8">
        <OrdersList locationId={location.id} />
      </div>
    </AppShell>
  );
}
