/* Trang "Bảng công": bảng tháng (máy tính), lịch từng người (điện thoại), sửa công, xuất Excel. */
(function () {
  'use strict';
  const { h, select, field, button, toast, download, modal } = UI;
  const C = Core;
  const S = Store.state;
  const filter = { month: '', boat: '', q: '', person: '' };
  let selected = new Set();
  let anchor = null;

  const tone = (code) => (code === 'NĐ' ? 'nd' : code === 'X' ? 'x' : code === 'P' ? 'p' : code ? 'leave' : '');

  Views.attendance = function (root) {
    const data = S.view;
    const today = C.todayISO();
    filter.month = filter.month || today.slice(0, 7);
    const keys = C.monthDays(filter.month);
    const index = C.attendanceIndex(data);
    const edit = App.canEdit();
    const staff = S.user.role === 'staff';
    const q = filter.q.trim().toLocaleLowerCase('vi');
    const people = C.sortPeople(data.crew.filter((p) =>
      (!filter.boat || p.boatId === filter.boat) && (!q || p.name.toLocaleLowerCase('vi').includes(q)) &&
      (C.isWorking(p) || keys.some((k) => C.attendanceCode(index, k, p)))), data.boats);
    const boatName = (id) => data.boats.find((b) => b.id === id)?.name || '';
    const limit = data.settings.find((s) => s.id === 'quota:' + filter.month)?.value ?? C.P_LIMIT_DEFAULT;

    const setMonth = (m) => {
      filter.month = m;
      selected.clear();
      if (S.from && m + '-01' < S.from && S.online) Store.sync(m + '-01');
      App.render();
    };
    const shift = (n) => {
      const d = new Date(filter.month + '-01T00:00:00Z');
      d.setUTCMonth(d.getUTCMonth() + n);
      setMonth(d.toISOString().slice(0, 7));
    };
    const toolbar = h('div.toolbar', null,
      button('‹', () => shift(-1), '', { 'aria-label': 'Tháng trước' }),
      h('input', { type: 'month', 'data-k': 'att.month', id: 'attMonth', 'aria-label': 'Tháng', value: filter.month, onchange: (e) => e.target.value && setMonth(e.target.value) }),
      button('›', () => shift(1), '', { 'aria-label': 'Tháng sau' }),
      staff ? null : select({ 'data-k': 'att.boat', 'aria-label': 'Tàu', onchange: (e) => { filter.boat = e.target.value; selected.clear(); App.render(); } }, [['', 'Tất cả tàu'], ...data.boats.map((b) => [b.id, b.name])], filter.boat),
      h('input', { type: 'search', 'data-k': 'att.q', placeholder: 'Tìm tên…', value: filter.q, onchange: (e) => { filter.q = e.target.value; App.render(); } }),
      staff ? null : button('Xuất Excel', async () => {
        try {
          download(await Excel.attendance(data, keys, people), `Bang_cong_${filter.month.replace('-', '_')}.xlsx`);
        } catch (e) {
          toast('Không xuất được: ' + e.message, 'bad');
        }
      }, 'primary', { id: 'attExport' }));
    root.append(toolbar);

    if (S.from && filter.month + '-01' < S.from) root.append(h('p.note.warn', null, 'Tháng này chưa được tải đủ. Kết nối mạng rồi chọn lại.'));
    const drafts = data.trips.filter((t) => t.id.startsWith(filter.month) && !t.locked && t.id <= today).map((t) => Number(t.id.slice(8))).sort((a, b) => a - b);
    if (drafts.length) root.append(h('p.note.warn', null, `Ngày ${drafts.join(', ')} chưa chốt nên chưa được tính công.`));

    const rows = people.map((p) => {
      const codes = keys.map((k) => C.attendanceCode(index, k, p));
      const tally = {};
      codes.forEach((c) => c && (tally[c] = (tally[c] || 0) + 1));
      return { p, codes, tally };
    });

    if (staff || matchMedia('(max-width: 700px)').matches) {
      phone(root, rows, keys, index, boatName, limit, edit);
      return;
    }

    const used = C.ATT_CODES.map((c) => c[0]).filter((c) => rows.some((r) => r.tally[c]));
    const allKeys = [];
    rows.forEach((r, i) => keys.forEach((k, j) => allKeys.push([`${k}|${r.p.id}`, i, j])));
    const click = (i, j, e) => {
      const id = `${keys[j]}|${rows[i].p.id}`;
      if (e.shiftKey && anchor) {
        const [a, b] = anchor;
        for (let x = Math.min(a, i); x <= Math.max(a, i); x++) for (let y = Math.min(b, j); y <= Math.max(b, j); y++) selected.add(`${keys[y]}|${rows[x].p.id}`);
      } else if (e.ctrlKey || e.metaKey) {
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        anchor = [i, j];
      } else {
        selected = new Set([id]);
        anchor = [i, j];
      }
      paint();
    };
    let bar;
    const paint = () => {
      table.querySelectorAll('td[data-cell]').forEach((td) => td.classList.toggle('sel', selected.has(td.dataset.cell)));
      bar.hidden = !selected.size;
      bar.querySelector('b').textContent = selected.size;
    };

    const table = h('table.att', null,
      h('thead', null, h('tr', null, h('th.name', null, 'Thuyền viên'), keys.map((k) => h('th', { class: C.weekday(k) === 'Chủ nhật' ? 'sun' : '' }, Number(k.slice(8)))), used.map((c) => h('th.total', null, c)))),
      h('tbody', null, rows.map((r, i) => h('tr', null,
        h('th.name', null, r.p.name, h('small', null, `${C.primaryRole(r.p)} · ${boatName(r.p.boatId)}`)),
        keys.map((k, j) => {
          const assigned = index.assigned[k]?.[r.p.id];
          const moved = assigned && assigned !== r.p.boatId && r.codes[j] === 'NĐ';
          const adj = index.adjust[k + '|' + r.p.id];
          return h('td', {
            class: tone(r.codes[j]) + (adj ? ' adj' : '') + (moved ? ' moved' : ''),
            'data-cell': edit ? `${k}|${r.p.id}` : null,
            title: [moved ? 'Điều động sang ' + boatName(assigned) : '', adj ? 'Sửa tay' + (adj.reason ? ': ' + adj.reason : '') : ''].filter(Boolean).join(' · ') || null,
            onclick: edit ? (e) => click(i, j, e) : null,
          }, r.codes[j]);
        }),
        used.map((c) => h('td.total', { class: c === 'P' && (r.tally.P || 0) > limit ? 'over' : '' }, r.tally[c] || ''))))));

    if (edit) {
      const code = select({ id: 'attCode', 'aria-label': 'Mã công' }, C.ATT_CODES.map(([c, n]) => [c, `${c} – ${n}`]), 'NĐ');
      const reason = h('input', { placeholder: 'Lý do (không bắt buộc)', id: 'attReason' });
      bar = h('div.actions.sticky.editbar', { hidden: !selected.size }, h('span', null, 'Đã chọn ', h('b', null, selected.size), ' ô'), code, reason,
        button('Áp dụng', () => apply(code.value, reason.value), 'primary', { id: 'attApply' }),
        button('Tự tính lại', () => apply('', ''), '', { id: 'attClear' }),
        button('Bỏ chọn', () => { selected.clear(); paint(); }, 'ghost'));
      root.append(h('p.muted', null, 'Bấm một ô để chọn; Shift + bấm để chọn cả vùng; Ctrl + bấm để chọn thêm.'));
    }

    root.append(people.length ? h('div.scroll-x', null, table) : h('p.note', null, 'Không có thuyền viên phù hợp.'));
    if (bar) {
      root.append(bar);
      paint();
    }
    footer(root, rows, limit, boatName, edit);

    function apply(code, reason) {
      const ops = [];
      let blocked = 0;
      for (const id of selected) {
        const [date, personId] = id.split('|');
        if (C.LEAVE_ATT_CODES.includes(code) && index.assigned[date]?.[personId]) {
          blocked++;
          continue;
        }
        if (!code && !index.adjust[id]) continue;
        ops.push({ type: 'adjust.set', date, personId, code, reason });
      }
      if (blocked) toast(`${blocked} ô bị bỏ qua vì người đó đang có tên trong danh sách chạy tàu. Hãy báo nghỉ hoặc bỏ tên trước.`, 'bad');
      selected.clear();
      if (ops.length) Store.change(ops);
      else App.render();
    }
  };

  function footer(root, rows, limit, boatName, edit) {
    const over = rows.filter((r) => (r.tally.P || 0) > limit);
    root.append(h('section.card', null,
      h('h2', null, 'Ngày nghỉ theo quy định (P)'),
      h('div.toolbar', null, h('span', null, 'Hạn mức trong tháng:'),
        edit ? h('input.num', { type: 'number', min: 0, max: 31, 'data-k': 'att.quota', 'aria-label': 'Hạn mức ngày P', value: limit, onchange: (e) => {
          const n = Number(e.target.value);
          if (e.target.value === '' || !Number.isInteger(n) || n < 0 || n > 31) return toast('Nhập số từ 0 đến 31.', 'bad');
          Store.change({ type: 'quota.set', month: filter.month, value: n });
        } }) : h('b', null, limit), h('span', null, 'ngày/người')),
      over.length ? h('ul', null, over.map((r) => h('li', null, `${r.p.name} (${boatName(r.p.boatId)}): ${r.tally.P} ngày, vượt ${r.tally.P - limit}`)))
        : h('p.muted', null, 'Không ai vượt hạn mức.')),
    h('details.card', null, h('summary', null, 'Ý nghĩa các mã công'), h('dl.legend', null, C.ATT_CODES.map(([c, n]) => [h('dt', null, c), h('dd', null, n)]))));
  }

  /* Điện thoại: danh sách người, bấm để xem lịch tháng. */
  function phone(root, rows, keys, index, boatName, limit, edit) {
    if (!rows.length) {
      root.append(h('p.note', null, S.syncing ? 'Đang tải…' : 'Không có dữ liệu.'));
      return;
    }
    root.append(h('div.people', null, rows.map((r) => {
      const isOpen = filter.person === r.p.id;
      const summary = C.ATT_CODES.map((c) => c[0]).filter((c) => r.tally[c]).map((c) => `${c}: ${r.tally[c]}`).join(' · ') || 'Chưa có công';
      const card = h('section.card.person', { 'data-person': r.p.id },
        h('button.head', { type: 'button', 'aria-expanded': String(isOpen), onclick: () => { filter.person = isOpen ? '' : r.p.id; App.render(); } },
          h('strong', null, r.p.name), h('small', null, `${C.primaryRole(r.p)} · ${boatName(r.p.boatId)}`), h('small', { class: (r.tally.P || 0) > limit ? 'bad' : '' }, summary)));
      if (isOpen) {
        const lead = (new Date(keys[0] + 'T00:00:00Z').getUTCDay() + 6) % 7;
        card.append(h('div.calendar', null,
          ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => h('b', null, d)),
          Array.from({ length: lead }, () => h('span')),
          keys.map((k, j) => h('button.day', { type: 'button', class: tone(r.codes[j]), disabled: !edit, onclick: () => editOne(r.p, k, index) },
            h('small', null, Number(k.slice(8))), h('strong', null, r.codes[j] || '·')))));
      }
      return card;
    })));
  }

  function editOne(p, date, index) {
    const code = select({}, [['', 'Tự tính'], ...C.ATT_CODES.map(([c, n]) => [c, `${c} – ${n}`])], index.adjust[date + '|' + p.id]?.code || '');
    const reason = h('input', { value: index.adjust[date + '|' + p.id]?.reason || '' });
    modal(`${p.name} · ${C.viDate(date)}`, h('div.stack', null, field('Mã công', code), field('Lý do', reason)), (close) => [button('Huỷ', close), button('Lưu', () => {
      if (C.LEAVE_ATT_CODES.includes(code.value) && index.assigned[date]?.[p.id]) return toast('Đang có tên trong danh sách chạy tàu, không chấm mã nghỉ.', 'bad');
      close();
      Store.change({ type: 'adjust.set', date, personId: p.id, code: code.value, reason: reason.value });
    }, 'primary')]);
  }
})();
