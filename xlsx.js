// Minimal XLSX writer for the browser (no libraries): stored ZIP, inline strings, one styled sheet with the Yollar logo.
// Same look as the local prototype's export: title, subtitle, lime bar, dark header, red/grey rows, totals, filter, frozen header.
'use strict';
(function () {
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  const enc = new TextEncoder();
  function zip(files) { // [[name, string|Uint8Array]] → Blob (stored, no compression)
    const parts = [], central = []; let off = 0;
    for (const [name, content] of files) {
      const data = typeof content === 'string' ? enc.encode(content) : content, nb = enc.encode(name), crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nb.length, true);
      parts.push(lh, nb, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nb.length, true); ch.setUint32(42, off, true);
      central.push(ch, nb); off += 30 + nb.length + data.length;
    }
    const cdLen = central.reduce((a, p) => a + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdLen, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, end], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = i => String.fromCharCode(65 + i);
  // column types: L text left, C center, D direction (center, bold), I integer, H hours 0.0 (muted), T date/time
  const CT = ['L', 'C', 'D', 'I', 'H', 'T'];
  const RK = ['n', 'r', 'g', 't']; // normal, red (long stop), grey (offline), total
  const NUMFMT = { I: 164, H: 165 };
  function buildStyles() {
    const fonts = [
      '<font><sz val="10.5"/><color rgb="FF1F2A22"/><name val="Calibri"/></font>',
      '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
      '<font><b/><sz val="16"/><color rgb="FF0D2615"/><name val="Calibri"/></font>',
      '<font><b/><sz val="10.5"/><color rgb="FF0D2615"/><name val="Calibri"/></font>',
      '<font><i/><sz val="9.5"/><color rgb="FF6F7D72"/><name val="Calibri"/></font>',
      '<font><sz val="9.5"/><color rgb="FF8A968C"/><name val="Calibri"/></font>',
      '<font><b/><sz val="12"/><color rgb="FF1F2A22"/><name val="Segoe UI Symbol"/></font>',
    ];
    const fill = c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`;
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', fill('0D2615'), fill('FADAD4'), fill('E4E7E5'), fill('E2F6D6'), fill('3FB52A')];
    const b = c => `<left style="thin"><color rgb="FF${c}"/></left><right style="thin"><color rgb="FF${c}"/></right><top style="thin"><color rgb="FF${c}"/></top><bottom style="thin"><color rgb="FF${c}"/></bottom>`;
    const borders = ['<border/>', `<border>${b('D5DDD6')}</border>`,
      '<border><left style="thin"><color rgb="FFD5DDD6"/></left><right style="thin"><color rgb="FFD5DDD6"/></right><top style="medium"><color rgb="FF3FB52A"/></top><bottom style="thin"><color rgb="FFD5DDD6"/></bottom></border>',
      `<border>${b('2A4A33')}</border>`];
    const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    const xf = (font, fillId, border, h, numFmt, wrap) => xfs.push(`<xf numFmtId="${numFmt || 0}" fontId="${font}" fillId="${fillId}" borderId="${border}" applyFont="1" applyFill="1" applyBorder="1"${numFmt ? ' applyNumberFormat="1"' : ''} applyAlignment="1"><alignment horizontal="${h}" vertical="center"${wrap ? ' wrapText="1"' : ''} indent="${h === 'center' ? 0 : 1}"/></xf>`) - 1;
    const X = {};
    for (const [ri, rk] of RK.entries()) for (const ct of CT) {
      const fillId = [0, 3, 4, 5][ri], border = rk === 't' ? 2 : 1;
      const font = rk === 't' ? 3 : ct === 'D' ? 6 : ct === 'H' ? 5 : 0;
      const h = ct === 'C' || ct === 'D' ? 'center' : ct === 'I' || ct === 'H' ? 'right' : 'left';
      X[rk + ct] = xf(font, fillId, border, h, NUMFMT[ct]);
    }
    X.head = xf(1, 2, 3, 'left', 0, true);
    X.title = xf(2, 0, 0, 'left');
    X.sub = xf(4, 0, 0, 'left');
    X.bar = xf(0, 6, 0, 'left');
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="0.0"/></numFmts><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs></styleSheet>`;
    return { X, xml };
  }
  const STY = buildStyles();
  const textLen = (v, ct) => ct === 'I' && typeof v === 'number' ? v.toLocaleString('en-US').length : ct === 'H' && typeof v === 'number' ? v.toFixed(1).length : String(v ?? '').length;

  // cols: [{h, t, min?}], rows: arrays, rowKinds: 'n'|'r'|'g', totals: array or null, logo: Uint8Array (PNG 400×132) or null
  function build(title, subtitle, cols, rows, rowKinds, totals, logo) {
    const X = STY.X, n = cols.length, lastCol = colName(n - 1);
    let r = 1, sd = '';
    const cell = (c, v, s) => (v === '' || v === null || v === undefined)
      ? `<c r="${colName(c)}${r}" s="${s}"/>`
      : typeof v === 'number' ? `<c r="${colName(c)}${r}" s="${s}"><v>${v}</v></c>`
      : `<c r="${colName(c)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    const fullRow = (v, s, ht) => { sd += `<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${cell(0, v, s)}${Array.from({ length: n - 1 }, (_, i) => cell(i + 1, '', s)).join('')}</row>`; r++; };
    fullRow(title, X.title, 30);
    fullRow(subtitle, X.sub, 18);
    fullRow('', X.bar, 4);
    const hr = r;
    sd += `<row r="${r}" ht="32" customHeight="1">${cols.map((c, i) => cell(i, c.h, X.head)).join('')}</row>`; r++;
    rows.forEach((row, k) => { const rk = rowKinds[k] || 'n'; sd += `<row r="${r}" ht="18" customHeight="1">${row.map((v, i) => cell(i, v, X[rk + cols[i].t])).join('')}</row>`; r++; });
    const lastData = Math.max(hr, r - 1);
    if (totals) { sd += `<row r="${r}" ht="20" customHeight="1">${totals.map((v, i) => cell(i, v, X['t' + cols[i].t])).join('')}</row>`; r++; }
    const widths = cols.map((c, i) => {
      const words = String(c.h).split(' '), headW = Math.max(Math.max(...words.map(w => w.length)), Math.ceil(String(c.h).length / 2) + 1) * 1.3 + 6;
      const dataW = Math.max(0, ...rows.map(row => textLen(row[i], c.t)), totals ? textLen(totals[i], c.t) : 0) * (c.t === 'D' ? 2 : 1.1) + 3;
      return Math.min(45, Math.max(c.min || 6, headW, dataW));
    });
    const colsXml = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(1)}" customWidth="1"/>`).join('');
    const merges = [1, 2, 3].map(k => `<mergeCell ref="A${k}:${colName(n - 1 - (k === 1 ? 2 : 0))}${k}"/>`).join('');
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="100"><pane ySplit="${hr}" topLeftCell="A${hr + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${hr + 1}" sqref="A${hr + 1}"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${colsXml}</cols><sheetData>${sd}</sheetData><autoFilter ref="A${hr}:${lastCol}${lastData}"/><mergeCells count="3">${merges}</mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;L&amp;8Yollar GPS · Dispeçer hesabatı&amp;R&amp;8Səhifə &amp;P / &amp;N</oddFooter></headerFooter>${logo ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
    const lh = 34, lw = Math.round(lh * 400 / 132), emu = 9525;
    const drawing = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>${n - 2}</xdr:col><xdr:colOff>${Math.max(0, Math.round((widths[n - 2] + widths[n - 1]) * 7 - lw - 8) * emu)}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>${4 * emu}</xdr:rowOff></xdr:from><xdr:ext cx="${lw * emu}" cy="${lh * emu}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Yollar"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${lw * emu}" cy="${lh * emu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const files = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${logo ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}</Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets><sheet name="Hesabat" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Hesabat!$A$${hr}:$${lastCol}$${lastData}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">Hesabat!$${hr}:$${hr}</definedName></definedNames></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/worksheets/sheet1.xml', sheet],
      ['xl/styles.xml', STY.xml],
    ];
    if (logo) files.push(
      ['xl/worksheets/_rels/sheet1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`],
      ['xl/drawings/drawing1.xml', drawing],
      ['xl/drawings/_rels/drawing1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/image" Target="../media/image1.png"/></Relationships>`],
      ['xl/media/image1.png', logo]);
    return zip(files);
  }
  window.XLSX_MINI = { build };
})();
