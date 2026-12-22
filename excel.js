/* Xuất Excel – giữ nguyên cách điền mẫu của bản cũ (V70). Cần JSZip. */
(function () {
  'use strict';
  const C = self.Core;
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  const parse = (s) => new DOMParser().parseFromString(s, 'application/xml');
  const serialize = (d) => new XMLSerializer().serializeToString(d);

  function colNumber(ref) {
    let n = 0;
    for (const ch of ref.match(/[A-Z]+/)[0]) n = n * 26 + ch.charCodeAt(0) - 64;
    return n;
  }
  function setCell(doc, ref, value) {
    const data = doc.getElementsByTagNameNS(NS, 'sheetData')[0];
    const rownum = Number(ref.match(/\d+/)[0]);
    let row = [...data.getElementsByTagNameNS(NS, 'row')].find((x) => Number(x.getAttribute('r')) === rownum);
    if (!row) {
      row = doc.createElementNS(NS, 'row');
      row.setAttribute('r', rownum);
      const before = [...data.children].find((x) => Number(x.getAttribute('r')) > rownum);
      data.insertBefore(row, before || null);
    }
    let cell = [...row.getElementsByTagNameNS(NS, 'c')].find((x) => x.getAttribute('r') === ref);
    if (!cell) {
      cell = doc.createElementNS(NS, 'c');
      cell.setAttribute('r', ref);
      const before = [...row.children].find((x) => colNumber(x.getAttribute('r')) > colNumber(ref));
      row.insertBefore(cell, before || null);
    }
    while (cell.firstChild) cell.removeChild(cell.firstChild);
    if (value === null || value === undefined || value === '') {
      cell.removeAttribute('t');
      return;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      cell.removeAttribute('t');
      const v = doc.createElementNS(NS, 'v');
      v.textContent = String(value);
      cell.append(v);
    } else {
      cell.setAttribute('t', 'inlineStr');
      const is = doc.createElementNS(NS, 'is');
      const t = doc.createElementNS(NS, 't');
      t.setAttribute('xml:space', 'preserve');
      t.textContent = String(value);
      is.append(t);
      cell.append(is);
    }
  }

  const ddmmyyyy = C.viDate;
  const longDate = (d) => {
    const [y, m, day] = d.split('-');
    return `Ngày ${Number(day)} tháng ${Number(m)} năm ${y}`;
  };
  const timeText = (t) => {
    const [h, m] = t.split(':');
    return `${Number(h)}h${Number(m) ? m : ''}`;
  };
  const surname = (name) => {
    const a = name.trim().split(/\s+/);
    return [a.shift() || '', a.join(' ')];
  };

  /* Bỏ ẩn dòng và bộ lọc còn lưu trong mẫu. */
  function normalizeRows(doc) {
    for (const row of doc.getElementsByTagNameNS(NS, 'row')) {
      row.removeAttribute('hidden');
      row.removeAttribute('collapsed');
    }
    for (const f of [...doc.getElementsByTagNameNS(NS, 'autoFilter')]) f.parentNode.removeChild(f);
    for (const v of doc.getElementsByTagNameNS(NS, 'sheetView')) v.removeAttribute('topLeftCell');
  }

  /* Chèn thêm dòng thuyền viên khi số người vượt số dòng của mẫu. */
  function expandRows(doc, first, needed, boundary) {
    const data = doc.getElementsByTagNameNS(NS, 'sheetData')[0];
    const rows = [...data.getElementsByTagNameNS(NS, 'row')];
    const available = boundary - first;
    if (needed <= available) return;
    const extra = needed - available;
    const shiftRef = (ref) => String(ref).replace(/(\$?[A-Z]{1,3}\$?)(\d+)/g, (all, col, n) => col + (Number(n) >= boundary ? Number(n) + extra : n));
    for (const row of rows.filter((r) => Number(r.getAttribute('r')) >= boundary).reverse()) {
      row.setAttribute('r', Number(row.getAttribute('r')) + extra);
      for (const c of row.getElementsByTagNameNS(NS, 'c')) c.setAttribute('r', shiftRef(c.getAttribute('r')));
    }
    const template = rows.find((r) => Number(r.getAttribute('r')) === boundary - 1);
    // Ô gộp phía dưới phải dời trước khi thêm dòng mới.
    for (const m of doc.getElementsByTagNameNS(NS, 'mergeCell')) {
      const parts = m.getAttribute('ref').split(':');
      if (Number((parts[0].match(/\d+/) || [])[0]) >= boundary) m.setAttribute('ref', parts.map(shiftRef).join(':'));
    }
    for (let j = 0; j < extra; j++) {
      const target = boundary + j;
      const row = template ? template.cloneNode(true) : doc.createElementNS(NS, 'row');
      row.setAttribute('r', target);
      for (const c of [...row.getElementsByTagNameNS(NS, 'c')]) {
        c.setAttribute('r', c.getAttribute('r').replace(/\d+$/, String(target)));
        while (c.firstChild) c.removeChild(c.firstChild);
        c.removeAttribute('t');
      }
      const next = [...data.children].find((x) => Number(x.getAttribute('r')) > target);
      data.insertBefore(row, next || null);
    }
    const dim = doc.getElementsByTagNameNS(NS, 'dimension')[0];
    if (dim) dim.setAttribute('ref', shiftRef(dim.getAttribute('ref')));
    for (const pb of [...doc.getElementsByTagNameNS(NS, 'rowBreaks')]) {
      for (const br of pb.getElementsByTagNameNS(NS, 'brk')) {
        const id = Number(br.getAttribute('id'));
        if (id >= boundary) br.setAttribute('id', id + extra);
      }
    }
  }

  function members(ctx, boatId) {
    return C.sortMembers(ctx.trip.boats[boatId].crew, ctx.crewById).map((m) => ({ m, p: ctx.crewById[m.id], role: C.normRole(m.role) }));
  }

  function fillPort(doc, ctx, b, v) {
    normalizeRows(doc);
    const c = (r, x) => setCell(doc, r, x);
    c('G6', longDate(ctx.date));
    c('F13', longDate(ctx.date));
    c('C8', b.name);
    c('D8', b.reg);
    c('G8', Number(v.guests));
    c('H8', timeText(v.arrival));
    c('I8', timeText(v.departure));
    c('J8', v.route);
    const all = [...doc.getElementsByTagNameNS(NS, 'row')];
    let signature = Math.max(...all.map((r) => Number(r.getAttribute('r'))));
    const last = signature;
    for (let i = 15; i <= last; i++) {
      const row = all.find((r) => Number(r.getAttribute('r')) === i);
      if (row && ctx.rowText(row).includes('Đơn vị/ chủ phương tiện')) {
        signature = i;
        break;
      }
    }
    const list = members(ctx, b.id);
    let capacity = signature - 15;
    if (list.length > capacity) {
      expandRows(doc, 15, list.length, signature);
      capacity = list.length;
    }
    for (let j = 0; j < capacity; j++) {
      const r = 15 + j;
      for (const col of ['B', 'C', 'D', 'E', 'F', 'G']) c(col + r, '');
      const x = list[j];
      if (x) {
        c('B' + r, j + 1);
        c('C' + r, x.p.doc);
        c('D' + r, x.p.name);
        c('E' + r, x.p.dob);
        c('F' + r, x.role);
      }
    }
  }

  const FOOTER = { T18: 28, T20: 29, FE: 29, SC1: 30, SC2: 30 };
  function fillCrew(doc, ctx, b) {
    normalizeRows(doc);
    const c = (ref, value) => setCell(doc, ref, value);
    c('A10', '1.1 Tên tàu: ' + b.name);
    c('F12', '3.Ngày vào/rời: ' + ddmmyyyy(ctx.date));
    c('A14', '5.1 Số đăng kí hành chính: ' + b.reg.replace(/\s+/g, '-'));
    const list = members(ctx, b.id);
    const originalFooter = FOOTER[b.id];
    if (!originalFooter) throw Error('Mẫu Excel chưa hỗ trợ tàu ' + b.name);
    const capacity = originalFooter - 18;
    if (list.length > capacity) expandRows(doc, 18, list.length, originalFooter);
    const footer = originalFooter + Math.max(0, list.length - capacity);
    for (let j = 0; j < Math.max(capacity, list.length); j++) {
      const r = 18 + j;
      for (const col of 'ABCDEFGHIJKL') c(col + r, '');
      const x = list[j];
      if (!x) continue;
      const p = x.p;
      const [family, given] = surname(p.name);
      const cert = C.memberCert(p, x.m);
      const values = {
        A: j + 1, B: family, C: given, D: x.role, E: p.nationality || 'Việt Nam', F: p.dob || '', G: p.birthplace || 'Việt Nam',
        H: p.gender || '', I: p.doc || '', J: cert.number, K: p.issuingCountry || 'Việt Nam', L: cert.expiry,
      };
      for (const [col, value] of Object.entries(values)) c(col + r, value);
    }
    const [year, month, day] = ctx.date.split('-').map(Number);
    c('G' + footer, `(18) Quảng Ninh, ngày ${day} tháng ${month} năm ${year}`);
    for (const row of doc.getElementsByTagNameNS(NS, 'sheetData')[0].getElementsByTagNameNS(NS, 'row')) {
      for (const cell of [...row.getElementsByTagNameNS(NS, 'c')]) {
        const letters = (cell.getAttribute('r') || '').match(/^[A-Z]+/)?.[0] || '';
        if (letters && (letters.length > 1 || letters > 'L')) cell.parentNode.removeChild(cell);
      }
    }
  }

  const MONEY_LABEL = { T18: 'Tàu 18', T20: 'Tàu 20', FE: 'Tàu Fe', SC1: 'Tàu Sc1', SC2: 'Tàu Sc2' };
  const colName = (n) => String.fromCharCode(64 + n);
  /* Mẫu "Tiền vé" có 12 cột; chèn 3 cột vé trẻ em (F, G, H) và đẩy các cột sau sang phải. */
  function addChildColumns(doc) {
    const styleOf = (row, col) => [...row.getElementsByTagNameNS(NS, 'c')].find((x) => x.getAttribute('r') === col + row.getAttribute('r'))?.getAttribute('s');
    for (const row of doc.getElementsByTagNameNS(NS, 'sheetData')[0].getElementsByTagNameNS(NS, 'row')) {
      const r = row.getAttribute('r');
      row.removeAttribute('spans');
      for (const cell of [...row.getElementsByTagNameNS(NS, 'c')].reverse()) {
        const n = colNumber(cell.getAttribute('r'));
        if (n >= 6) cell.setAttribute('r', colName(n + 3) + r);
      }
      const before = [...row.getElementsByTagNameNS(NS, 'c')].find((x) => colNumber(x.getAttribute('r')) > 8);
      for (const [col, like] of [['F', 'C'], ['G', 'D'], ['H', 'E']]) {
        const cell = doc.createElementNS(NS, 'c');
        cell.setAttribute('r', col + r);
        const s = styleOf(row, like);
        if (s) cell.setAttribute('s', s);
        row.insertBefore(cell, before || null);
      }
    }
    const cols = doc.getElementsByTagNameNS(NS, 'cols')[0];
    if (cols) {
      for (const col of [...cols.getElementsByTagNameNS(NS, 'col')].reverse()) {
        const min = Number(col.getAttribute('min'));
        if (min < 6) continue;
        col.setAttribute('min', min + 3);
        col.setAttribute('max', Number(col.getAttribute('max')) + 3);
      }
      const after = [...cols.getElementsByTagNameNS(NS, 'col')].find((c) => Number(c.getAttribute('min')) >= 9);
      [11, 10, 15].forEach((width, i) => {
        const col = doc.createElementNS(NS, 'col');
        for (const [k, v] of Object.entries({ min: 6 + i, max: 6 + i, width, customWidth: 1 })) col.setAttribute(k, v);
        cols.insertBefore(col, after || null);
      });
    }
    for (const m of doc.getElementsByTagNameNS(NS, 'mergeCell')) if (m.getAttribute('ref') === 'A1:J1') m.setAttribute('ref', 'A1:M1');
    for (const d of doc.getElementsByTagNameNS(NS, 'dimension')) d.setAttribute('ref', 'A1:O9');
    // Trang rộng hơn: in ngang, vừa một trang theo chiều rộng.
    for (const p of doc.getElementsByTagNameNS(NS, 'pageSetup')) p.setAttribute('orientation', 'landscape');
  }

  /* In vừa một trang theo chiều rộng. */
  function fitToWidth(doc) {
    const sheet = doc.documentElement;
    let pr = doc.getElementsByTagNameNS(NS, 'sheetPr')[0];
    if (!pr) {
      pr = doc.createElementNS(NS, 'sheetPr');
      sheet.insertBefore(pr, sheet.firstElementChild);
    }
    let fit = pr.getElementsByTagNameNS(NS, 'pageSetUpPr')[0];
    if (!fit) {
      fit = doc.createElementNS(NS, 'pageSetUpPr');
      pr.append(fit);
    }
    fit.setAttribute('fitToPage', '1');
    for (const p of doc.getElementsByTagNameNS(NS, 'pageSetup')) {
      p.setAttribute('fitToWidth', '1');
      p.setAttribute('fitToHeight', '0');
    }
  }

  function fillMoney(doc, ctx) {
    // Mẫu đang lọc nên dòng Tàu 18 bị ẩn; bỏ lọc để không sót tàu nào.
    normalizeRows(doc);
    for (const p of doc.getElementsByTagNameNS(NS, 'sheetPr')) p.removeAttribute('filterMode');
    addChildColumns(doc);
    fitToWidth(doc);
    setCell(doc, 'A1', 'TIỀN VÉ NGÀY ' + ddmmyyyy(ctx.date));
    const head = ['Tàu', 'Tên Đoàn', 'Người lớn', 'ĐG vé', 'Tiền vé NL', 'Trẻ em', 'ĐG vé TE', 'Tiền vé TE', 'Số kayak', 'ĐG vé', 'Tổng tiền kayak', 'Bình nước', 'Tổng thành tiền', 'Tiền thừa', 'Thực ứng'];
    head.forEach((text, j) => setCell(doc, colName(j + 1) + '2', text));
    ctx.boats.slice(0, 5).forEach((b, i) => {
      const r = i + 3;
      for (const col of 'ABCDEFGHIJKLMNO') setCell(doc, col + r, '');
      if (!ctx.trip.selected.includes(b.id)) return;
      const v = ctx.trip.boats[b.id];
      const n = (x) => Number(x) || 0;
      const t = C.tickets(v);
      const kayak = n(v.kayaks) * n(v.kayakPrice);
      const total = t.adultMoney + t.childMoney + kayak + n(v.water);
      const vals = [MONEY_LABEL[b.id] || b.name, v.group, t.adults, t.price, t.adultMoney, t.children, t.childPrice, t.childMoney, n(v.kayaks), n(v.kayakPrice), kayak, n(v.water), total, n(v.change), total - n(v.change)];
      'ABCDEFGHIJKLMNO'.split('').forEach((col, j) => setCell(doc, col + r, vals[j]));
    });
    setCell(doc, 'O8', '');
    setCell(doc, 'O9', '');
  }

  async function build(kind, template, ctx) {
    const zip = await JSZip.loadAsync(template, { base64: true });
    const wb = parse(await zip.file('xl/workbook.xml').async('string'));
    const relPath = 'xl/_rels/workbook.xml.rels';
    const rel = parse(await zip.file(relPath).async('string'));
    const typesPath = '[Content_Types].xml';
    const types = parse(await zip.file(typesPath).async('string'));
    const ssFile = zip.file('xl/sharedStrings.xml');
    const shared = ssFile
      ? [...parse(await ssFile.async('string')).getElementsByTagNameNS(NS, 'si')].map((si) => [...si.getElementsByTagNameNS(NS, 't')].map((t) => t.textContent).join(''))
      : [];
    /* Chữ hiển thị của một dòng (mẫu lưu chữ trong sharedStrings). */
    ctx.rowText = (row) => [...row.getElementsByTagNameNS(NS, 'c')].map((c) => {
      const v = c.getElementsByTagNameNS(NS, 'v')[0];
      if (c.getAttribute('t') === 's') return shared[Number(v && v.textContent)] || '';
      return c.textContent;
    }).join(' ').normalize('NFC');

    const sheets = [...wb.getElementsByTagNameNS(NS, 'sheet')];
    const selected = ctx.trip.selected.filter((id) => ctx.boats.some((b) => b.id === id));
    if (!selected.length) throw Error('Chưa chọn tàu hoạt động.');
    const relations = [...rel.getElementsByTagName('*')].filter((x) => x.localName === 'Relationship');
    const relId = (s) => s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const toPath = (target) => {
      if (target.startsWith('/')) return target.replace(/^\/+/, '');
      const out = [];
      for (const part of ['xl', ...target.split('/')]) {
        if (part === '..') out.pop();
        else if (part !== '.') out.push(part);
      }
      return out.join('/');
    };
    const sheetName = (b) => (kind === 'crew' ? b.crewSheet : b.portSheet).trim();
    const expected = new Set(selected.map((id) => sheetName(ctx.boats.find((b) => b.id === id))));
    if (kind === 'crew') expected.add('Tiền vé');
    const found = new Set();
    for (const sheet of sheets) {
      const name = sheet.getAttribute('name').trim();
      const id = relId(sheet);
      const relationship = relations.find((x) => x.getAttribute('Id') === id);
      if (!relationship) throw Error('Thiếu quan hệ sheet: ' + name);
      const path = toPath(relationship.getAttribute('Target'));
      if (!expected.has(name)) {
        sheet.parentNode.removeChild(sheet);
        relationship.parentNode.removeChild(relationship);
        zip.remove(path);
        for (const ov of [...types.getElementsByTagName('*')].filter((x) => x.localName === 'Override')) {
          if (ov.getAttribute('PartName') === '/' + path) ov.parentNode.removeChild(ov);
        }
        continue;
      }
      sheet.setAttribute('state', 'visible');
      const boat = ctx.boats.find((b) => sheetName(b) === name);
      const file = zip.file(path);
      if (!file) throw Error('Không tìm thấy dữ liệu sheet ' + name);
      const doc = parse(await file.async('string'));
      if (boat) {
        if (kind === 'crew') fillCrew(doc, ctx, boat);
        else fillPort(doc, ctx, boat, ctx.trip.boats[boat.id]);
      } else if (kind === 'crew' && name === 'Tiền vé') fillMoney(doc, ctx);
      zip.file(path, serialize(doc));
      found.add(name);
    }
    const views = wb.getElementsByTagNameNS(NS, 'workbookView');
    if (views.length) views[0].setAttribute('activeTab', '0');
    const retained = [...wb.getElementsByTagNameNS(NS, 'sheet')];
    if (retained.length) retained[0].setAttribute('state', 'visible');
    // Vùng in trỏ theo thứ tự sheet cũ: bỏ để Excel không báo lỗi sau khi xoá sheet.
    for (const d of [...wb.getElementsByTagNameNS(NS, 'definedName')]) {
      const idx = d.getAttribute('localSheetId');
      if (idx === null) continue;
      const ref = d.textContent.match(/^'?(.*?)'?!/);
      const at = ref ? retained.findIndex((s) => s.getAttribute('name') === ref[1].replace(/''/g, "'")) : -1;
      if (at < 0) d.parentNode.removeChild(d);
      else d.setAttribute('localSheetId', String(at));
    }
    for (const list of [...wb.getElementsByTagNameNS(NS, 'definedNames')]) if (!list.children.length) list.parentNode.removeChild(list);
    const missing = [...expected].filter((n) => !found.has(n));
    if (missing.length) throw Error('Mẫu Excel thiếu sheet: ' + missing.join(', '));
    zip.file('xl/workbook.xml', serialize(wb));
    zip.file(relPath, serialize(rel));
    zip.file(typesPath, serialize(types));
    return zip.generateAsync({ type: 'blob', mimeType: XLSX, compression: 'DEFLATE', compressionOptions: { level: 6 } });
  }

  async function daily(templates, data, date, trip) {
    const ctx = () => ({ date, trip, boats: data.boats, crewById: C.indexBy(data.crew) });
    return { crew: await build('crew', templates.crew, ctx()), port: await build('port', templates.port, ctx()) };
  }

  /* ---------- Sổ Excel đơn giản (bảng công, danh mục) ---------- */
  const esc = (x) => String(x ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const col = (i) => {
    let s = '';
    for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
    return s;
  };
  async function workbook(sheets) {
    const z = new JSZip();
    const prefix = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const relns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const pkgns = 'http://schemas.openxmlformats.org/package/2006/relationships';
    z.file('[Content_Types].xml', prefix + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
    z.file('_rels/.rels', prefix + `<Relationships xmlns="${pkgns}"><Relationship Id="rId1" Type="${relns}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
    z.file('xl/workbook.xml', prefix + `<workbook xmlns="${NS}" xmlns:r="${relns}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
    z.file('xl/_rels/workbook.xml.rels', prefix + `<Relationships xmlns="${pkgns}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${relns}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`);
    sheets.forEach((s, i) => {
      // Mọi ô ghi dạng chữ nên không thể thành công thức, và giữ được số 0 đầu của CCCD.
      const body = s.rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => `<c r="${col(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join('')}</row>`).join('');
      const width = s.rows[0].length;
      z.file(`xl/worksheets/sheet${i + 1}.xml`, prefix + `<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${s.widths.map((w, k) => `<col min="${k === s.widths.length - 1 ? k + 1 : k + 1}" max="${k === s.widths.length - 1 ? Math.max(width, k + 1) : k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData><autoFilter ref="A1:${col(width - 1)}${s.rows.length}"/></worksheet>`);
    });
    return z.generateAsync({ type: 'blob', mimeType: XLSX, compression: 'DEFLATE' });
  }

  function attendance(data, keys, people) {
    const index = C.attendanceIndex(data);
    const boatName = (id) => data.boats.find((b) => b.id === id)?.name || '';
    const header = ['Họ tên', 'Tàu mặc định', 'Chức vụ', ...keys.map((k) => String(Number(k.slice(8)))), 'Tổng công', 'Tổng nghỉ', ...C.ATT_CODES.map((x) => 'Tổng ' + x[0]), 'Điều động (ngày: tàu thực tế)'];
    const rows = (list) => [header, ...list.map((p) => {
      const codes = keys.map((k) => C.attendanceCode(index, k, p));
      return [
        p.name, boatName(p.boatId), C.primaryRole(p), ...codes, C.attTotals(codes).work, C.attTotals(codes).leave,
        ...C.ATT_CODES.map(([c]) => codes.filter((x) => x === c).length),
        keys.map((k) => {
          const actual = index.assigned[k] && index.assigned[k][p.id];
          return actual && actual !== p.boatId && C.attendanceCode(index, k, p) === 'NĐ' ? `${k.slice(8)}: ${boatName(actual)}` : '';
        }).filter(Boolean).join('; '),
      ];
    })];
    const widths = [26, 23, 16, 7];
    return workbook([
      { name: 'Tong hop', rows: rows(people), widths },
      ...data.boats.map((b, i) => ({ name: `Tau ${i + 1}`, rows: rows(people.filter((p) => p.boatId === b.id)), widths })),
    ]);
  }

  const DIRECTORY_HEADERS = ['Mã hồ sơ', 'Tàu mặc định', 'Họ và tên', 'Chức danh có thể đảm nhiệm', 'Ngày sinh', 'Số CCCD', 'Số bằng thuyền viên', 'Ngày hết hạn bằng', 'Giới tính', 'Quốc tịch', 'Nơi sinh', 'Quê quán', 'Địa chỉ thường trú', 'Điện thoại',
    'Mã nhân viên', 'Tình trạng hôn nhân', 'Dân tộc', 'Trình độ học vấn', 'Chuyên ngành', 'Số người phụ thuộc', 'Email', 'Nơi ở hiện tại', 'Ngày cấp CCCD', 'Nơi cấp CCCD', 'Mã số thuế', 'Số sổ BHXH', 'Số thẻ BHYT',
    'Hạn giấy khám sức khoẻ', 'Hết thử việc', 'Người liên hệ khẩn cấp', 'Quan hệ', 'Điện thoại khẩn cấp', 'Ngân hàng', 'Số tài khoản', 'Chủ tài khoản', 'Khu vực'];
  function directory(people) {
    const rows = [DIRECTORY_HEADERS, ...people.map((p) => {
      const cert = C.certFor(p, C.primaryRole(p));
      return [p.id, p.boatId, p.name, C.qualifications(p).join(', '), p.dob, p.doc, cert.number, cert.expiry, p.gender, p.nationality, p.birthplace, p.hometown, p.address, p.phone,
        p.employeeCode, p.maritalStatus, p.ethnicity, p.educationLevel, p.major, p.dependents, p.email, p.currentAddress, p.docIssueDate, p.docIssuePlace, p.taxCode, p.socialInsurance, p.healthInsurance,
        p.healthCheckExpiry, p.probationEnd, p.emergencyName, p.emergencyRelation, p.emergencyPhone, p.bankName, p.bankAccount, p.bankHolder, (C.areaOf(p) || {}).name || ''];
    })];
    return workbook([{ name: 'Danh sach thuyen vien', rows, widths: [23] }]);
  }

  function plan(data, month) {
    const days = C.monthDays(month);
    const header = ['Tàu', 'Họ tên', 'Chức vụ', ...days.map((k) => String(Number(k.slice(8)))), 'Tổng', 'Trạng thái'];
    const rowsOf = (boat) => {
      const p = (data.plans || []).find((x) => x.id === boat.id + '_' + month);
      return C.planPeople(data, boat.id, p).map((person) => {
        const mine = p?.days?.[person.id] || [];
        return [boat.name, person.name, C.primaryRole(person), ...days.map((k) => (mine.includes(Number(k.slice(8))) ? 'N' : '')), String(mine.length), C.PLAN_STATUS[p?.status || 'draft']];
      });
    };
    const widths = [24, 26, 16, 5];
    return workbook([
      { name: 'Tong hop', rows: [header, ...data.boats.flatMap(rowsOf)], widths },
      ...data.boats.map((b, i) => ({ name: `Tau ${i + 1}`, rows: [header, ...rowsOf(b)], widths })),
    ]);
  }

  function roles(rows) {
    return workbook([{ name: 'Thong ke vi tri', rows, widths: [6, 26, 24, 18, 22, 22, 22, 22, 22, 22, 22] }]);
  }

  function compare(rows) {
    return workbook([{ name: 'Doi chieu nghi', rows, widths: [6, 26, 18, 14, 16, 16, 24, 24, 24, 20] }]);
  }

  function deadlines(rows, noExpiry) {
    return workbook([
      { name: 'Han giay to', rows: [['Tàu', 'Thuyền viên', 'Chức vụ', 'Giấy tờ', 'Số', 'Hạn', 'Còn lại (ngày)', 'Tình trạng'], ...rows], widths: [18, 26, 18, 24, 14, 12, 14, 18] },
      { name: 'Chua co han', rows: [['Tàu', 'Thuyền viên', 'Chức vụ', 'Giấy tờ', 'Số bằng'], ...noExpiry], widths: [18, 26, 18, 30, 16] },
    ]);
  }

  /* Bảng tính đơn giản: sheets = [{ name, rows, widths }]. */
  const simple = (sheets) => workbook(sheets);

  self.Excel = { simple, daily, attendance, directory, plan, roles, compare, deadlines };
})();
