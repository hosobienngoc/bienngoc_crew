/* Trang "Hôm nay": lập danh sách tàu chạy, chốt ngày, xuất 2 tệp Excel. */
(function () {
  'use strict';
  const { h, select, field, button, badge, toast, confirmBox, download } = UI;
  const C = Core;
  const S = Store.state;
  let date = '';
  const open = new Set();

  const MONEY = [
    ['group', 'Tên đoàn', 'text'], ['ticketGuests', 'Số khách tính vé', 'number', 'Bỏ trống = số khách đăng ký'], ['ticketPrice', 'Đơn giá vé', 'number'],
    ['kayaks', 'Số kayak', 'number'], ['kayakPrice', 'Đơn giá kayak', 'number'], ['water', 'Tiền bình nước', 'number'], ['change', 'Tiền thừa', 'number'],
  ];
  const TIMES = [['arrival', 'Giờ vào cảng', 'time'], ['departure', 'Giờ rời cảng', 'time'], ['route', 'Tuyến hành trình', 'text']];

  Views.today = function (root) {
    const today = C.todayISO();
    date = date || today;
    const data = S.view;
    if (!data.boats.length) {
      root.append(h('p.note', null, S.syncing ? 'Đang tải dữ liệu…' : 'Chưa có dữ liệu. Hãy đồng bộ khi có mạng.'));
      return;
    }
    const saved = data.trips.find((t) => t.id === date);
    const trip = saved ? C.clone(saved) : C.newTrip(date, data);
    for (const b of data.boats) trip.boats[b.id] = trip.boats[b.id] || Object.assign({}, C.TRIP_DEFAULTS, { crew: [] });
    const editable = App.canEdit() && !trip.locked && (!S.from || date >= S.from);
    const crewById = C.indexBy(data.crew);

    const save = (change) => {
      change(trip);
      const rec = C.clone(trip);
      delete rec.v;
      Store.change({ type: 'trip.save', record: rec });
    };

    const picker = h('input', { type: 'date', 'data-k': 'date', value: date, onchange: (e) => go(e.target.value) });
    const go = (d) => {
      if (!d) return;
      date = d;
      if (S.from && d < S.from && S.online) Store.sync(d.slice(0, 8) + '01');
      App.render();
    };
    root.append(h('div.toolbar', null,
      button('‹', () => go(C.addDays(date, -1)), '', { 'aria-label': 'Ngày trước' }), picker, button('›', () => go(C.addDays(date, 1)), '', { 'aria-label': 'Ngày sau' }),
      button('Hôm nay', () => go(today), date === today ? 'on' : ''), button('Ngày mai', () => go(C.addDays(today, 1)), date === C.addDays(today, 1) ? 'on' : ''),
      h('span.grow', null, C.weekday(date) + ', ' + C.viDate(date)),
      trip.locked ? badge('Đã chốt', 'ok') : saved ? badge('Bản nháp', 'warn') : badge('Chưa lập', '')));

    if (S.from && date < S.from) root.append(h('p.note.warn', null, 'Ngày này nằm ngoài dữ liệu đã tải. Kết nối mạng để xem.'));

    root.append(h('div.boats', null, data.boats.map((b) => boatCard(b, trip, data, crewById, editable, save))));

    const issues = C.tripIssues(trip, data);
    const pendingLeaves = data.leaves.filter((l) => l.status === 'pending');
    const assigned = new Set(trip.selected.flatMap((id) => trip.boats[id].crew.map((c) => c.id)));
    const onLeave = data.leaves.filter((l) => l.status === 'approved' && C.covers(l, date));
    const idle = data.crew.filter((p) => C.isWorking(p) && !assigned.has(p.id) && !onLeave.some((l) => l.personId === p.id) && trip.selected.includes(p.boatId)).sort(C.byName);

    const summary = h('section.card.summary', null,
      h('div.stats', null,
        h('span', null, h('b', null, trip.selected.length), ' tàu chạy'),
        h('span', null, h('b', null, assigned.size), ' người đi tàu'),
        h('span', null, h('b', null, onLeave.length), ' người nghỉ'),
        pendingLeaves.length && App.canEdit() ? button(`${pendingLeaves.length} đơn nghỉ chờ duyệt →`, () => App.go('leave'), 'warn') : null),
      idle.length ? h('p', null, h('strong', null, 'Chưa bố trí: '), idle.map((p) => p.name).join(', ')) : null,
      onLeave.length ? h('p', null, h('strong', null, 'Đang nghỉ: '), onLeave.map((l) => `${crewById[l.personId]?.name || l.personId} (${l.type})`).join(', ')) : null,
      issues.errors.length ? h('ul.issues.bad', null, issues.errors.map((x) => h('li', null, x))) : null,
      issues.warnings.length ? h('ul.issues.warn', null, issues.warnings.map((x) => h('li', null, x))) : null);
    root.append(summary);

    const actions = h('div.actions.sticky', null);
    if (App.canEdit()) {
      if (trip.locked) {
        actions.append(button('Mở khoá để sửa', async () => {
          if (await confirmBox('Mở khoá ngày ' + C.viDate(date), 'Trong lúc mở khoá, ngày này chưa được tính công. Sửa xong nhớ chốt lại.', 'Mở khoá')) save((t) => (t.locked = false));
        }, '', { id: 'unlock' }));
      } else {
        if (!saved) actions.append(button('Lưu nháp', () => save(() => {}), '', { id: 'saveDraft', disabled: !editable }));
        actions.append(
          button('Chốt ngày', async () => {
            const now = C.tripIssues(trip, data);
            if (now.errors.length) return toast('Còn thiếu: ' + now.errors.slice(0, 4).join('; '), 'bad');
            if (await confirmBox('Chốt ngày ' + C.viDate(date), preview(trip, data, crewById, now.warnings), 'Chốt ngày')) save((t) => (t.locked = true));
          }, 'primary', { id: 'lock', disabled: !editable }));
      }
    }
    actions.append(button('Xuất 2 tệp Excel', () => exportFiles(trip, data, crewById), trip.locked || !App.canEdit() ? 'primary' : '', { id: 'export' }));
    root.append(actions);
  };

  function preview(trip, data, crewById, warnings) {
    return h('div', null,
      warnings.length ? h('ul.issues.warn', null, warnings.map((x) => h('li', null, x))) : null,
      data.boats.filter((b) => trip.selected.includes(b.id)).map((b) => h('div', null,
        h('h3', null, `${b.name} · ${trip.boats[b.id].guests} khách · ${trip.boats[b.id].crew.length} thuyền viên`),
        h('ol', null, C.sortMembers(trip.boats[b.id].crew, crewById).map((m) => h('li', null, `${crewById[m.id].name} — ${m.role}`))))));
  }

  async function exportFiles(trip, data, crewById) {
    const issues = C.tripIssues(trip, data);
    if (issues.errors.length) return toast('Cần sửa trước khi xuất: ' + issues.errors.slice(0, 4).join('; '), 'bad');
    if (!(await confirmBox(trip.locked ? 'Xuất danh sách ngày ' + C.viDate(date) : 'Ngày này CHƯA CHỐT. Vẫn xuất?', preview(trip, data, crewById, issues.warnings), 'Xuất Excel'))) return;
    try {
      const templates = await Store.templates();
      const out = await Excel.daily(templates, data, date, trip);
      const suffix = date.split('-').reverse().join('');
      download(out.crew, `Danh_sach_thuyen_vien_${suffix}.xlsx`);
      setTimeout(() => download(out.port, `Bao_khach_vao_roi_cang_${suffix}.xlsx`), 400);
      toast('Đã tạo 2 tệp Excel trong thư mục tải xuống.', 'ok');
    } catch (e) {
      console.error(e);
      toast('Không xuất được: ' + e.message, 'bad');
    }
  }

  function boatCard(b, trip, data, crewById, editable, save) {
    const v = trip.boats[b.id];
    const on = trip.selected.includes(b.id);
    const k = (name) => `${b.id}.${name}`;
    const input = (name, label, type, hint, cls) => field(label, h('input', {
      type, value: v[name], 'data-k': k(name), disabled: !editable, class: cls || '', min: type === 'number' ? 0 : null,
      inputmode: type === 'number' ? 'numeric' : null,
      onchange: (e) => save((t) => (t.boats[b.id][name] = e.target.value)),
    }), hint);

    const toggle = h('label.switch', null,
      h('input', {
        type: 'checkbox', checked: on, disabled: !editable, 'data-k': k('on'), 'data-boat': b.id,
        onchange: (e) => save((t) => {
          const set = new Set(t.selected);
          if (e.target.checked) set.add(b.id);
          else set.delete(b.id);
          t.selected = data.boats.map((x) => x.id).filter((id) => set.has(id));
        }),
      }), h('strong', null, b.name), h('small', null, b.reg));

    const card = h('section.card.boat', { class: on ? '' : 'off', 'data-card': b.id }, toggle);
    if (!on) {
      card.append(h('p.muted', null, 'Tàu đỗ'));
      return card;
    }
    card.append(input('guests', 'Số khách đăng ký', 'number', null, 'guests' + (v.guests === '' ? ' missing' : '')));

    const busy = new Set(trip.selected.flatMap((id) => trip.boats[id].crew.map((c) => c.id)));
    const free = data.crew.filter((p) => C.isWorking(p) && !busy.has(p.id) && !C.leaveOn(data.leaves, p.id, date));
    const options = (first) => {
      const own = free.filter((p) => p.boatId === b.id).sort(C.byName);
      const other = free.filter((p) => p.boatId !== b.id).sort(C.byName);
      const boatName = (id) => data.boats.find((x) => x.id === id)?.name || 'Chưa phân tàu';
      const opt = (p) => h('option', { value: p.id }, `${p.name} · ${C.primaryRole(p)}${p.boatId === b.id ? '' : ' · ' + boatName(p.boatId)}`);
      return [h('option', { value: '' }, first), own.length ? h('optgroup', { label: 'Của tàu này' }, own.map(opt)) : null, other.length ? h('optgroup', { label: 'Tàu khác / điều động' }, other.map(opt)) : null];
    };

    const list = h('ul.crew');
    for (const m of C.sortMembers(v.crew, crewById)) {
      const p = crewById[m.id];
      const roles = [...new Set([m.role, ...C.qualifications(p), ...C.REPORT_ROLES])];
      const cert = p.doc !== undefined ? C.memberCert(p, m) : null;
      const left = cert ? C.daysUntil(cert.expiry, date) : null;
      const certs = (p.certificates || []).filter((c) => c.number && (c.roles || []).map(C.normRole).includes(m.role));
      const update = (fn) => save((t) => {
        const x = t.boats[b.id].crew.find((c) => c.id === m.id);
        if (x) fn(x, t.boats[b.id]);
      });
      list.append(h('li', { 'data-member': m.id },
        select({ class: 'role', disabled: !editable, 'data-k': k('role.' + m.id), 'aria-label': 'Chức vụ của ' + p.name, onchange: (e) => update((x) => { x.role = e.target.value; delete x.cert; }) }, roles.map((r) => [r, r]), m.role),
        editable
          ? h('select.person', {
              'data-k': k('who.' + m.id), 'aria-label': 'Thay ' + p.name,
              onchange: (e) => e.target.value && update((x, boat) => {
                const i = boat.crew.indexOf(x);
                boat.crew[i] = { id: e.target.value, role: x.role };
              }),
            }, options(p.name))
          : h('span.person', null, p.name),
        editable ? button('✕', () => update((x, boat) => boat.crew.splice(boat.crew.indexOf(x), 1)), 'ghost', { 'aria-label': 'Bỏ ' + p.name }) : null,
        certs.length > 1 && editable
          ? select({ class: 'cert', 'data-k': k('cert.' + m.id), 'aria-label': 'Bằng dùng cho ' + p.name, onchange: (e) => update((x) => {
              const c = certs.find((y) => y.id === e.target.value);
              if (c) x.cert = { id: c.id, number: c.number, expiry: c.expiry || '' };
              else delete x.cert;
            }) }, [['', 'Bằng mặc định · ' + C.certFor(p, m.role).number], ...certs.map((c) => [c.id, `${c.type} · ${c.number}`])], m.cert?.id || '')
          : null,
        left !== null && left < 0 ? h('small.bad', null, 'Bằng đã hết hạn') : left !== null && left <= 30 ? h('small.warn', null, `Bằng còn ${left} ngày`) : null));
    }
    card.append(list);
    const missing = ['Thuyền trưởng', 'Máy trưởng'].filter((r) => !v.crew.some((m) => C.normRole(m.role) === r));
    if (missing.length) card.append(h('p.missing-role', null, 'Thiếu ' + missing.join(', ').toLowerCase()));
    if (editable) {
      card.append(h('select.add', {
        'data-k': k('add'), 'aria-label': 'Thêm thuyền viên lên ' + b.name,
        onchange: (e) => {
          const p = crewById[e.target.value];
          if (!p) return;
          const has = (r) => v.crew.some((m) => C.normRole(m.role) === r);
          const q = C.qualifications(p);
          const role = q.find((r) => !((r === 'Thuyền trưởng' || r === 'Máy trưởng') && has(r))) || q[0] || 'Phục vụ';
          save((t) => t.boats[b.id].crew.push({ id: p.id, role }));
        },
      }, options('+ Thêm người…')));
    }
    const more = h('details', {
      open: open.has(b.id),
      ontoggle: (e) => (e.target.open ? open.add(b.id) : open.delete(b.id)),
    }, h('summary', null, `Giờ, tuyến, tiền vé · ${v.arrival}–${v.departure}`),
    h('div.grid2', null, TIMES.map((f) => input(f[0], f[1], f[2])), MONEY.map((f) => input(f[0], f[1], f[2], f[3]))));
    card.append(more);
    return card;
  }
})();
