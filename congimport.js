/* Cập nhật chuyến và công từ bảng chấm công Excel của công ty (một sheet, mỗi dòng một người, cột ngày 1..31).
   Chạy hoàn toàn trên máy: đọc tệp, ghép tàu và người, cho xem trước rồi mới ghi. */
(function (root) {
  'use strict';
  const C = root.Core || require('./core.js');
  const HR = root.HRImport || require('./hrimport.js');
  const strip = HR.strip;
  const clean = (s) => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
  const CODE_MAP = { x: 'X', sc: 'Sc', nd: 'NĐ', tv: 'TV', t1: 'T1', t2: 'T2', tn: 'TN', ld: 'LĐ', ba: 'BA', h: 'H', b: 'BU', bu: 'BU', rc: 'RC', ro: 'RO', kp: 'KP', o: 'Ô', ts: 'TS', p: 'P', pn: 'PN', hd: 'HD', '/': '/' };
  const normCode = (v) => {
    const s = clean(v);
    if (!s) return '';
    const k = strip(s).replace(/ /g, '');
    const own = C.ATT_CODES.find(([c]) => strip(c).replace(/ /g, '') === k) || Object.keys(C.PAPER_LABEL).map((c) => [c]).find(([c]) => strip(C.PAPER_LABEL[c]).replace(/ /g, '') === k);
    return CODE_MAP[k] || CODE_MAP[s.toLowerCase()] || (own ? own[0] : '?' + s);
  };

  /* Đọc sheet: tháng, danh sách dòng {name, boatLabel, codes[1..n]}. */
  function parse(sheets) {
    for (const s of sheets) {
      const rows = s.rows;
      const hi = rows.findIndex((r) => r && r.some((c) => strip(c) === 'ho va ten'));
      if (hi < 0) continue;
      const head = rows[hi];
      const nameCol = head.findIndex((c) => strip(c) === 'ho va ten');
      const boatCol = head.findIndex((c) => strip(c) === 'tau di');
      const dayCols = {};
      head.forEach((c, i) => { const n = Number(c); if (typeof c === 'number' && n >= 1 && n <= 31 && Number.isInteger(n) && !dayCols[n]) dayCols[n] = i; });
      // Có tệp để trống ô tiêu đề của ngày cuối (ngày 31): suy ra theo cột liền kề.
      if (dayCols[1] != null && dayCols[28] != null && dayCols[28] - dayCols[1] === 27) for (let d = 29; d <= 31; d++) if (dayCols[d] == null) dayCols[d] = dayCols[1] + d - 1;
      if (!boatCol || boatCol < 0 || Object.keys(dayCols).length < 28) continue;
      let month = '';
      for (const r of rows.slice(0, hi + 1)) for (const c of r || []) {
        const m = /thang\s*(\d{1,2})\s*nam\s*(\d{4})/.exec(strip(c));
        if (m && !month) month = m[2] + '-' + String(m[1]).padStart(2, '0');
      }
      const out = [];
      const unknown = new Set();
      let started = false;
      for (let i = hi + 1; i < rows.length; i++) {
        const r = rows[i] || [];
        const lead = r.slice(0, nameCol).map(clean);
        const codeCell = lead.find((x) => /^[A-ZĐa-zđ]{1,6}\s*\d{1,5}$/.test(x)) || '';
        if (!lead.some((x) => /^\d+(\.0+)?$/.test(x)) && !codeCell) { if (started || i > hi + 4) break; continue; } // dòng phụ dưới tiêu đề thì bỏ qua; hết bảng thì dừng
        started = true;
        const name = clean([r[nameCol], r[nameCol + 1]].filter((x) => x != null && String(x).trim() !== '').join(' '));
        const codes = {};
        for (const [d, col] of Object.entries(dayCols)) {
          const code = normCode(r[col]);
          if (code.startsWith('?')) { unknown.add(code.slice(1)); continue; }
          if (code) codes[d] = code;
        }
        out.push({ line: i + 1, name, empCode: codeCell, boatLabel: clean(r[boatCol]), codes });
      }
      return { month, rows: out, unknown: [...unknown] };
    }
    throw Error('Không nhận ra bảng chấm công: cần cột "HỌ VÀ TÊN", "TÀU ĐI" và các cột ngày 1…31.');
  }

  /* Ghép nhãn tàu trong tệp ("18", "SC2"…) với tàu trong hệ thống. */
  function guessBoat(label, boats) {
    const l = strip(label).replace(/ /g, '');
    if (!l) return '';
    const hit = boats.find((b) => strip(b.id).replace(/ /g, '') === l || strip(b.id).replace(/ /g, '') === 't' + l) || boats.find((b) => strip(b.name).replace(/ /g, '').endsWith(l)) || boats.find((b) => strip(b.name).replace(/ /g, '').includes(l) && (/\d/.test(l) || l.length >= 3));
    return hit ? hit.id : '';
  }
  /* Ghép người: tên đúng và duy nhất; nếu trùng/không thấy thì theo mã nhân viên (cột "MÃ NV"); cuối cùng tên đảo thứ tự. */
  function guessPerson(name, crew, empCode) {
    const k = strip(name);
    const same = crew.filter((p) => strip(p.name) === k);
    if (same.length === 1) return same[0].id;
    const ec = strip(empCode || '').replace(/ /g, '');
    if (ec) {
      const byCode = crew.filter((p) => strip(p.employeeCode || '').replace(/ /g, '') === ec && (!same.length || same.includes(p)));
      if (byCode.length === 1) return byCode[0].id;
      const any = crew.filter((p) => strip(p.employeeCode || '').replace(/ /g, '') === ec);
      if (!same.length && any.length === 1) return any[0].id;
    }
    const sorted = (x) => strip(x).split(' ').sort().join(' ');
    const alt = crew.filter((p) => sorted(p.name) === sorted(name));
    return alt.length === 1 ? alt[0].id : '';
  }

  /* Lập kế hoạch cập nhật. map: {boats: {nhãn: boatId|''}, people: {dòng: personId|''}}. */
  function plan(parsed, data, map) {
    const month = parsed.month;
    const days = C.monthDays(month);
    const crewById = C.indexBy(data.crew);
    const boatName = (id) => (data.boats.find((b) => b.id === id) || {}).name || id;
    const warnings = [];
    const people = [];
    for (const r of parsed.rows) {
      if (!Object.keys(r.codes).length) continue;
      const pid = map.people[r.line];
      const p = pid && crewById[pid];
      if (!p) { warnings.push(`Dòng ${r.line} (${r.name}): chưa ghép với người nào, bỏ qua.`); continue; }
      people.push({ p, boatId: map.boats[r.boatLabel] || '', codes: r.codes, line: r.line });
    }
    // Chuyến: theo tệp, lập mới hoặc sửa lại danh sách của từng ngày có dữ liệu.
    // Tàu có trong tệp: chạy khi có người mã NĐ/TV/T1/T2, danh sách là những người đó; tàu không có người chạy thì đỗ.
    // Người có tên trong tệp nhưng mã khác (nghỉ, đỗ…) bị bỏ khỏi danh sách. Tàu và người không có trong tệp giữ nguyên.
    const existing = C.indexBy(data.trips);
    const fileBoats = new Set(Object.values(map.boats).filter(Boolean));
    const inFile = new Set(people.map((x) => x.p.id));
    const trips = [];
    let created = 0;
    let changed = 0;
    for (const date of days) {
      const d = Number(date.slice(8));
      const crewOf = Object.create(null);
      let any = false;
      for (const x of people) {
        if (!x.codes[d]) continue;
        any = true;
        if (C.RUN_CODES.includes(x.codes[d]) && x.boatId) (crewOf[x.boatId] = crewOf[x.boatId] || []).push(x.p);
      }
      if (!any) continue;
      const old = existing[date];
      const selected = [];
      const boats = {};
      for (const b of data.boats) {
        const ob = old && old.boats && old.boats[b.id];
        const kept = ob ? (ob.crew || []).filter((m) => !inFile.has(m.id)) : [];
        if (fileBoats.has(b.id)) {
          const crew = (crewOf[b.id] || []).sort(C.byOrder || (() => 0)).map((p) => ({ id: p.id, role: C.primaryRole(p) || 'Phục vụ' }));
          const all = crew.concat(kept.filter((m) => !crew.some((c) => c.id === m.id)));
          boats[b.id] = Object.assign({}, C.TRIP_DEFAULTS, ob || {}, { crew: all });
          if (crew.length) selected.push(b.id);
        } else {
          boats[b.id] = Object.assign({}, C.TRIP_DEFAULTS, ob || {}, { crew: ob ? ob.crew || [] : [] });
          if (old && old.selected.includes(b.id)) selected.push(b.id);
        }
      }
      const rec = { id: date, selected, boats, locked: old ? !!old.locked : true, imported: true };
      if (old) {
        const same = JSON.stringify([old.selected, Object.fromEntries(data.boats.map((b) => [b.id, ((old.boats[b.id] || {}).crew || []).map((m) => m.id).sort()]))]) === JSON.stringify([rec.selected, Object.fromEntries(data.boats.map((b) => [b.id, rec.boats[b.id].crew.map((m) => m.id).sort()]))]);
        if (same) continue;
        changed++;
      } else created++;
      trips.push(rec);
    }
    // Công: chỉ ghi ô khác với công tự tính (sau khi có các chuyến mới).
    const redone = new Set(trips.map((t) => t.id));
    const sim = Object.assign({}, data, { trips: data.trips.filter((t) => !redone.has(t.id)).concat(trips), adjust: [] });
    const idx = C.attendanceIndex(sim);
    const old = C.attendanceIndex(data).adjust;
    const adjusts = [];
    let same = 0;
    for (const x of people) {
      let blocked = 0;
      for (const date of days) {
        const code = x.codes[Number(date.slice(8))];
        if (!code) continue;
        const auto = C.attendanceCode(idx, date, x.p);
        const cur = old[date + '|' + x.p.id];
        if (!auto && !C.employedOn(x.p, date)) { blocked++; continue; }
        if (code === auto) {
          if (cur) adjusts.push({ type: 'adjust.set', date, personId: x.p.id, code: '', reason: '' });
          else same++;
        } else if (!cur || cur.code !== code) adjusts.push({ type: 'adjust.set', date, personId: x.p.id, code, reason: 'Nhập từ bảng chấm công Excel' });
        else same++;
      }
      if (blocked) warnings.push(`${x.p.name}: ${blocked} ngày nằm ngoài thời gian làm việc trong hồ sơ, bỏ qua.`);
    }
    // Thống kê theo tàu
    const perBoat = {};
    for (const b of data.boats) perBoat[b.id] = { name: b.name, trips: 0 };
    for (const t of sim.trips) if (t.id.startsWith(month + '-')) for (const id of t.selected) perBoat[id].trips++;
    return { month, trips, adjusts, same, warnings, perBoat, created, changed, boatName };
  }

  /* ---------- Giao diện ---------- */
  function open() {
    const { h, button, select, modal, toast, confirmBox } = root.UI;
    const S = root.Store.state;
    let data = S.view;
    const file = h('input', { type: 'file', id: 'cfFile', accept: '.xlsx' });
    const monthIn = h('input', { type: 'month', id: 'cfMonth', 'aria-label': 'Tháng của bảng chấm công' });
    const box = h('div', { id: 'cfBox' });
    let parsed = null;
    let map = null;
    let apply = null;
    const err = (m) => box.replaceChildren(h('p.note.warn', null, m));
    const peopleOpts = () => [['', '— Bỏ qua dòng này —'], ...C.sortPeople(data.crew, data.boats).map((p) => [p.id, p.name])];
    function draw() {
      let p;
      try { p = plan(parsed, data, map); } catch (e) { return err(e.message); }
      const need = parsed.rows.filter((r) => Object.keys(r.codes).length && !map.people[r.line]);
      const labels = [...new Set(parsed.rows.filter((r) => Object.keys(r.codes).length).map((r) => r.boatLabel))];
      const boatOpts = [['', '— Không phải tàu —'], ...data.boats.map((b) => [b.id, b.name])];
      box.replaceChildren(
        h('p', null, `Tháng ${parsed.month.slice(5)}/${parsed.month.slice(0, 4)} · ${parsed.rows.length} dòng nhân sự trong tệp.`),
        parsed.unknown.length ? h('p.note.warn', null, 'Có ký hiệu lạ nên bị bỏ qua: ' + parsed.unknown.join(', ')) : null,
        h('h4', null, '1. Ghép tàu'),
        h('div.stack', { id: 'cfBoats' }, labels.map((l) => h('label.inline', null, `Cột "TÀU ĐI" = ${l || '(trống)'} → `, select({ 'data-cf-boat': l, onchange: (e) => { map.boats[l] = e.target.value; draw(); } }, boatOpts, map.boats[l] || '')))),
        need.length ? h('h4', null, `2. Dòng chưa ghép được người (${need.length})`) : null,
        need.length ? h('div.stack', { id: 'cfPeople' }, need.map((r) => h('label.inline', null, `${r.name} (tàu ${r.boatLabel}) → `, select({ 'data-cf-line': String(r.line), onchange: (e) => { map.people[r.line] = e.target.value; draw(); } }, peopleOpts(), '')))) : null,
        h('h4', null, need.length ? '3. Xem trước' : '2. Xem trước'),
        h('ul', { id: 'cfSummary' },
          h('li', null, `Danh sách ngày sẽ lập mới (ngày chưa có, chốt luôn): ${p.created} ngày`),
          h('li', null, `Danh sách ngày có sẵn sẽ sửa lại cho khớp bảng công: ${p.changed} ngày`),
          ...Object.values(p.perBoat).filter((x) => x.trips).map((x) => h('li', null, `${x.name}: ${x.trips} chuyến trong tháng sau khi cập nhật`)),
          h('li', null, `Ô công cần ghi/sửa: ${p.adjusts.length} (đã đúng sẵn: ${p.same})`)),
        p.warnings.length ? h('details', null, h('summary', null, `${p.warnings.length} lưu ý`), h('ul', null, p.warnings.map((w) => h('li', null, w)))) : null,
        h('p.muted', null, 'Tệp không có số khách, giờ và tuyến: ngày lập mới có số khách để trống (0), ngày có sẵn giữ nguyên số khách đã nhập. Bạn vào "Lập danh sách ngày" để bổ sung khi cần.'));
      apply.textContent = `Cập nhật (${p.trips.length} danh sách ngày, ${p.adjusts.length} ô công)`;
      apply.disabled = !p.trips.length && !p.adjusts.length;
      apply.plan = p;
    }
    async function loadMonth() {
      if (S.from && parsed.month + '-01' < S.from && S.online) { box.replaceChildren(h('p.muted', null, 'Đang tải dữ liệu tháng này…')); try { await root.Store.sync(parsed.month + '-01'); } catch (e) { /* dùng dữ liệu đang có */ } }
      data = S.view;
    }
    monthIn.addEventListener('change', async () => {
      monthIn.dataset.manual = '1';
      if (!parsed || !/^\d{4}-\d{2}$/.test(monthIn.value)) return;
      parsed.month = monthIn.value;
      await loadMonth();
      draw();
    });
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      try {
        const sheets = await HR.readXlsx(await f.arrayBuffer());
        parsed = parse(sheets);
        if (parsed.month && monthIn.dataset.manual !== '1') monthIn.value = parsed.month;
        if (!/^\d{4}-\d{2}$/.test(monthIn.value)) { box.replaceChildren(h('p.note.warn', null, 'Không đọc được tháng từ tiêu đề bảng. Hãy chọn tháng ở ô "Tháng cập nhật" phía trên.')); return; }
        parsed.month = monthIn.value;
        await loadMonth();
        map = { boats: {}, people: {} };
        for (const r of parsed.rows) {
          if (!(r.boatLabel in map.boats)) map.boats[r.boatLabel] = guessBoat(r.boatLabel, data.boats);
          map.people[r.line] = guessPerson(r.name, data.crew, r.empCode);
        }
        draw();
      } catch (e) { parsed = null; err(e.message); }
    });
    async function run(close) {
      const p = apply.plan;
      if (!p) return;
      if (!(await confirmBox('Cập nhật chuyến và công', `Lập mới ${p.created} và sửa ${p.changed} danh sách ngày, ghi ${p.adjusts.length} ô công cho tháng ${p.month.slice(5)}/${p.month.slice(0, 4)}? Có thể sửa lại từng ô trong Bảng công sau đó.`, 'Cập nhật'))) return;
      close();
      await root.Store.change(p.trips.map((t) => ({ type: 'trip.save', record: t })));
      for (let i = 0; i < p.adjusts.length; i += 200) await root.Store.change(p.adjusts.slice(i, i + 200));
      toast(`Đã cập nhật ${p.trips.length} chuyến và ${p.adjusts.length} ô công.`, 'ok');
      root.App.render();
    }
    modal('Cập nhật chuyến và công từ bảng chấm công Excel', h('div.stack', null,
      h('p.muted', null, 'Chọn tệp bảng chấm công tháng của công ty (.xlsx, có cột "HỌ VÀ TÊN", "TÀU ĐI" và các ngày 1…31). Chọn đúng tháng cần cập nhật (máy tự điền theo tiêu đề tệp, bạn sửa được). Hệ thống ghép tàu và người theo tên, bạn xem trước rồi mới ghi. Danh sách ngày và công của tháng sẽ được sửa cho khớp với tệp. Tệp chỉ đọc trên máy này.'),
      h('label.inline', null, 'Tháng cập nhật ', monthIn), file, box),
    (close) => [button('Đóng', close), (apply = button('Cập nhật', () => run(close), 'primary', { id: 'cfApply', disabled: true }))], { wide: true });
  }

  root.CongImport = { parse, plan, guessBoat, guessPerson, open };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CongImport;
})(typeof self !== 'undefined' ? self : globalThis);
