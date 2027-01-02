import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, XClose } from '@untitledui/icons';
import { Dialog, Modal, ModalOverlay } from '@/components/application/modals/modal';
import { Button } from '@/components/base/buttons/button';
import { ButtonUtility } from '@/components/base/buttons/button-utility';
import { ButtonGroup, ButtonGroupItem } from '@/components/base/button-group/button-group';
import { Input } from '@/components/base/input/input';
import { NativeSelect } from '@/components/base/select/select-native';
import { SELECTED_BRAND_BUTTON_GROUP } from '../components/LanguageToggle.jsx';
import PackLabel, { barcodeBits } from '../components/PackLabel.jsx';
import { useLanguage } from '../i18n.jsx';
import { LABEL_SIZES, chunk, moduleSize, packCode, packCodes } from '../packLabels.js';

// The roll in the printer rarely changes, so it's remembered on this computer.
const SETTINGS_KEY = 'shindraj_label_settings';
const DEFAULTS = { sizeId: '50x25', across: 1, gap: 2, codeType: 'qr' };

function readSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) };
  } catch {
    return DEFAULTS;
  }
}

/** Prints a batch's stickers, or any run of them, on the browser's printer. */
export default function BatchLabels({ batch, product, onClose }) {
  const { t } = useLanguage();
  const [settings, setSettings] = useState(readSettings);
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState(String(batch.quantity));

  const size = LABEL_SIZES.find((s) => s.id === settings.sizeId) || LABEL_SIZES[0];
  const { across, codeType } = settings;
  const gap = Math.min(Math.max(Number(settings.gap) || 0, 0), 20);
  const first = Number(from);
  const last = Number(to);
  const rangeOk = Number.isInteger(first) && Number.isInteger(last) && first >= 1 && last >= first && last <= batch.quantity;
  const sampleCode = packCode(batch.batch_no, rangeOk ? first : 1);
  const fits = moduleSize(size, codeType, codeType === 'barcode' ? barcodeBits(sampleCode).length : 0) != null;
  const codes = rangeOk && fits ? packCodes(batch.batch_no, first, last) : [];
  const pageWidth = across * size.width + (across - 1) * gap;
  const labelProps = { batch, product, size, codeType };

  function change(patch) {
    const next = { ...settings, ...patch };
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // localStorage unavailable -- the choice just isn't remembered.
    }
  }

  return (
    <>
      <ModalOverlay isOpen isDismissable onOpenChange={(open) => !open && onClose()}>
        <Modal className="max-w-xl">
          <Dialog aria-label={t('printLabels')}>
            <div className="flex flex-col gap-5 p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-primary">{t('printLabels')}</h2>
                  <p className="text-sm text-tertiary">
                    {batch.batch_no} · {product.name_en}
                  </p>
                </div>
                <ButtonUtility size="sm" color="tertiary" icon={XClose} tooltip={t('close')} onClick={onClose} />
              </div>

              <div className="flex justify-center overflow-x-auto rounded-xl bg-secondary p-5 ring-1 ring-secondary ring-inset">
                {fits ? (
                  <div className="rounded shadow-md">
                    <PackLabel code={sampleCode} {...labelProps} />
                  </div>
                ) : (
                  <p className="text-sm text-error-primary">{t('labelTooSmall')}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <NativeSelect
                  size="sm"
                  label={t('labelSizeLabel')}
                  value={size.id}
                  onChange={(e) => change({ sizeId: e.target.value })}
                  options={LABEL_SIZES.map((s) => ({ value: s.id, label: `${s.width} × ${s.height} mm` }))}
                />
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-secondary">{t('codeTypeLabel')}</span>
                  <ButtonGroup
                    size="sm"
                    aria-label={t('codeTypeLabel')}
                    selectedKeys={[codeType]}
                    onSelectionChange={(keys) => {
                      const next = [...keys][0];
                      if (next) change({ codeType: String(next) });
                    }}
                  >
                    <ButtonGroupItem id="qr" className={SELECTED_BRAND_BUTTON_GROUP}>
                      {t('codeTypeQr')}
                    </ButtonGroupItem>
                    <ButtonGroupItem id="barcode" className={SELECTED_BRAND_BUTTON_GROUP}>
                      {t('codeTypeBarcode')}
                    </ButtonGroupItem>
                  </ButtonGroup>
                </div>
                <NativeSelect
                  size="sm"
                  label={t('labelsAcross')}
                  value={String(across)}
                  onChange={(e) => change({ across: Number(e.target.value) })}
                  options={['1', '2', '3', '4'].map((n) => ({ value: n, label: n }))}
                />
                {across > 1 && (
                  <Input size="sm" type="number" label={t('labelGap')} value={String(settings.gap)} onChange={(v) => change({ gap: v })} />
                )}
              </div>

              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-4">
                  <Input size="sm" type="number" label={t('printFrom')} value={from} onChange={setFrom} isInvalid={!rangeOk} />
                  <Input size="sm" type="number" label={t('printTo')} value={to} onChange={setTo} isInvalid={!rangeOk} />
                </div>
                {rangeOk ? (
                  <p className="text-sm text-tertiary">{t('printRangeHint')}</p>
                ) : (
                  <p className="text-sm text-error-primary">{t('printRangeInvalid').replace('{max}', batch.quantity)}</p>
                )}
              </div>

              <div className="flex flex-col gap-2 border-t border-secondary pt-5">
                <Button size="lg" iconLeading={Printer} isDisabled={codes.length === 0} onClick={() => window.print()}>
                  {t('printLabelCount').replace('{count}', codes.length)}
                </Button>
                <p className="text-sm text-tertiary">{t('printDialogHint')}</p>
              </div>
            </div>
          </Dialog>
        </Modal>
      </ModalOverlay>

      {createPortal(
        <div className="label-sheet" lang="en">
          <style>{`@page { size: ${pageWidth}mm ${size.height}mm; margin: 0; }`}</style>
          {chunk(codes, across).map((row) => (
            <div key={row[0]} className="label-row" style={{ width: `${pageWidth}mm`, height: `${size.height}mm`, gap: `${gap}mm` }}>
              {row.map((code) => (
                <PackLabel key={code} code={code} {...labelProps} />
              ))}
            </div>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}
