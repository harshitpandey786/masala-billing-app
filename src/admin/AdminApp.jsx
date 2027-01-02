import { useEffect, useState } from 'react';
import { BarChartSquare02, Building07, LogOut01, Package, QrCode01, Receipt, ShoppingCart01, Tag03, Users01 } from '@untitledui/icons';
import { Button } from '@/components/base/buttons/button';
import AppShell from '../components/shell/AppShell.jsx';
import AdminLogin from './AdminLogin.jsx';
import AdminDashboard from './AdminDashboard.jsx';
import LanguageToggle from '../components/LanguageToggle.jsx';
import { useLanguage } from '../i18n.jsx';
import { INVENTORY_ENABLED, shopUrl } from '../siteConfig.js';

const SESSION_KEY = 'shindraj_admin_ok';

export default function AdminApp() {
  const { t } = useLanguage();
  const [view, setView] = useState('overview');
  const [authed, setAuthed] = useState(() => {
    try {
      return sessionStorage.getItem(SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });

  function handleUnlock() {
    try {
      sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // sessionStorage unavailable -- auth just won't persist across reloads.
    }
    setAuthed(true);
  }

  function handleLogOut() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    setAuthed(false);
  }

  const viewItem = (id, label, icon) => ({
    label,
    icon,
    onClick: () => setView(id),
    current: view === id,
  });

  useEffect(() => {
    document.title = `Shindraj Masale — ${t('ownerDashboardTitle')}`;
  }, [t]);

  // Before the password, show only the sign-in card: no sidebar, so the
  // dashboard's sections aren't hinted at to someone who can't open them.
  if (!authed) return <AdminLogin onUnlock={handleUnlock} />;

  const sections = [
    {
      label: t('adminNavOwner'),
      items: [
        viewItem('overview', t('analyticsTitle'), BarChartSquare02),
        viewItem('orders', t('ordersNavLink'), Receipt),
        viewItem('customers', t('customersNavLink'), Users01),
        viewItem('pricing', t('pricingManagerTitle'), Tag03),
        viewItem('products', t(INVENTORY_ENABLED ? 'productsManagerTitle' : 'productsOnlyTitle'), Package),
        viewItem('batches', t('batchesTitle'), QrCode01),
        viewItem('shops', t('locationsManagerTitle'), Building07),
      ],
    },
    {
      label: t('adminNavLinks'),
      items: [{ label: t('backToBilling'), href: shopUrl('/'), icon: ShoppingCart01 }],
    },
  ];

  return (
    <AppShell
      subtitle={t('ownerDashboardTitle')}
      sections={sections}
      footer={
        <>
          <LanguageToggle />
          <Button size="sm" color="secondary" iconLeading={LogOut01} onClick={handleLogOut}>
            {t('logOut')}
          </Button>
        </>
      }
    >
      <AdminDashboard view={view} onLogOut={handleLogOut} />
    </AppShell>
  );
}
