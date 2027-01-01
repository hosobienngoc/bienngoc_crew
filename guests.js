/* Số khách theo tàu: xem từng tháng hoặc cả năm, nhập bổ sung số khách cho các ngày đã có danh sách.
   Ngày chưa có số khách để trống và được BỎ QUA khi tính tổng. Xuất Excel cho kế toán. */
(function () {
  'use strict';
  const { h, button, toast, badge, download } = UI;
  const C = Core;
  const S = Store.state;

  let month = '';
  let yearView = false;
  const thisMonth = () => C.todayISO().slice(0, 7);
  const shift = (m, n) => {
    const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1));
    return d.toISOString().slice(0, 7);
  };
  const monthDays = (m) => C.monthDays(m);
  const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

  /* Ghi số khách của một tàu trong một ngày (giữ nguyên mọi thông tin khác của danh sách). */
  async function saveCell(trip, boatId, field, raw) {
    const text = String(raw).trim();
    if (text !== '' && !/^\d{1,5}$/.test(text)) return toast('Nhập số nguyên từ 0 trở lên, hoặc để trống nếu chưa có số liệu.', 'bad');
    const rec = C.clone(trip);
    rec.boats = rec.boats || {};
    rec.boats[boatId] = Object.assign({}, C.TRIP_DEFAULTS, rec.boats[boatId] || {});
    const b = rec.boats[boatId];
    if (String(b[field] == null ? '' : b[field]) === text) return;
    b[field] = text;
    if (text !== '' && C.hasNum(b.guests) && C.hasNum(b.children) && Number(b.children) > Number(b.guests)) return toast('Số trẻ em không được nhiều hơn số khách.', 'bad');
    rec.imported = true; // cho phép lưu khi các mục khác (giờ, tuyến) chưa nhập
    try { await Store.change({ type: 'trip.save', record: rec }); } catch (e) { toast(e.message, 'bad'); }
  }

  function monthTable(boats, editable) {
    const days = monthDays(month);
    const trips = Object.fromEntries(S.view.trips.map((t) => [t.id, t]));
    const head = h('tr', null, h('th', null, 'Ngày'), boats.map((b) => h('th', { colspan: 2 }, b.name)));
    const sub = h('tr', null, h('th'), boats.map(() => [h('th', null, 'Khách'), h('th', null, 'Trẻ em')]));
    const rows = days.map((date) => {
      const t = trips[date];
      const d = new Date(date + 'T00:00:00Z').getUTCDay();
      return h('tr', { class: d === 0 ? 'sun' : '', 'data-gday': date },
        h('td', null, `${date.slice(8)}/${date.slice(5, 7)} `, h('small', null, WD[d])),
        boats.map((b) => {
          const runs = t && t.locked && (t.selected || []).includes(b.id);
          if (!runs) return [h('td.dim', null, t ? '·' : ''), h('td.dim')];
          const v = (t.boats || {})[b.id] || {};
          const cell = (field) => (editable
            ? h('td', null, h('input.num', { type: 'number', min: 0, inputmode: 'numeric', value: v[field] == null ? '' : v[field], 'data-k': `g.${date}.${b.id}.${field}`, 'aria-label': `${field === 'guests' ? 'Số khách' : 'Trẻ em'} ${b.name} ngày ${date}`, onchange: (e) => saveCell(t, b.id, field, e.target.value) }))
            : h('td.num', null, v[field] == null || v[field] === '' ? '' : String(v[field])));
          return [cell('guests'), cell('children')];
        }));
    });
    const foot = h('tr.total', null, h('th', null, 'Cộng'), boats.map((b) => {
      const st = C.boatGuestStats(S.view, b.id, month + '-01', month + '-31');
      return [h('th.num', null, String(st.guests)), h('th.num', null, String(st.children))];
    }));
    const note = h('tr.total', null, h('th', null, 'Chuyến'), boats.map((b) => {
      const st = C.boatGuestStats(S.view, b.id, month + '-01', month + '-31');
      return h('td', { colspan: 2 }, `${st.trips} chuyến`, st.missing ? h('small.warn', null, ` · ${st.missing} chưa có số khách`) : '');
    }));
    return h('div.scroll-x', null, h('table.list.guest-grid', { id: 'guestGrid' }, h('thead', null, head, sub), h('tbody', null, rows), h('tfoot', null, foot, note)));
  }

  function yearTable(boats) {
    const year = month.slice(0, 4);
    const rows = [];
    const sum = boats.map(() => ({ trips: 0, guests: 0, children: 0, missing: 0 }));
    for (let m = 1; m <= 12; m++) {
      const mm = `${year}-${String(m).padStart(2, '0')}`;
      rows.push(h('tr', { 'data-gmonth': mm }, h('td', null, `Tháng ${m}`), boats.map((b, i) => {
        const st = C.boatGuestStats(S.view, b.id, mm + '-01', mm + '-31');
        sum[i].trips += st.trips; sum[i].guests += st.guests; sum[i].children += st.children; sum[i].missing += st.missing;
        return [h('td.num', null, String(st.trips)), h('td.num', null, st.withData ? String(st.guests) : '—'), h('td.num', null, st.missing ? h('small.warn', null, String(st.missing)) : '')];
      })));
    }
    const foot = h('tr.total', null, h('th', null, 'Cả năm'), boats.map((b, i) => [h('th.num', null, String(sum[i].trips)), h('th.num', null, String(sum[i].guests)), h('th.num', null, sum[i].missing ? String(sum[i].missing) : '')]));
    return h('div.scroll-x', null, h('table.list', { id: 'guestYear' },
      h('thead', null, h('tr', null, h('th', null, 'Tháng'), boats.map((b) => h('th', { colspan: 3 }, b.name))), h('tr', null, h('th'), boats.map(() => [h('th', null, 'Chuyến'), h('th', null, 'Khách'), h('th', null, 'Chưa có')]))),
      h('tbody', null, rows), h('tfoot', null, foot)));
  }

  Views.guests = function (root) {
    if (!month) month = thisMonth();
    const go = (m) => {
      if (!/^\d{4}-\d{2}$/.test(m)) return;
      month = m;
      if (S.from && m + '-01' < S.from && S.online) Store.sync(m + '-01');
      App.render();
    };
    const needYear = () => {
      const from = month.slice(0, 4) + '-01-01';
      return S.from && S.from > from && S.online ? from : '';
    };
    if (yearView && needYear()) Store.sync(needYear());
    const boats = S.view.boats.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    const editable = App.canEdit() && (S.user.role === 'admin' || !(S.archivedBefore && month + '-31' < S.archivedBefore));
    root.append(h('div.plan-bar', null,
      h('h2', null, 'Số khách theo tàu'),
      h('div.plan-nav', null,
        button('‹', () => go(shift(month, yearView ? -12 : -1)), '', { 'aria-label': 'Trước', id: 'gPrev' }),
        h('input', { type: 'month', value: month, 'data-k': 'guests.month', 'aria-label': 'Tháng', id: 'gMonth', onchange: (e) => go(e.target.value) }),
        button('›', () => go(shift(month, yearView ? 12 : 1)), '', { 'aria-label': 'Sau', id: 'gNext' })),
      h('div.plan-tools', null,
        button(yearView ? 'Xem theo tháng' : 'Xem cả năm', () => { yearView = !yearView; App.render(); }, '', { id: 'gToggle' }),
        button(`Xuất Excel năm ${month.slice(0, 4)}`, async () => {
          if (needYear()) await Store.sync(needYear());
          download(await Excel.guests(S.view, month.slice(0, 4)), `SoKhach_${month.slice(0, 4)}.xlsx`);
        }, '', { id: 'gExcel' }))));
    root.append(h('p.muted', null, 'Chỉ tính các ngày đã chốt danh sách. Ngày chưa có số khách để trống và được bỏ qua (không tính là 0). ' + (editable && !yearView ? 'Nhập hoặc sửa số khách ngay trong bảng; ô trống nghĩa là chưa có số liệu.' : '')));
    if (S.archivedBefore && month + '-01' < S.archivedBefore) root.append(h('p.note', { id: 'gArchived' }, `Dữ liệu trước ${S.archivedBefore} được lấy từ file "Lưu trữ" theo năm. ${S.user.role === 'admin' ? 'Chỉ quản trị viên được sửa; dữ liệu sửa sẽ tự chuyển lại file Lưu trữ vào đêm sau.' : 'Chỉ xem, không sửa được (xuất Excel nếu cần).'}`));
    if (S.from && month + '-01' < S.from && !S.online) root.append(h('p.note.warn', null, 'Dữ liệu tháng này chưa được tải. Kết nối mạng rồi chọn lại.'));
    root.append(yearView ? yearTable(boats) : monthTable(boats, editable));
  };
})();
