import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import AdminApp from './admin/AdminApp.jsx';
import CustomerLookupApp from './CustomerLookupApp.jsx';
import OrdersLookupApp from './OrdersLookupApp.jsx';
import ScanPage from './ScanPage.jsx';
import { LanguageProvider } from './i18n.jsx';
import { ADMIN_ON_SHOP_SITE, isAdminHost } from './siteConfig.js';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/inter'; // printed bills keep Inter, see bill-print.css
import '@fontsource-variable/noto-sans-devanagari';
import './styles/app.css';

const path = window.location.pathname;
const page = isAdminHost()
  ? 'admin'
  : path.startsWith('/admin') && ADMIN_ON_SHOP_SITE
    ? 'admin'
    : path.startsWith('/customers')
      ? 'customers'
      : path.startsWith('/orders')
        ? 'orders'
        : path.startsWith('/scan')
          ? 'scan'
          : 'billing'; // includes old /shop-admin links: App opens its Shop Admin section

const PAGES = {
  admin: AdminApp,
  customers: CustomerLookupApp,
  orders: OrdersLookupApp,
  billing: App,
  scan: ScanPage,
};
const Page = PAGES[page];

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <LanguageProvider>
      <Page />
    </LanguageProvider>
  </StrictMode>
);
