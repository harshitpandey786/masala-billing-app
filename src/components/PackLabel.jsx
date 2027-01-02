import { useMemo } from 'react';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { LABEL_PADDING, moduleSize, packSizeLabel, splitPackName } from '../packLabels.js';

// Every pack code of one length makes a barcode of (nearly) the same width.
export function barcodeBits(code) {
  const out = {};
  JsBarcode(out, code, { format: 'CODE128' });
  return out.encodings.map((e) => e.data).join('');
}

function QrSvg({ code, module }) {
  const { size, path } = useMemo(() => {
    const { modules } = QRCode.create(code, { errorCorrectionLevel: 'M' });
    let d = '';
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
    }
    return { size: modules.size, path: d };
  }, [code]);
  const mm = `${size * module}mm`;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} style={{ width: mm, height: mm }} shapeRendering="crispEdges" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

function BarcodeSvg({ code, module, height }) {
  const bits = useMemo(() => barcodeBits(code), [code]);
  const bars = [...bits.matchAll(/1+/g)].map((m) => `M${m.index} 0h${m[0].length}v1h-${m[0].length}z`).join('');
  return (
    <svg
      viewBox={`0 0 ${bits.length} 1`}
      preserveAspectRatio="none"
      style={{ width: `${bits.length * module}mm`, height: `${height}mm` }}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path d={bars} />
    </svg>
  );
}

// One sticker, in real millimetres (styles/labels.css). Used both for the
// on-screen preview and for printing, so what is shown is what comes out.
export default function PackLabel({ code, batch, product, size, codeType }) {
  const { base, pack } = splitPackName(product.name_en);
  const weight = packSizeLabel(batch.pack_size, batch.unit) || pack;
  const [y, m, d] = String(batch.made_on).slice(0, 10).split('-');
  const module = moduleSize(size, codeType, codeType === 'barcode' ? barcodeBits(code).length : 0);
  const text = Math.min(Math.max(size.height * 0.11, 2.4), 5, size.width * 0.065);
  const details = (
    <>
      <p className="pack-label-name">{base}</p>
      {weight && <p className="pack-label-weight">{weight}</p>}
    </>
  );
  const foot = (
    <p className="pack-label-foot">
      <b>{code}</b> <span>{`${d}/${m}/${y}`}</span>
    </p>
  );

  return (
    <div
      className={`pack-label pack-label-${codeType}`}
      style={{ width: `${size.width}mm`, height: `${size.height}mm`, padding: `${LABEL_PADDING}mm`, fontSize: `${text}mm` }}
    >
      {module && codeType === 'qr' && (
        <>
          <QrSvg code={code} module={module} />
          <div className="pack-label-text">
            {details}
            {foot}
          </div>
        </>
      )}
      {module && codeType === 'barcode' && (
        <>
          <div className="pack-label-line">{details}</div>
          <BarcodeSvg code={code} module={module} height={size.height * 0.4} />
          {foot}
        </>
      )}
    </div>
  );
}
