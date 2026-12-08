import { Fragment, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle, Plus, XClose } from '@untitledui/icons';
import { Badge } from '@/components/base/badges/badges';
import { Button } from '@/components/base/buttons/button';
import { Input } from '@/components/base/input/input';
import { Toggle } from '@/components/base/toggle/toggle';
import { supabase } from '../supabaseClient.js';
import { seedShopPricing } from '../seedShopPricing.js';
import { useLanguage } from '../i18n.jsx';

// Owner-only setup for the shop logins used by LocationLogin.jsx -- one
// shared username/password per physical shop, done once per shop rather
// than per staff member (confirmed with the client). Same inline-edit
// pattern as the rest of /admin.
//
// A plain <table> rather than Untitled's react-aria Table: every cell holds a
// text input, and a grid's keyboard navigation/typeahead would fight typing.
export default function AdminLocations({ onChanged }) {
  const { t } = useLanguage();
  const [locations, setLocations] = useState([]);
  const [status, setStatus] = useState(supabase ? 'loading' : 'not_configured');
  const [savedFlash, setSavedFlash] = useState('');
  const [edits, setEdits] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newLocation, setNewLocation] = useState({
    name: '',
    code: '',
    login_username: '',
    login_password: '',
    admin_password: '',
    gstin: '',
    upi_vpa: '',
    is_online: false,
  });
  const [addError, setAddError] = useState('');
  const [saveErrors, setSaveErrors] = useState({});

  async function loadAll() {
    if (!supabase) return;
    setStatus('loading');
    const { data, error } = await supabase.from('locations').select('*').order('created_at');
    if (error) {
      console.error('Failed to load locations', error);
      setStatus('error');
      return;
    }
    setLocations(data || []);
    setStatus('ready');
  }

  useEffect(() => {
    loadAll();
  }, []);

  function flash() {
    setSavedFlash(t('saved'));
    setTimeout(() => setSavedFlash(''), 1500);
  }

  function fieldFor(loc, field) {
    return edits[loc.id]?.[field] !== undefined ? edits[loc.id][field] : loc[field] ?? '';
  }
  function isOnlineFor(loc) {
    return edits[loc.id]?.is_online !== undefined ? edits[loc.id].is_online : !!loc.is_online;
  }
  function setField(id, field, value) {
    setEdits((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  }
  function isDirty(loc) {
    const e = edits[loc.id];
    if (!e) return false;
    return Object.entries(e).some(([k, v]) => String(v) !== String(loc[k] ?? ''));
  }

  async function saveRow(loc) {
    const e = edits[loc.id];
    if (!e) return;
    setSavingId(loc.id);
    setSaveErrors((prev) => ({ ...prev, [loc.id]: '' }));
    const { error } = await supabase.from('locations').update(e).eq('id', loc.id);
    setSavingId(null);
    if (error) {
      console.error('Failed to save location', error);
      setSaveErrors((prev) => ({ ...prev, [loc.id]: error.message }));
      return;
    }
    setEdits((prev) => {
      const next = { ...prev };
      delete next[loc.id];
      return next;
    });
    loadAll();
    flash();
    onChanged?.();
  }

  async function addLocation() {
    setAddError('');
    if (!newLocation.name.trim() || !newLocation.login_username.trim() || !newLocation.login_password.trim()) {
      setAddError(t('locationFieldsRequired'));
      return;
    }
    const { data, error } = await supabase
      .from('locations')
      .insert({
        name: newLocation.name.trim(),
        code: newLocation.code.trim().toUpperCase() || null,
        login_username: newLocation.login_username.trim(),
        login_password: newLocation.login_password,
        admin_password: newLocation.admin_password.trim() || null,
        gstin: newLocation.gstin.trim() || null,
        upi_vpa: newLocation.upi_vpa.trim() || null,
        is_online: newLocation.is_online,
      })
      .select('id')
      .single();
    if (error) {
      setAddError(error.message);
      return;
    }
    setNewLocation({
      name: '',
      code: '',
      login_username: '',
      login_password: '',
      admin_password: '',
      gstin: '',
      upi_vpa: '',
      is_online: false,
    });
    setShowAddForm(false);
    loadAll();
    flash();
    onChanged?.();
    // Best-effort, after the shop itself is already saved and shown as
    // added -- a slow or failed copy never blocks or undoes the add.
    if (data?.id) seedShopPricing(data.id);
  }

  if (status === 'not_configured') return null;

  const cellInput = (loc, field, placeholder) => (
    <Input
      size="sm"
      aria-label={placeholder}
      placeholder={placeholder}
      value={String(fieldFor(loc, field))}
      onChange={(v) => setField(loc.id, field, v)}
      className="min-w-36"
    />
  );

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl bg-primary shadow-xs ring-1 ring-secondary ring-inset">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-secondary px-5 py-5 lg:px-6">
        <div className="flex items-center gap-2">
          <p className="text-xl font-bold text-primary">{t('shopsTableTitle')}</p>
          {status === 'ready' && (
            <Badge size="sm" color="gray" type="modern">
              {locations.length}
            </Badge>
          )}
          {savedFlash && (
            <span className="flex items-center gap-1 text-sm font-medium text-success-primary">
              <CheckCircle className="size-4" />
              {savedFlash}
            </span>
          )}
        </div>
        <Button
          size="sm"
          color={showAddForm ? 'secondary' : 'primary'}
          iconLeading={showAddForm ? XClose : Plus}
          onClick={() => setShowAddForm((v) => !v)}
        >
          {showAddForm ? t('cancel') : t('addShop')}
        </Button>
      </div>

      {status === 'loading' && <p className="px-5 py-6 text-sm text-tertiary">{t('loadingResults')}</p>}
      {status === 'error' && <p className="px-5 py-6 text-sm text-error-primary">{t('loadError')}</p>}

      {status === 'ready' && showAddForm && (
        <div className="flex flex-col gap-3 border-b border-secondary bg-secondary px-5 py-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Input
              size="sm"
              label={t('shopNameLabel')}
              placeholder={t('shopNamePlaceholder')}
              value={newLocation.name}
              onChange={(v) => setNewLocation({ ...newLocation, name: v })}
            />
            <Input
              size="sm"
              label={t('shopCodeLabel')}
              placeholder={t('shopCodePlaceholder')}
              value={newLocation.code}
              onChange={(v) => setNewLocation({ ...newLocation, code: v.toUpperCase() })}
            />
            <Input
              size="sm"
              label={t('shopUsername')}
              value={newLocation.login_username}
              onChange={(v) => setNewLocation({ ...newLocation, login_username: v })}
            />
            <Input
              size="sm"
              label={t('password')}
              value={newLocation.login_password}
              onChange={(v) => setNewLocation({ ...newLocation, login_password: v })}
            />
            <Input
              size="sm"
              label={t('shopAdminPasswordLabel')}
              placeholder={t('shopAdminPasswordPlaceholder')}
              value={newLocation.admin_password}
              onChange={(v) => setNewLocation({ ...newLocation, admin_password: v })}
            />
            <Input
              size="sm"
              label={t('gstinLabel')}
              placeholder={t('gstinPlaceholder')}
              value={newLocation.gstin}
              onChange={(v) => setNewLocation({ ...newLocation, gstin: v })}
            />
            <Input
              size="sm"
              label={t('upiVpaLabel')}
              placeholder={t('upiVpaPlaceholder')}
              value={newLocation.upi_vpa}
              onChange={(v) => setNewLocation({ ...newLocation, upi_vpa: v })}
            />
            <Toggle
              size="md"
              label={t('isOnlineShopLabel')}
              isSelected={newLocation.is_online}
              onChange={(v) => setNewLocation({ ...newLocation, is_online: v })}
            />
          </div>
          <p className="text-xs text-tertiary">{t('isOnlineShopHint')}</p>
          <div className="flex items-center gap-3">
            <Button size="sm" iconLeading={Plus} onClick={addLocation}>
              {t('addItem')}
            </Button>
            {addError && <p className="text-sm text-error-primary">{addError}</p>}
          </div>
        </div>
      )}

      {status === 'ready' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-secondary">
              <tr className="border-b border-secondary">
                {[
                  t('shopNameLabel'),
                  t('shopCodeLabel'),
                  t('shopUsername'),
                  t('password'),
                  t('shopAdminPasswordLabel'),
                  t('gstinLabel'),
                  t('upiVpaLabel'),
                  t('isOnlineShopLabel'),
                ].map((h) => (
                  <th key={h} className="px-5 py-3 text-xs font-semibold whitespace-nowrap text-quaternary">
                    {h}
                  </th>
                ))}
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody>
              {locations.map((loc) => (
                <Fragment key={loc.id}>
                  <tr className="border-b border-secondary last:border-b-0">
                    <td className="px-5 py-3">{cellInput(loc, 'name', t('shopNameLabel'))}</td>
                    <td className="px-5 py-3">
                      <Input
                        size="sm"
                        aria-label={t('shopCodeLabel')}
                        placeholder={t('shopCodePlaceholder')}
                        value={String(fieldFor(loc, 'code'))}
                        onChange={(v) => setField(loc.id, 'code', v.toUpperCase())}
                        className="min-w-24"
                      />
                    </td>
                    <td className="px-5 py-3">{cellInput(loc, 'login_username', t('shopUsername'))}</td>
                    <td className="px-5 py-3">{cellInput(loc, 'login_password', t('password'))}</td>
                    <td className="px-5 py-3">{cellInput(loc, 'admin_password', t('shopAdminPasswordPlaceholder'))}</td>
                    <td className="px-5 py-3">{cellInput(loc, 'gstin', t('gstinPlaceholder'))}</td>
                    <td className="px-5 py-3">{cellInput(loc, 'upi_vpa', t('upiVpaPlaceholder'))}</td>
                    <td className="px-5 py-3">
                      <Toggle
                        size="sm"
                        aria-label={t('isOnlineShopLabel')}
                        isSelected={isOnlineFor(loc)}
                        onChange={(v) => setField(loc.id, 'is_online', v)}
                      />
                    </td>
                    <td className="px-5 py-3 text-right">
                      {isDirty(loc) && (
                        <Button size="sm" color="secondary" onClick={() => saveRow(loc)} isDisabled={savingId === loc.id}>
                          {t('save')}
                        </Button>
                      )}
                    </td>
                  </tr>
                  {saveErrors[loc.id] && (
                    <tr className="border-b border-secondary bg-error-primary last:border-b-0">
                      <td colSpan={9} className="px-5 py-2">
                        <p className="flex items-center gap-2 text-sm text-error-primary">
                          <AlertCircle className="size-4 shrink-0" />
                          {saveErrors[loc.id]}
                        </p>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
