/*
 * Nhập công từ bảng chấm công giấy (chỉ quản trị).
 * Ảnh bảng giấy chỉ để xem trên máy này (không tải lên máy chủ). Người nhập đối chiếu ảnh với bảng bên dưới,
 * bảng được điền sẵn theo công hiện có của hệ thống; chỉ những ô khác đi mới được ghi lại thành "sửa tay".
 */
(function () {
  'use strict';
  const { h, select, button, toast, modal, confirmBox } = UI;
  const C = Core;
  const S = Store.state;

  /* Ký hiệu trên bảng giấy (theo "Tiêu chí chấm công") và mã tương ứng trong hệ thống. */
  const PALETTE = [
    ['NĐ', 'NĐ', 'Đi ngủ đêm'],
    ['TV', 'V1/2', 'Đi vịnh 1/2 chuyến trong ngày'],
    ['T1', 'T1', 'Thăm vịnh tuyến 1'],
    ['T2', 'T2', 'Thăm vịnh tuyến 2'],
    ['TN', 'TN', 'Đi tàu ngoài (làm ở tàu khác)'],
    ['HD', 'HD', 'Đi làm hướng dẫn viên theo điều động của công ty'],
    ['X', 'X', 'Tàu đỗ'],
    ['Sc', 'SC', 'Tàu đỗ để sửa chữa'],
    ['LĐ', 'LĐ', 'Tàu lên đà'],
    ['BA', 'BA', 'Chống bão'],
    ['H', 'H', 'Công ty cử đi học, họp'],
    ['KP', 'KP', 'Nghỉ không phép'],
    ['TS', 'TS', 'Nghỉ thai sản'],
    ['P', 'P', 'Nghỉ phép định kỳ trong tháng'],
    ['PN', 'PN', 'Nghỉ phép năm'],
    ['BU', 'BU', 'Nghỉ bù'],
    ['Ô', 'Ô', 'Nghỉ ốm'],
    ['RC', 'R', 'Nghỉ việc riêng có lương'],
    ['RO', 'RO', 'Nghỉ việc riêng không lương'],
    ['-', '-', 'Không xác định (không đọc được trên giấy): không ghi vào hệ thống, giữ nguyên công hiện có'],
  ];
  /* Phím tắt khi đang chọn một ô. */
  const KEYS = { n: 'NĐ', v: 'TV', '1': 'T1', '2': 'T2', x: 'X', s: 'Sc', l: 'LĐ', b: 'BA', h: 'H', k: 'KP', t: 'TS', p: 'P', o: 'Ô', r: 'RC', e: 'RO', g: 'TN', d: 'HD', a: 'PN', u: 'BU', '-': '-' };
  const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const photoMax = () => Math.max(120, Math.round(window.innerHeight * 0.7));
  const photoDefault = () => Math.round(window.innerHeight * 0.3);

  const UNK = '-'; // không xác định: chỉ để đánh dấu khi đối chiếu, không ghi vào hệ thống và không tính công
  const kindOf = (code) => (code === UNK ? 'unk' : Views.attendance && Views.attendance.kind ? Views.attendance.kind(code) : '');
  const isChg = (c) => c.on && c.val !== c.init && c.val !== UNK;

  function open(opts) {
    if (!S.user || S.user.role !== 'admin') return;
    const st = { month: (opts && opts.month) || C.todayISO().slice(0, 7), boat: (opts && opts.boat) || '', brush: '', zoom: 1, rot: 0, photoH: 0, photoHidden: false };
    let rows = [];
    let cells = new Map();
    let focusId = '';
    let painting = false;
    let source = '';
    const aiSet = new Set(); // ô do AI điền, chờ đối chiếu
    let aiMode = false;

    const boats = S.view.boats;
    if (!st.boat && boats.length) st.boat = boats[0].id;

    /* ---------- ảnh ---------- */
    const img = h('img', { alt: 'Bảng chấm công giấy', draggable: false });
    img.hidden = true;
    const stage = h('div.pe-stage', { id: 'peStage' }, h('p.muted.pe-empty', { id: 'peEmpty' }, 'Chọn ảnh bảng chấm công giấy để đối chiếu. Ảnh chỉ xem trên máy này, không lưu lên hệ thống.'), img);
    const photoBox = h('div.pe-photo', { id: 'pePhoto' });
    const applyStage = () => {
      const has = !!source;
      if (!st.photoH) st.photoH = photoDefault();
      st.photoH = Math.min(photoMax(), Math.max(90, st.photoH));
      stage.style.height = has ? `${st.photoH}px` : '';
      stage.classList.toggle('empty', !has);
      split.hidden = !has;
      img.style.width = `${Math.round(st.zoom * 100)}%`;
      photoBox.hidden = st.photoHidden && has;
      hideBtn.textContent = st.photoHidden ? '👁 Hiện ảnh' : '🙈 Ẩn ảnh';
      hideBtn.hidden = !has;
      readBtn.hidden = !has;
    };
    /* Kéo thanh ngăn giữa ảnh và bảng để đổi chiều cao ảnh. */
    const split = h('div.pe-split', { id: 'peSplit', role: 'separator', 'aria-label': 'Kéo lên xuống để đổi chiều cao ảnh', title: 'Kéo lên xuống để đổi chiều cao ảnh' });
    split.addEventListener('pointerdown', (e) => {
      split.setPointerCapture(e.pointerId);
      const y0 = e.clientY;
      const h0 = st.photoH;
      const move = (ev) => { st.photoH = h0 + (ev.clientY - y0); applyStage(); };
      const up = () => { split.removeEventListener('pointermove', move); split.removeEventListener('pointerup', up); split.removeEventListener('pointercancel', up); };
      split.addEventListener('pointermove', move);
      split.addEventListener('pointerup', up);
      split.addEventListener('pointercancel', up);
      e.preventDefault();
    });
    const hideBtn = button('🙈 Ẩn ảnh', () => { st.photoHidden = !st.photoHidden; applyStage(); }, 'ghost', { id: 'peHide' });
    const fileInput = h('input', { type: 'file', accept: UI.IMAGE_ACCEPT, hidden: true, id: 'peFile', onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const pic = await UI.readImage(f, 2600);
        source = `data:${pic.mimeType};base64,${pic.base64}`;
        st.rot = 0;
        img.src = source;
        img.hidden = false;
        stage.querySelector('.pe-empty').hidden = true;
        st.zoom = 1;
        applyStage();
      } catch (err) {
        toast(err.message, 'bad');
      }
    } });
    /* Xoay thật ảnh (không chỉ xoay bằng CSS) để khung cuộn đúng kích thước. */
    function rotate(dir) {
      if (!source) return;
      const im = new Image();
      im.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = im.naturalHeight;
        cv.height = im.naturalWidth;
        const g = cv.getContext('2d');
        g.translate(cv.width / 2, cv.height / 2);
        g.rotate((dir * Math.PI) / 2);
        g.drawImage(im, -im.naturalWidth / 2, -im.naturalHeight / 2);
        source = cv.toDataURL('image/jpeg', 0.9);
        img.src = source;
      };
      im.src = source;
    }
    let pan = null;
    stage.addEventListener('pointerdown', (e) => {
      if (e.target !== img) return;
      pan = { x: e.clientX, y: e.clientY, l: stage.scrollLeft, t: stage.scrollTop };
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pan) return;
      stage.scrollLeft = pan.l - (e.clientX - pan.x);
      stage.scrollTop = pan.t - (e.clientY - pan.y);
    });
    const endPan = () => { pan = null; };
    stage.addEventListener('pointerup', endPan);
    stage.addEventListener('pointercancel', endPan);

    const readBtn = button('🤖 Đọc ảnh tự động', () => readSheet(), '', { id: 'peRead', title: 'Tự đọc tên và ký hiệu trên ảnh rồi cho bạn xem lại trước khi điền vào bảng' });
    readBtn.hidden = true;
    const photoBar = h('div.toolbar.pe-photobar', null,
      button('📷 Chọn ảnh bảng giấy', () => fileInput.click(), 'primary', { id: 'pePick' }), fileInput,
      button('−', () => { st.zoom = Math.max(0.3, st.zoom / 1.25); applyStage(); }, '', { 'aria-label': 'Thu nhỏ' }),
      button('Vừa khung', () => { st.zoom = 1; applyStage(); }),
      button('+', () => { st.zoom = Math.min(5, st.zoom * 1.25); applyStage(); }, '', { 'aria-label': 'Phóng to' }),
      readBtn,
      button('⟲', () => rotate(-1), '', { 'aria-label': 'Xoay trái', id: 'peRotL' }),
      button('⟳', () => rotate(1), '', { 'aria-label': 'Xoay phải', id: 'peRotR' }));
    photoBox.append(photoBar, stage, split);

    /* ---------- bảng ---------- */
    const brushBar = h('div.pe-brushes', { id: 'peBrushes' });
    const summary = h('p.pe-summary', { id: 'peSummary' });
    /* Bảng giấy phần lớn là một mã (thường NĐ): điền các ô còn trống bằng cọ rồi chỉ sửa các ô khác. */
    const fillEmpty = button('Điền các ô trống bằng cọ đang chọn', () => {
      if (!st.brush || st.brush === 'AUTO') return toast('Chọn một cọ (ví dụ NĐ) trước.', 'warn');
      let n = 0;
      batch(() => cells.forEach((c) => { if (c.on && !c.val) { setVal(c.id, st.brush); n++; } }));
      toast(n ? `Đã điền ${n} ô trống. Bây giờ chỉ cần sửa các ô khác trên giấy.` : 'Không còn ô trống.', n ? 'ok' : 'warn');
    }, '', { id: 'peFillEmpty' });
    const gridBox = h('div.scroll-x.pe-grid', { id: 'peGrid' });
    const setBrush = (code) => {
      st.brush = st.brush === code ? '' : code;
      drawBrushes();
      const t = gridBox.querySelector('table');
      if (t) t.style.touchAction = st.brush ? 'none' : '';
    };
    function drawBrushes() {
      brushBar.replaceChildren(
        h('span.muted', null, 'Cọ:'),
        ...PALETTE.map(([code, paper, name]) => h('button', { type: 'button', class: 'pe-brush' + (st.brush === code ? ' on' : ''), title: name, 'data-brush': code, onclick: () => setBrush(code) },
          h('b.code', { class: kindOf(code) }, paper))),
        h('button', { type: 'button', class: 'pe-brush auto' + (st.brush === 'AUTO' ? ' on' : ''), 'data-brush': 'AUTO', title: 'Trả ô về công hệ thống tự tính', onclick: () => setBrush('AUTO') }, 'Tự tính'));
    }

    function build() {
      const index = C.attendanceIndex(S.view);
      const auto = Object.assign({}, index, { adjust: Object.create(null) });
      const keys = C.monthDays(st.month);
      const sheet = C.sheetPeople(S.view, st.month, st.boat, keys, index);
      const people = sheet.rows;
      const keepVal = new Map([...cells].map(([id, c]) => [id, c.val]));
      const keepPaper = new Map(rows.map((r) => [r.p.id, r.paper]));
      rows = people.map((p) => ({
        p, paper: keepPaper.get(p.id) || '',
        cells: keys.map((date) => {
          const own = sheet.boatOf(p, date) === st.boat;
          const on = C.employedOn(p, date) && own;
          const init = on ? C.attendanceCode(index, date, p) : '';
          return { id: `${date}|${p.id}`, date, p, on, ext: C.employedOn(p, date) && !own ? sheet.boatOf(p, date) : '', init, auto: on ? C.attendanceCode(auto, date, p) : '', val: init };
        }),
      }));
      cells = new Map();
      rows.forEach((r) => r.cells.forEach((c) => { if (c.on && keepVal.has(c.id)) c.val = keepVal.get(c.id); cells.set(c.id, c); }));
      history = []; redoStack = []; pending = []; updateUndo();
      drawGrid(keys, index);
      drawAdd();
    }

    const rowTotals = (r) => C.attTotals(r.cells.filter((c) => c.on && c.val && c.val !== UNK).map((c) => c.val));
    function updateRow(r) {
      const t = rowTotals(r);
      const el = gridBox.querySelector(`[data-row="${CSS.escape(r.p.id)}"]`);
      if (!el) return;
      el.querySelector('.pe-work').textContent = C.fmtCong(t.work);
      el.querySelector('.pe-leave').textContent = String(t.leave);
      const chk = el.querySelector('.pe-check');
      const typed = r.paper === '' ? null : Number(r.paper);
      chk.className = 'pe-check';
      if (typed === null || Number.isNaN(typed)) chk.textContent = '';
      else if (typed === t.work) { chk.textContent = '✓ khớp'; chk.classList.add('ok'); }
      else { chk.textContent = `⚠ lệch ${t.work - typed > 0 ? '+' : ''}${t.work - typed}`; chk.classList.add('bad'); }
    }
    function updateSummary() {
      const changed = [...cells.values()].filter(isChg).length;
      const unk = [...cells.values()].filter((c) => c.on && c.val === UNK).length;
      const off = rows.filter((r) => { const t = Number(r.paper); return r.paper !== '' && t !== rowTotals(r).work; }).length;
      summary.replaceChildren(`Đã đổi ${changed} ô so với hệ thống`, unk ? h('span.muted', null, ` · ${unk} ô không xác định (-), giữ nguyên công hiện có`) : '', off ? h('span.bad', null, ` · ${off} người lệch với "Ngày công" trên giấy`) : '');
      const save = document.getElementById('peSave');
      if (save) save.disabled = !changed;
    }
    function paintCell(c) {
      const td = gridBox.querySelector(`[data-cell="${CSS.escape(c.id)}"]`);
      if (!td) return;
      td.replaceChildren(c.val ? h('b.code', { class: kindOf(c.val) }, c.val) : '');
      td.classList.toggle('chg', isChg(c));
      td.classList.toggle('ai', aiSet.has(c.id) && c.val !== c.init);
    }
    /* Lịch sử thao tác để quay lại / làm lại. Một lần tô, điền cả cột, cả hàng hay điền ô trống là một bước. */
    let history = [];
    let redoStack = [];
    let pending = [];
    let hold = false;
    const commit = () => {
      if (pending.length) { history.push(pending); redoStack = []; if (history.length > 200) history.shift(); }
      pending = [];
      updateUndo();
    };
    const batch = (fn) => { hold = true; try { fn(); } finally { hold = false; commit(); } };
    function applyVal(c, v) {
      c.val = v;
      paintCell(c);
      updateRow(rows.find((r) => r.p.id === c.p.id));
      updateSummary();
    }
    function setVal(id, code) {
      const c = cells.get(id);
      if (!c || !c.on) return;
      const v = code === 'AUTO' ? c.auto : code;
      if (!aiMode) aiSet.delete(id);
      if (c.val === v) return;
      pending.push({ id, from: c.val, to: v });
      applyVal(c, v);
      if (!hold && !painting) commit();
    }
    function undo() {
      const step = history.pop();
      if (!step) return;
      for (let i = step.length - 1; i >= 0; i--) { const c = cells.get(step[i].id); if (c) applyVal(c, step[i].from); }
      redoStack.push(step);
      updateUndo();
    }
    function redo() {
      const step = redoStack.pop();
      if (!step) return;
      for (const x of step) { const c = cells.get(x.id); if (c) applyVal(c, x.to); }
      history.push(step);
      updateUndo();
    }
    const undoBtn = button('↶ Quay lại', undo, '', { id: 'peUndo', title: 'Quay lại thao tác vừa làm (Ctrl+Z)', disabled: true });
    const redoBtn = button('↷ Làm lại', redo, '', { id: 'peRedo', title: 'Làm lại thao tác vừa quay lại (Ctrl+Shift+Z)', disabled: true });
    function updateUndo() {
      undoBtn.disabled = !history.length;
      redoBtn.disabled = !redoStack.length;
      undoBtn.textContent = history.length ? `↶ Quay lại (${history.length})` : '↶ Quay lại';
    }
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || String(e.key).toLowerCase() !== 'z') return;
      if (e.target && e.target.closest && e.target.closest('input, select, textarea')) return;
      if (!document.getElementById('peTable')) return;
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    };
    document.addEventListener('keydown', onKey);
    /* ---------- Đọc ảnh tự động ---------- */
    async function readSheet() {
      const m = /^data:([^;]+);base64,(.*)$/.exec(source || '');
      if (!m) return toast('Chọn ảnh bảng giấy trước.', 'warn');
      if (!rows.length) return toast('Bảng chưa có người nào để điền.', 'warn');
      readBtn.disabled = true;
      readBtn.textContent = '⏳ Đang đọc ảnh…';
      try {
        const res = await Store.call('sheet.read', { mimeType: m[1], base64: m[2] });
        readDialog(res.read);
      } catch (err) {
        toast(err.message, 'bad');
      } finally {
        readBtn.disabled = false;
        readBtn.textContent = '🤖 Đọc ảnh tự động';
      }
    }
    function readDialog(read) {
      const keys = C.monthDays(st.month);
      const boat = S.view.boats.find((b) => b.id === st.boat) || {};
      const used = new Set();
      const entries = read.rows.map((r) => {
        const m = C.matchPerson(r.name, rows.map((x) => x.p));
        return { r, m, personId: '', use: false };
      });
      // Mỗi người chỉ ghép một dòng đọc được (dòng khớp tốt nhất).
      entries.filter((e) => e.m).sort((a, b) => b.m.score - a.m.score).forEach((e) => {
        if (used.has(e.m.person.id)) return;
        used.add(e.m.person.id);
        e.personId = e.m.person.id;
        e.use = !e.m.ambiguous;
      });
      const warns = [];
      const wm = Number(read.month);
      const wy = Number(read.year);
      if (wm && wy && `${wy}-${String(wm).padStart(2, '0')}` !== st.month) warns.push(`Ảnh ghi tháng ${wm}/${wy} nhưng bảng đang là tháng ${st.month.slice(5)}/${st.month.slice(0, 4)}.`);
      const bn = String(read.boat || '').replace(/\D/g, '');
      const bnum = (String(boat.name || '').match(/\d+/) || [''])[0];
      if (bn && bnum && Number(bn) !== Number(bnum)) warns.push(`Ảnh ghi tàu "${read.boat}" nhưng bảng đang là ${boat.name}.`);
      if (read.rotate) warns.push('Ảnh có vẻ đang bị xoay. Hãy xoay ảnh cho chữ thẳng (nút ⟲ ⟳) rồi đọc lại để chính xác hơn.');
      const info = (e) => {
        const codes = e.r.cells.slice(0, keys.length).map(C.sheetCode);
        const known = codes.filter((c) => c && c !== UNK);
        const unk = codes.filter((c) => c === UNK).length;
        const work = C.attTotals(known).work;
        const paper = e.r.total === '' ? null : Number(e.r.total);
        const bits = [`${known.length} ô`, `${C.fmtCong(work)} công`];
        if (unk) bits.push(`${unk} ô không nhận ra`);
        const match = paper === null || Number.isNaN(paper) ? null : paper === work;
        return { text: bits.join(' · '), unk, match, paper, work };
      };
      const optionList = [['', '— không điền —'], ...rows.map((x) => [x.p.id, x.p.name])];
      const list = h('div.pe-read-list', { id: 'peReadList' });
      const draw = () => list.replaceChildren(h('table.prop-table', null,
        h('thead', null, h('tr', null, h('th', null, 'Điền'), h('th', null, 'Tên đọc được'), h('th', null, 'Người trong bảng'), h('th', null, 'Nội dung đọc được'), h('th', null, 'Đối chiếu'))),
        h('tbody', null, entries.map((e, i) => {
          const f = info(e);
          const sel = select({ 'data-read-person': String(i), 'aria-label': 'Người trong bảng' }, optionList, e.personId);
          sel.addEventListener('change', () => { e.personId = sel.value; e.use = !!sel.value; draw(); });
          const chk = h('input', { type: 'checkbox', 'data-read-use': String(i), checked: e.use && !!e.personId, disabled: !e.personId, onchange: (ev) => { e.use = ev.target.checked; refresh(); } });
          return h('tr', { class: e.personId ? '' : 'unmatched' }, h('td', null, chk), h('td', null, e.r.name + (e.m && e.m.ambiguous ? ' (có thể trùng tên)' : '')), h('td', null, sel), h('td', null, f.text),
            h('td', null, f.match === null ? '—' : f.match ? h('span.ok', null, '✓ khớp ' + f.paper) : h('span.bad', null, `⚠ đọc ${C.fmtCong(f.work)} ≠ giấy ${f.paper}`)));
        }))));
      const apply = button('Điền vào bảng', () => {
        const chosen = entries.filter((e) => e.use && e.personId);
        let filled = 0;
        let skipped = 0;
        aiMode = true;
        try {
          batch(() => chosen.forEach((e) => {
            const row = rows.find((x) => x.p.id === e.personId);
            if (!row) return;
            row.cells.forEach((c, i) => {
              const code = C.sheetCode(e.r.cells[i]);
              if (!code) return;
              if (!c.on) { skipped++; return; }
              setVal(c.id, code);
              aiSet.add(c.id);
              paintCell(c);
              filled++;
            });
            if (e.r.total !== '') {
              row.paper = e.r.total;
              const inp = gridBox.querySelector(`[data-row="${CSS.escape(row.p.id)}"] .pe-paper`);
              if (inp) inp.value = row.paper;
              updateRow(row);
            }
          }));
        } finally { aiMode = false; }
        updateSummary();
        close();
        toast(`Đã điền ${filled} ô cho ${chosen.length} người${skipped ? `, bỏ qua ${skipped} ô ngoài thời gian làm của bảng` : ''}. Các ô viền vàng là do máy đọc, hãy đối chiếu với ảnh; bấm "Quay lại" để huỷ cả lần điền.`, 'ok');
      }, 'primary', { id: 'peReadApply' });
      const refresh = () => { apply.disabled = !entries.some((e) => e.use && e.personId); };
      let close = () => {};
      draw();
      refresh();
      UI.modal('Kết quả đọc ảnh bảng giấy', h('div.stack', null,
        h('p.muted', null, `Máy đọc được ${read.rows.length} dòng. Kiểm tra từng dòng, chọn đúng người rồi bấm "Điền vào bảng". Chữ viết tay có thể đọc sai: các ô máy điền sẽ có viền vàng để bạn đối chiếu, "Công trên giấy" được điền theo cột "Ngày công" để so khớp.`),
        warns.map((w) => h('p.note.warn', null, w)), list), (c) => { close = c; return [button('Huỷ', () => c(), 'ghost', { id: 'peReadCancel' }), apply]; }, { wide: true });
    }
    const brushCode = () => st.brush;
    const focusCell = (id) => {
      focusId = id;
      const td = gridBox.querySelector(`[data-cell="${CSS.escape(id)}"]`);
      if (td) td.focus({ preventScroll: false });
    };

    function drawGrid(keys, index) {
      if (!rows.length) {
        gridBox.replaceChildren(h('p.note', null, 'Tàu này chưa có thuyền viên đang làm trong tháng đã chọn.'));
        updateSummary();
        return;
      }
      const head = h('tr', null, h('th.pe-name', null, 'Họ và tên'),
        keys.map((k) => {
          const d = new Date(k + 'T00:00:00Z');
          return h('th.pe-day', { 'data-day': k, class: [0, 6].includes(d.getUTCDay()) ? 'we' : '', title: 'Có cọ đang chọn: bấm để điền cả cột', onclick: () => {
            if (!st.brush) return;
            batch(() => rows.forEach((r) => setVal(`${k}|${r.p.id}`, st.brush)));
          } }, h('span', null, String(Number(k.slice(8)))), h('small', null, DOW[d.getUTCDay()]));
        }),
        h('th', null, 'Công'), h('th', null, 'Nghỉ'), h('th', null, 'Công trên giấy'), h('th', null, 'Đối chiếu'));
      const body = rows.map((r) => h('tr', { 'data-row': r.p.id },
        h('th.pe-name', { title: 'Có cọ đang chọn: bấm để điền cả hàng', onclick: () => {
          if (!st.brush) return;
          batch(() => r.cells.forEach((c) => setVal(c.id, st.brush)));
        } }, r.p.name, h('small', null, C.primaryRole(r.p) + (r.p.boatId !== st.boat ? ' · hiện ở ' + ((S.view.boats.find((b) => b.id === r.p.boatId) || {}).name || 'tàu khác') : ''))),
        r.cells.map((c) => h('td.pe-cell', { 'data-cell': c.id, tabindex: c.on ? (c.id === focusId ? 0 : -1) : null, class: (c.on ? '' : 'gone') + (isChg(c) ? ' chg' : '') + (aiSet.has(c.id) ? ' ai' : '') },
          c.val ? h('b.code', { class: kindOf(c.val) }, c.val) : c.ext ? h('small.pe-ext', { title: 'Tàu ngoài: ' + ((S.view.boats.find((b) => b.id === c.ext) || {}).name || '') }, '→' + (((S.view.boats.find((b) => b.id === c.ext) || {}).name || '?').match(/\d+\s*$/) || ['?'])[0].trim()) : '')),
        h('td.pe-work', null, '0'), h('td.pe-leave', null, '0'),
        h('td', null, h('input', { type: 'number', min: '0', max: '31', step: 'any', class: 'pe-paper', 'aria-label': `Công trên giấy của ${r.p.name}`, value: r.paper, oninput: (e) => { r.paper = e.target.value; updateRow(r); updateSummary(); } })),
        h('td.pe-check')));
      const table = h('table.pe-table', { id: 'peTable' }, h('thead', null, head), h('tbody', null, body));
      // Rê chuột: tô sáng hàng (CSS) và ngày của cột đang trỏ tới, để dò với ảnh giấy.
      let hotDay = null;
      table.addEventListener('pointerover', (e) => {
        const td = e.target.closest && e.target.closest('td[data-cell]');
        const day = td ? td.dataset.cell.split('|')[0] : '';
        if (hotDay) hotDay.classList.remove('hot');
        hotDay = day ? table.querySelector(`th.pe-day[data-day="${day}"]`) : null;
        if (hotDay) hotDay.classList.add('hot');
      });
      table.addEventListener('pointerdown', (e) => {
        const td = e.target.closest('td[data-cell]');
        if (!td) return;
        if (st.brush) {
          painting = true;
          setVal(td.dataset.cell, brushCode());
          e.preventDefault();
        }
        focusId = td.dataset.cell;
      });
      table.addEventListener('pointermove', (e) => {
        if (!painting || !st.brush) return;
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const td = el && el.closest && el.closest('td[data-cell]');
        if (td) setVal(td.dataset.cell, brushCode());
      });
      table.addEventListener('keydown', (e) => {
        const td = e.target.closest && e.target.closest('td[data-cell]');
        if (!td || e.ctrlKey || e.metaKey || e.altKey) return;
        const ri = rows.findIndex((r) => r.cells.some((c) => c.id === td.dataset.cell));
        const row = rows[ri];
        const col = row.cells.findIndex((c) => c.id === td.dataset.cell);
        const go = (dr, dc) => {
          let r2 = ri + dr;
          let c2 = col + dc;
          while (rows[r2] && rows[r2].cells[c2] && !rows[r2].cells[c2].on) c2 += dc || 1; // bỏ qua ô ngoài thời gian làm việc
          if (rows[r2] && rows[r2].cells[c2]) focusCell(rows[r2].cells[c2].id);
          e.preventDefault();
        };
        if (e.key === 'ArrowRight') return go(0, 1);
        if (e.key === 'ArrowLeft') return go(0, -1);
        if (e.key === 'ArrowDown') return go(1, 0);
        if (e.key === 'ArrowUp') return go(-1, 0);
        if (e.key === 'Delete' || e.key === 'Backspace') {
          setVal(td.dataset.cell, 'AUTO');
          e.preventDefault();
          return;
        }
        const code = KEYS[String(e.key).toLowerCase()];
        if (code) {
          setVal(td.dataset.cell, code);
          e.preventDefault();
          if (row.cells[col + 1] && row.cells[col + 1].on) focusCell(row.cells[col + 1].id);
        }
      });
      gridBox.replaceChildren(table);
      table.style.touchAction = st.brush ? 'none' : '';
      rows.forEach(updateRow);
      updateSummary();
    }
    const stopPaint = () => { if (painting) { painting = false; commit(); } };
    document.addEventListener('pointerup', stopPaint);
    document.addEventListener('pointercancel', stopPaint);

    /* ---------- chọn tàu, tháng ---------- */
    async function reload() {
      const first = st.month + '-01';
      if (S.online && S.from && first < S.from) {
        try { await Store.sync(first); } catch (e) { /* dùng dữ liệu đang có */ }
      }
      build();
    }
    const boatSel = select({ id: 'peBoat', 'aria-label': 'Tàu', onchange: (e) => { st.boat = e.target.value; reload(); } }, boats.map((b) => [b.id, b.name]), st.boat);
    const monthIn = h('input', { type: 'month', id: 'peMonth', 'aria-label': 'Tháng', value: st.month, onchange: (e) => { if (e.target.value) { st.month = e.target.value; reload(); } } });

    /* Nhân sự của bảng: thêm người từ tàu khác, bỏ người không còn thuộc bảng (dùng chung với Bảng công). */
    const addBox = h('div.toolbar.pe-add', { id: 'peAddBox' });
    function drawAdd() {
      addBox.replaceChildren(button('👥 Nhân sự bảng', () => Views.attendance.sheetDialog(st.month, st.boat, build), '', { id: 'peSheet', title: 'Thêm người từ tàu khác, bỏ người không còn thuộc bảng, hoặc đổi vị trí (▲▼) trong tháng này' }));
    }

    const help = h('p.muted.pe-help', null, 'Mẹo: chụp bảng giấy thẳng từ trên xuống, đủ sáng, giấy phẳng thì ảnh rõ hơn. Cách nhập: chọn cọ phổ biến nhất (thường NĐ), bấm "Điền các ô trống", rồi chỉ sửa các ô khác trên giấy. Hoặc chọn một "cọ" rồi bấm hoặc rê chuột lên các ô (bấm tiêu đề ngày hoặc tên để điền cả cột, cả hàng). Hoặc bấm một ô rồi gõ phím: ',
      h('b', null, 'N'), '=NĐ · ', h('b', null, 'V'), '=V1/2 · ', h('b', null, 'X'), ' · ', h('b', null, 'S'), '=SC · ', h('b', null, 'L'), '=LĐ · ', h('b', null, 'B'), '=BA · ', h('b', null, 'H'), ' · ',
      h('b', null, 'K'), '=KP · ', h('b', null, 'T'), '=TS · ', h('b', null, 'P'), ' · ', h('b', null, 'O'), '=Ô · ', h('b', null, 'R'), ' · ', h('b', null, 'E'), '=RO · ', h('b', null, 'G'), '=TN (tàu ngoài) · ', h('b', null, 'D'), '=HD · ', h('b', null, 'A'), '=PN · ', h('b', null, 'U'), '=BU · ', h('b', null, '-'), '=không xác định · Delete=tự tính. Nhập "Công trên giấy" để hệ thống báo ô nào đếm lệch.');

    const helpBox = h('details.pe-helpbox', null, h('summary', null, 'ⓘ Cách dùng'), help);
    const body = h('div.paper-entry', null,
      h('div.pe-head', null,
        h('label', null, 'Tàu ', boatSel), h('label', null, 'Tháng ', monthIn), addBox, undoBtn, redoBtn, hideBtn, summary, helpBox),
      photoBox,
      h('div.pe-tools', null, brushBar, fillEmpty),
      gridBox);
    drawBrushes();
    applyStage();

    modal('Nhập công từ bảng chấm công giấy', body, (close) => [
      button('Đóng', async () => {
        const changed = [...cells.values()].some(isChg);
        if (changed && !(await confirmBox('Đóng không lưu?', 'Các ô đã sửa chưa được ghi vào hệ thống.', 'Đóng, bỏ thay đổi'))) return;
        document.removeEventListener('pointerup', stopPaint);
        document.removeEventListener('pointercancel', stopPaint);
        document.removeEventListener('keydown', onKey);
        close();
      }),
      button('Ghi vào bảng công', async () => {
        const index = C.attendanceIndex(S.view);
        const ops = [];
        let blocked = 0;
        let unknown = 0;
        for (const c of cells.values()) {
          if (c.on && c.val === UNK) { unknown++; continue; }
          if (!c.on || c.val === c.init) continue;
          if (c.val === c.auto) {
            if (index.adjust[c.id]) ops.push({ type: 'adjust.set', date: c.date, personId: c.p.id, code: '', reason: '' });
            continue;
          }
          if (!c.val) continue;
          if (C.LEAVE_ATT_CODES.includes(c.val) && index.assigned[c.date] && index.assigned[c.date][c.p.id]) {
            blocked++;
            continue;
          }
          ops.push({ type: 'adjust.set', date: c.date, personId: c.p.id, code: c.val, reason: 'Nhập từ bảng chấm công giấy' });
        }
        if (!ops.length) return toast(blocked ? `${blocked} ô bị bỏ qua vì người đó đang có tên trong danh sách chạy tàu.` : 'Chưa có thay đổi nào để ghi.', 'warn');
        const boat = (boats.find((b) => b.id === st.boat) || {}).name || '';
        if (!(await confirmBox('Ghi vào bảng công', `Ghi ${ops.length} ô công của ${boat}, tháng ${st.month.slice(5)}/${st.month.slice(0, 4)}? Các ô này sẽ hiện là "sửa tay" trong Bảng công; bấm "Tự tính lại" ở ô đó để trả về tự tính.${blocked ? ` ${blocked} ô nghỉ sẽ bị bỏ qua vì người đó đang có tên trong danh sách chạy tàu.` : ''}${unknown ? ` ${unknown} ô đánh dấu không xác định (-) được giữ nguyên.` : ''}`, 'Ghi'))) return;
        document.removeEventListener('pointerup', stopPaint);
        document.removeEventListener('pointercancel', stopPaint);
        document.removeEventListener('keydown', onKey);
        close();
        await Store.change(ops);
        toast(`Đã ghi ${ops.length} ô công.`, 'ok');
      }, 'primary', { id: 'peSave', disabled: true }),
    ], { wide: true });
    reload();
  }

  self.PaperEntry = { open };
})();
