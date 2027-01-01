/* Trang "Tổng quan": trang mở đầu, mỗi loại tài khoản xem bộ chỉ số riêng. */
(function () {
  'use strict';
  const { h, button, badge } = UI;
  const C = Core;
  const S = Store.state;
  let users = null;
  let usersFor = '';
  let loading = false;

  const num = (x) => Number(x) || 0;
  const fmt = (x) => num(x).toLocaleString('vi-VN');
  const dm = (iso) => C.viDate(iso).slice(0, 5);
  const span = (l) => (l.from === l.to ? dm(l.from) : `${dm(l.from)} – ${dm(l.to)}`);
  const leaveName = (code) => (C.LEAVE_TYPES.find((t) => t[0] === code) || [code, code])[1];

  const tile = (id, value, label, sub, tone, onclick) =>
    h(onclick ? 'button.tile' : 'div.tile', { type: onclick ? 'button' : null, class: tone || '', 'data-tile': id, onclick },
      h('b', null, value), h('span', null, label), sub ? h('small', null, sub) : null);
  const card = (title, note, ...children) =>
    h('section.card', null, h('div.card-head', null, h('h2', null, title), note ? h('span.muted', null, note) : null), children);
  const table = (head, rows, attrs) => h('div.table-wrap', null, h('table.stat', attrs || null,
    h('thead', null, h('tr', null, head.map((x) => h('th', null, x)))),
    h('tbody', null, rows.map((r) => h('tr', null, r.map((x) => h('td', null, x)))))));

  const openDay = (date, boatId) => () => {
    Views.today.show(date, boatId);
    App.go('today');
  };

  Views.home = function (root) {
    const data = S.view;
    const today = C.todayISO();
    root.append(h('div.hello', null,
      h('h2', null, 'Xin chào, ' + (S.user.name || S.user.username)),
      h('span.muted', null, `${C.ROLE_NAMES[S.user.role]} · ${C.weekday(today)}, ${C.viDate(today)}`)));
    if (!data.boats.length) {
      root.append(h('p.note', null, S.syncing || !S.lastSync ? 'Đang tải dữ liệu…' : 'Chưa có dữ liệu trên hệ thống.'));
      if (S.user.role === 'admin') root.append(accounts());
      return;
    }
    if (S.user.role === 'staff') staffBoard(root, data, today);
    else officeBoard(root, data, today);
  };

  /* Số liệu một ngày ĐÃ LƯU (chưa lưu thì trả null, không lấy danh sách gợi ý). */
  function dayStats(data, date, crewById) {
    const trip = data.trips.find((t) => t.id === date);
    if (!trip) return null;
    const boats = data.boats.map((b) => {
      const on = trip.selected.includes(b.id);
      const v = trip.boats[b.id] || Object.assign({}, C.TRIP_DEFAULTS, { crew: [] });
      const crew = on ? v.crew.filter((m) => crewById[m.id]) : [];
      return { b, on, v, crew, guests: on ? num(v.guests) : 0, total: on ? C.tripTotal(v) : 0 };
    });
    const running = boats.filter((x) => x.on);
    return {
      trip, boats, running,
      guests: running.reduce((n, x) => n + x.guests, 0),
      total: running.reduce((n, x) => n + x.total, 0),
      crew: new Set(running.flatMap((x) => x.crew.map((m) => m.id))),
    };
  }

  function proposalCard(data) {
    const n = (data.proposals || []).filter((x) => x.status === 'pending').length;
    if (!n) return [];
    return [card('Đề xuất của nhân viên tàu', `${n} đang chờ xử lý`, h('p', { id: 'proposalNote' }, 'Nhân viên tàu đề xuất thay đổi thông tin thuyền viên.'), button('Xem đề xuất', () => App.go('proposals'), 'primary', { id: 'proposalOpen' }))];
  }

  /* Thông báo: nhân viên tàu vừa cập nhật bằng cấp. "Đã xem" và "Ẩn" nhớ riêng trên từng máy, từng tài khoản. */
  const SEEN_KEY = 'bn.noticeSeen'; // mốc cũ (bản trước): mọi thông báo đến mốc này coi như đã xem
  const stateKey = () => 'bn.noticeState.' + ((S.user && S.user.username) || '');
  const seenAt = () => { try { return localStorage.getItem(SEEN_KEY) || ''; } catch (e) { return ''; } };
  const loadState = () => {
    try { const o = JSON.parse(localStorage.getItem(stateKey()) || '{}'); return { seen: new Set(o.seen || []), hidden: new Set(o.hidden || []) }; } catch (e) { return { seen: new Set(), hidden: new Set() }; }
  };
  const saveState = (st) => {
    try { localStorage.setItem(stateKey(), JSON.stringify({ seen: [...st.seen].slice(-400), hidden: [...st.hidden].slice(-400) })); } catch (e) { /* bỏ qua */ }
  };
  function certNotices(data) {
    const list = (data.notices || []).filter((n) => n.kind === 'cert');
    if (!list.length) return [];
    const st = loadState();
    const legacy = seenAt();
    const isSeen = (n) => st.seen.has(n.id) || (legacy && n.at <= legacy);
    const visible = list.filter((n) => !st.hidden.has(n.id));
    const fresh = visible.filter((n) => !isSeen(n));
    const read = visible.filter(isSeen);
    const hiddenCount = list.length - visible.length;
    const update = (fn) => { fn(st); saveState(st); App.render(); };
    const when = (iso) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const open = (n) => { st.seen.add(n.id); saveState(st); Views.crew.open(n.personId); };
    const row = (n, isFresh) => h('li', { 'data-notice': n.id, class: isFresh ? 'fresh' : 'read' },
      h('span', null, h('strong', null, n.personName), ` (${n.boatName || 'chưa phân tàu'}) · ${n.certType || 'bằng cấp'} · ${when(n.at)} · ${n.by}`,
        h('small', { class: 'muted block' }, n.changes.join('; '))),
      h('span.notice-btns', null,
        S.user.role === 'manager' && !n.personId ? null : button('Xem hồ sơ', () => open(n), '', { 'data-notice-open': n.id }),
        isFresh ? button('Đã xem', () => update((x) => x.seen.add(n.id)), 'ghost', { 'data-notice-seen': n.id }) : button('Ẩn', () => update((x) => x.hidden.add(n.id)), 'ghost', { 'data-notice-hide': n.id })));
    return [card('Thông báo bằng cấp', fresh.length ? `${fresh.length} mới` : 'Không có thông báo mới',
      fresh.length ? h('ul.todo', { id: 'certNotices' }, fresh.slice(0, 30).map((n) => row(n, true))) : h('p.muted', { id: 'certNotices' }, read.length ? 'Đã xem hết. Thông báo cũ nằm ở mục "Đã xem" bên dưới.' : 'Không có thông báo nào đang hiện.'),
      fresh.length ? button('Đánh dấu đã xem tất cả', () => update((x) => fresh.forEach((n) => x.seen.add(n.id))), 'ghost', { id: 'noticeSeen' }) : null,
      read.length ? h('details.notice-read', { id: 'noticeRead', open: !fresh.length }, h('summary', null, `Đã xem (${read.length})`),
        h('ul.todo', null, read.slice(0, 30).map((n) => row(n, false))),
        button('Ẩn tất cả đã xem', () => update((x) => read.forEach((n) => x.hidden.add(n.id))), 'ghost', { id: 'noticeHideRead' })) : null,
      hiddenCount ? button(`Hiện lại ${hiddenCount} thông báo đã ẩn`, () => update((x) => x.hidden.clear()), 'ghost', { id: 'noticeShowHidden' }) : null)];
  }


  /* Lối tắt và "Việc cần làm hôm nay": mỗi dòng có số lượng và nút đi thẳng tới nơi xử lý. */
  function quickActions(list) {
    return h('div.quick', { id: 'homeQuick' }, list.map(([id, icon, label, go]) => h('button', { type: 'button', 'data-quick': id, onclick: go }, h('i', { 'aria-hidden': 'true' }, icon), h('span', null, label))));
  }
  function todoCard(items) {
    const open = items.filter((x) => x.n > 0);
    return card('Việc cần làm hôm nay', open.length ? `${open.length} việc` : '',
      open.length
        ? h('ul.rows.todo', { id: 'homeTodo' }, open.map((x) => h('li', { 'data-todo': x.id },
            h('div.grow', null, h('strong', null, x.text), x.note ? h('small', null, x.note) : null),
            badge(String(x.n), x.tone || 'warn'), button('Xử lý', x.action, '', { 'data-todo-go': x.id }))))
        : h('p.muted', { id: 'homeTodo' }, 'Không có việc nào đang chờ. Mọi thứ đã ổn.'));
  }

  /* Quản trị, Điều hành, Quản lý. */
  function officeBoard(root, data, today) {
    const edit = App.canEdit();
    const crewById = C.indexBy(data.crew);
    const day = dayStats(data, today, crewById);
    const month = today.slice(0, 7);
    const working = data.crew.filter((p) => C.isWorking(p) && C.isBoatCrew(p));
    const allWorking = data.crew.filter(C.isWorking);
    const onLeave = data.leaves.filter((l) => l.status === 'approved' && C.covers(l, today) && crewById[l.personId]);
    const pending = data.leaves.filter((l) => l.status === 'pending' && crewById[l.personId]);
    const alerted = data.crew.filter((p) => C.isWorking(p)).map((p) => ({ p, list: Views.crew.alerts(p, today) })).filter((x) => x.list.length);
    const expired = alerted.filter((x) => x.list.some((a) => a[1] === 'bad'));
    const noExpiry = working.filter((p) => (p.certificates || []).some((c) => c.number && !C.toISO(c.expiry)));
    const noDoc = working.filter((p) => !p.doc || !p.dob);
    const state = !day ? 'Chưa lập' : day.trip.locked ? 'Đã chốt' : 'Bản nháp';
    const showAlerts = () => { Views.hr.show({ alert: true }); App.go('hr'); };

    const sailing = data.boats.filter((b) => !C.isParked(data, today, b.id));
    const photos = sailing.map((b) => ({ b, r: Roster.find(today, b.id) })).filter((x) => x.r);
    const waiting = (data.rosters || []).filter((r) => r.status === 'pending' && r.date >= C.addDays(today, -7) && !C.isParked(data, r.date, r.boatId)).sort((a, b) => a.date.localeCompare(b.date));

    const yesterday = C.addDays(today, -1);
    const noGuests = edit ? data.trips.filter((t) => t.locked && t.id === yesterday).reduce((n, t) => n + (t.selected || []).filter((bid) => !C.hasNum((t.boats[bid] || {}).guests)).length, 0) : 0;
    const proposalsOpen = (data.proposals || []).filter((x) => x.status === 'pending').length;
    root.append(quickActions(edit ? [
      ['today', '⚓', 'Lập danh bạ hôm nay', openDay(today)],
      ['att', '▦', 'Nhập công', () => App.go('attendance')],
      ['guests', '👥', 'Nhập số khách', () => App.go('guests')],
      ['leave', '📅', 'Báo nghỉ', () => App.go('leave')],
    ] : [
      ['today', '⚓', 'Danh bạ hôm nay', openDay(today)],
      ['att', '▦', 'Bảng công', () => App.go('attendance')],
      ['guests', '👥', 'Số khách', () => App.go('guests')],
      ['leave', '📅', 'Báo nghỉ', () => App.go('leave')],
    ]));
    const todoSlot = h('div', { id: 'homeTodoSlot' });
    root.append(todoSlot);
    root.append(h('h3.section', null, 'Hôm nay'));
    root.append(h('div.tiles', null,
      tile('boats', day ? `${day.running.length}/${data.boats.length}` : '—', 'Tàu chạy', state, !day || !day.trip.locked ? 'warn' : 'ok', openDay(today)),
      tile('guests', day ? fmt(day.guests) : '—', 'Khách đăng ký', '', '', openDay(today)),
      tile('rosters', `${photos.length}/${sailing.length}`, 'Ảnh danh bạ đã gửi', waiting.length ? `${waiting.length} ảnh chờ duyệt` : '', waiting.length ? 'warn' : '', openDay(today, photos[0]?.b.id)),
      tile('crew', day ? day.crew.size : '—', 'Thuyền viên đi tàu', `trên ${working.length} người đang làm việc`, '', openDay(today)),
      tile('leave', onLeave.length, 'Đang nghỉ', 'theo báo nghỉ đã duyệt', '', () => App.go('leave')),
      tile('pending', pending.length, 'Đơn nghỉ chờ duyệt', '', pending.length ? 'warn' : '', () => App.go('leave')),
      tile('alerts', alerted.length, 'Sắp/đã hết hạn', 'bằng cấp, hợp đồng', expired.length ? 'bad' : alerted.length ? 'warn' : '', showAlerts)));

    root.append(...proposalCard(data), ...certNotices(data));

    /* Việc cần làm */
    const todo = [];
    const add = (text, label, action) => todo.push(h('li', null, h('span', null, text), button(label, action)));
    for (const r of waiting) {
      const b = data.boats.find((x) => x.id === r.boatId);
      if (b) add(`Ảnh danh bạ ${b.name} ngày ${dm(r.date)} đang chờ duyệt.`, edit ? 'Đối chiếu' : 'Xem', openDay(r.date, b.id));
    }
    const birthdays = allWorking.map((p) => ({ p, d: C.toISO(p.dob) })).filter((x) => x.d && x.d.slice(5) === today.slice(5) && x.d < today)
      .sort((a, b) => a.p.name.localeCompare(b.p.name, 'vi'));
    if (birthdays.length) {
      add(`Sinh nhật hôm nay (${birthdays.length}): ${birthdays.map((x) => `${x.p.name} (${boatName(data, x.p.boatId) || (C.areaOf(x.p) || {}).name || 'chưa phân tàu'}, ${Number(today.slice(0, 4)) - Number(x.d.slice(0, 4))} tuổi)`).join('; ')}.`, 'Xem hồ sơ', () => App.go('hr'));
      todo[todo.length - 1].dataset.todo = 'birthday';
    }
    const tomorrow = C.addDays(today, 1);
    const next = data.trips.find((t) => t.id === tomorrow);
    if (!day || !day.trip.locked) add(day ? 'Danh sách hôm nay chưa chốt.' : 'Chưa lập danh sách hôm nay.', edit ? 'Mở danh sách' : 'Xem', openDay(today));
    if (!next) add('Chưa lập danh sách ngày mai.', edit ? 'Lập ngày mai' : 'Xem', openDay(tomorrow));
    const drafts = data.trips.filter((t) => t.id.startsWith(month) && t.id < today && !t.locked).map((t) => t.id).sort();
    if (drafts.length) add(`${drafts.length} ngày trong tháng chưa chốt nên chưa được tính công: ${drafts.map(dm).join(', ')}.`, 'Mở ngày đầu', openDay(drafts[0]));
    if (pending.length) add(`${pending.length} đơn xin nghỉ đang chờ duyệt.`, edit ? 'Duyệt' : 'Xem', () => App.go('leave'));
    for (const p of Plan.waiting()) {
      const b = data.boats.find((x) => x.id === p.boatId);
      if (b) add(`Lịch nghỉ dự kiến tháng ${Number(p.month.slice(5))} của ${b.name} đang chờ duyệt.`, edit ? 'Duyệt' : 'Xem', () => Plan.open(b.id, p.month));
    }
    if (noGuests) add(`${noGuests} chuyến hôm qua chưa có số khách (có thể bỏ qua nếu không tìm lại được số liệu).`, 'Nhập số khách', () => App.go('guests'));
    if (proposalsOpen) add(`${proposalsOpen} đề xuất thay đổi thông tin đang chờ xử lý.`, edit ? 'Xử lý' : 'Xem', () => App.go('proposals'));
    if (expired.length) add(`${expired.length} người có bằng hoặc hợp đồng đã hết hạn: ${names(expired.map((x) => x.p))}.`, 'Xem hồ sơ', showAlerts);
    if (noExpiry.length) add(`${noExpiry.length} người có bằng chưa nhập ngày hết hạn.`, 'Xem hồ sơ', () => { Views.hr.show({ sec: 'missing' }); App.go('hr'); });
    if (noDoc.length) add(`${noDoc.length} hồ sơ thiếu CCCD hoặc ngày sinh: ${names(noDoc)}.`, 'Xem hồ sơ', () => { Views.hr.show({ missing: 'doc' }); App.go('hr'); });
    todoSlot.replaceWith(card(edit ? 'Việc cần làm hôm nay' : 'Cần chú ý hôm nay', todo.length ? `${todo.length} việc` : null,
      todo.length ? h('ul.todo', { id: 'homeTodo' }, todo) : h('p.note.ok', { id: 'homeTodo' }, 'Không còn việc tồn đọng.')));

    const cols = h('div.dash-cols');
    root.append(cols);

    /* Tàu hôm nay */
    cols.append(card('Tàu hôm nay', state,
      day
        ? table(['Tàu', 'Trạng thái', 'Khách', 'Thuyền viên'], day.boats.map((x) => [
            x.b.name, x.on ? badge('Chạy', 'ok') : badge('Đỗ', ''), x.on ? fmt(x.guests) : '—', x.on ? x.crew.length : '—']), { id: 'boatsToday' })
        : h('p.muted', null, 'Chưa lập danh sách hôm nay.')));

    /* Báo nghỉ thực tế, 7 ngày tới */
    const until = C.addDays(today, 7);
    const soon = data.leaves.filter((l) => l.status === 'approved' && l.to >= today && l.from <= until && crewById[l.personId]).sort((a, b) => a.from.localeCompare(b.from));
    const real = card('Báo nghỉ 7 ngày tới', `${soon.length} lượt`,
      UI.kindNote('real', 'Tàu báo nghỉ, đã được duyệt. Có tính vào bảng công.'),
      soon.length
        ? table(['Thuyền viên', 'Tàu', 'Loại nghỉ', 'Thời gian'], soon.map((l) => [crewById[l.personId].name, boatName(data, crewById[l.personId].boatId), `${leaveName(l.type)} (${l.type})`, span(l)]))
        : h('p.muted', null, 'Không có ai báo nghỉ.'));
    real.classList.add('card-real');
    real.id = 'homeReal';
    cols.append(real);
    root.append(planCard(data, today, data.boats));

    /* Tháng này: chỉ tính ngày đã chốt */
    const days = C.monthDays(month);
    const locked = data.trips.filter((t) => t.id.startsWith(month) && t.locked && t.id <= today);
    const stats = locked.map((t) => dayStats(data, t.id, crewById));
    const byDay = Object.fromEntries(stats.map((s) => [s.trip.id, s.guests]));
    const perBoat = data.boats.map((b) => {
      const runs = stats.map((s) => s.running.find((x) => x.b.id === b.id)).filter(Boolean);
      return { b, runs: runs.length, guests: runs.reduce((n, x) => n + x.guests, 0), total: runs.reduce((n, x) => n + x.total, 0) };
    });
    const sum = (key) => perBoat.reduce((n, x) => n + x[key], 0);
    const index = C.attendanceIndex(data);
    const limit = data.settings.find((s) => s.id === 'quota:' + month)?.value ?? C.P_LIMIT_DEFAULT;
    const over = data.crew.filter((p) => C.isWorking(p) && days.filter((k) => C.attendanceCode(index, k, p) === 'P').length > limit);

    root.append(h('h3.section', null, `Tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`, h('small', null, 'Tính trên các ngày đã chốt')));
    root.append(h('div.tiles', null,
      tile('monthDays', locked.length, 'Ngày đã chốt', `trên ${Number(today.slice(8))} ngày đã qua`),
      tile('monthRuns', fmt(sum('runs')), 'Lượt tàu chạy', ''),
      tile('monthGuests', fmt(sum('guests')), 'Khách đăng ký', ''),
      tile('overP', over.length, `Vượt ${limit} ngày P`, over.length ? names(over) : '', over.length ? 'warn' : '', () => App.go('attendance'))));
    const cols2 = h('div.dash-cols');
    root.append(cols2);
    cols2.append(card('Khách theo ngày', null, locked.length ? chart(days, byDay) : h('p.muted', null, 'Chưa có ngày nào được chốt trong tháng.')));
    cols2.append(card('Theo tàu trong tháng', null,
      table(['Tàu', 'Ngày chạy', 'Khách'], perBoat.map((x) => [x.b.name, x.runs, fmt(x.guests)]), { id: 'boatsMonth' })));

    /* Nhân sự */
    root.append(h('h3.section', null, 'Nhân sự'));
    const count = (status) => data.crew.filter((p) => (p.employmentStatus || 'working') === status).length;
    root.append(h('div.tiles', null, Object.entries(C.EMPLOYMENT).map(([key, label]) => tile(key, count(key), label, '', '', () => { Views.hr.show({ status: key }); App.go('hr'); }))));
    const cols3 = h('div.dash-cols');
    root.append(cols3);
    const roles = [...new Set([...C.REPORT_ROLES, ...working.map((p) => C.primaryRole(p) || 'Chưa rõ')])];
    cols3.append(card('Theo chức danh', 'người đang làm việc',
      table(['Chức danh', 'Số người'], roles.map((r) => [r, working.filter((p) => (C.primaryRole(p) || 'Chưa rõ') === r).length]))));
    if (C.AREAS.length > 1) cols3.append(card('Theo khu vực', 'toàn công ty, đang làm việc',
      table(['Khu vực', 'Số người'], [...C.AREAS.map((a) => [a.name, allWorking.filter((p) => (C.areaOf(p) || {}).id === a.id).length]), ...(allWorking.some((p) => !C.areaOf(p)) ? [['Chưa chọn khu vực', allWorking.filter((p) => !C.areaOf(p)).length]] : [])])));
    const boats = [...data.boats.map((b) => [b.id, b.name]), ['', 'Chưa phân tàu']];
    cols3.append(card('Theo tàu mặc định', 'người đang làm việc',
      table(['Tàu', 'Số người'], boats.map(([id, name]) => [name, working.filter((p) => (data.boats.some((b) => b.id === p.boatId) ? p.boatId : '') === id).length]))));

    if (S.user.role === 'admin') root.append(accounts());
  }

  /* [1,2,3,7] -> [[1,3],[7,7]] */
  const ranges = (list) => list.reduce((out, d) => {
    const last = out[out.length - 1];
    if (last && d === last[1] + 1) last[1] = d;
    else out.push([d, d]);
    return out;
  }, []);

  /* Lịch nghỉ dự kiến tháng này của các tàu: chỉ là kế hoạch, tách khỏi báo nghỉ. */
  function planCard(data, today, boats) {
    const month = today.slice(0, 7);
    const now = Number(today.slice(8));
    const blocks = boats.map((b) => {
      const plan = (data.plans || []).find((x) => x.id === b.id + '_' + month);
      const days = plan?.days || {};
      const people = C.planPeople(data, b.id, plan).filter((p) => (days[p.id] || []).length);
      const status = plan?.status || 'draft';
      const none = !plan || (status === 'draft' && !people.length);
      return h('div.plan-sum', { 'data-boat': b.id },
        h('div.plan-sum-head', null,
          h('strong', null, b.name),
          badge(none ? 'Chưa đăng ký' : C.PLAN_STATUS[status], none ? '' : { submitted: 'warn', approved: 'ok', returned: 'bad' }[status] || ''),
          button('Mở', () => Plan.open(b.id, month), 'ghost', { 'aria-label': 'Mở lịch dự kiến ' + b.name })),
        people.length
          ? h('ul', null, people.map((p) => h('li', null,
              h('span.who', null, p.name, h('small', null, C.primaryRole(p))),
              h('span.days', null, ranges(days[p.id]).map(([a, z]) => h('span.pday', { class: z < now ? 'past' : a <= now + 7 ? 'soon' : '' }, a === z ? String(a) : `${a}–${z}`))))))
          : h('p.muted', null, none ? 'Tàu chưa gửi lịch.' : 'Không ai đăng ký nghỉ.'));
    });
    return h('section.card.card-plan', { id: 'homePlanTable' },
      h('div.card-head', null, h('h2', null, `Lịch nghỉ dự kiến tháng ${Number(month.slice(5))}`), ),
      UI.kindNote('plan', 'Tàu đăng ký đầu tháng để sắp xếp người. Không tính công, không thay cho báo nghỉ.'),
      h('div.plan-sum-grid', null, blocks),
      h('p.muted.plan-key', null, h('span.pday.soon', null, '5'), ' trong 7 ngày tới ', h('span.pday', null, '20'), ' sau đó ', h('span.pday.past', null, '1'), ' đã qua'));
  }

  const boatName = (data, id) => data.boats.find((b) => b.id === id)?.name || 'Chưa phân tàu';
  const names = (people) => {
    const list = people.map((p) => p.name);
    return list.slice(0, 4).join(', ') + (list.length > 4 ? ` và ${list.length - 4} người nữa` : '');
  };

  /* Biểu đồ cột bằng SVG (không cần thư viện). */
  function chart(days, byDay) {
    const NS = 'http://www.w3.org/2000/svg';
    const el = (name, attrs, text) => {
      const node = document.createElementNS(NS, name);
      for (const k in attrs) node.setAttribute(k, attrs[k]);
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const max = Math.max(1, ...Object.values(byDay));
    const svg = el('svg', { viewBox: `0 0 ${days.length * 20} 150`, class: 'chart', role: 'img', 'aria-label': 'Số khách đăng ký theo ngày' });
    days.forEach((k, i) => {
      const value = byDay[k];
      const height = value ? Math.max(2, (value / max) * 110) : 0;
      const g = el('g', {});
      g.append(el('title', {}, `${C.viDate(k)}: ${value === undefined ? 'chưa chốt' : value + ' khách'}`));
      g.append(el('rect', { x: i * 20 + 3, y: 130 - height, width: 14, height, rx: 2, class: 'bar' }));
      if (value !== undefined) g.append(el('text', { x: i * 20 + 10, y: 126 - height, class: 'value' }, value));
      g.append(el('text', { x: i * 20 + 10, y: 144, class: 'day' }, i + 1));
      svg.append(g);
    });
    return h('div.chart-wrap', null, svg);
  }

  /* Số tài khoản theo từng loại (chỉ Quản trị, cần mạng). */
  function accounts() {
    if (usersFor !== S.user.username + S.token) {
      users = null;
      usersFor = S.user.username + S.token;
    }
    if (!users && !loading && S.online && S.token) {
      loading = true;
      Store.call('users.list').then((r) => { users = r.users; }, () => { users = false; }).then(() => {
        loading = false;
        App.render();
      });
    }
    const body = users
      ? table(['Loại tài khoản', 'Tổng', 'Đang dùng', 'Đã khoá', 'Chưa đổi mật khẩu'], Object.entries(C.ROLE_NAMES).map(([role, label]) => {
          const list = users.filter((u) => u.role === role);
          return [label, list.length, list.filter((u) => u.active && !u.locked).length, list.filter((u) => !u.active || u.locked).length, list.filter((u) => u.active && u.mustChange).length];
        }), { id: 'accounts' })
      : h('p.muted', null, loading ? 'Đang tải…' : 'Cần có mạng để xem số liệu tài khoản.');
    return card('Tài khoản', null, body, button('Quản lý tài khoản →', () => App.go('admin')));
  }

  /* Nhân viên tàu: chỉ số của tàu được chỉ định. */
  let reportMonth = '';
  const shiftMonth = (m, n) => { const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  /* Báo cáo số liệu theo tháng của tàu: số chuyến và số khách (từ các danh sách ngày đã chốt). */
  function monthReport(data, boat) {
    if (!reportMonth) reportMonth = C.todayISO().slice(0, 7);
    const m = reportMonth;
    const go = (x) => {
      if (!/^\d{4}-\d{2}$/.test(x)) return;
      reportMonth = x;
      if (S.from && x + '-01' < S.from && S.online) Store.sync(x + '-01');
      App.render();
    };
    const st = C.boatMonthStats(data, boat.id, m);
    const old = S.from && m + '-01' < S.from;
    const rep = card('Báo cáo tháng', boat.name,
      h('div.plan-nav', null,
        button('‹', () => go(shiftMonth(m, -1)), '', { 'aria-label': 'Tháng trước', id: 'repPrev' }),
        h('input', { type: 'month', value: m, id: 'repMonth', 'aria-label': 'Tháng báo cáo', onchange: (e) => go(e.target.value) }),
        button('›', () => go(shiftMonth(m, 1)), '', { 'aria-label': 'Tháng sau', id: 'repNext' })),
      h('div.tiles', { id: 'monthReport' },
        h('div.tile', null, h('b', { id: 'repTrips' }, String(st.trips)), h('span', null, 'Số chuyến chạy')),
        h('div.tile', null, h('b', { id: 'repGuests' }, String(st.guests)), h('span', null, 'Số khách', st.children ? h('small', null, ` (trong đó ${st.children} trẻ em)`) : null))),
      h('p.muted', null, `Số chuyến tính theo các ngày đã chốt danh sách mà tàu chạy. Số khách là số khách đăng ký, cộng các ngày đã có số liệu${st.missing ? ` (${st.missing} chuyến chưa có số khách, bỏ qua)` : ''}.`),
      old ? h('p.note.warn', null, 'Tháng này chưa được tải. Kết nối mạng rồi chọn lại.') : null);
    rep.classList.add('month-report');
    return rep;
  }
  function staffBoard(root, data, today) {
    const boat = data.boats.find((b) => b.id === S.user.boatId);
    const crew = C.sortPeople(data.crew.filter((p) => p.boatId === S.user.boatId && C.isWorking(p)), data.boats);
    const crewById = C.indexBy(crew);
    const leaves = data.leaves.filter((l) => crewById[l.personId]);
    const pending = leaves.filter((l) => l.status === 'pending');
    const onLeave = leaves.filter((l) => l.status === 'approved' && C.covers(l, today));
    const until = C.addDays(today, 7);
    const soon = leaves.filter((l) => l.status === 'approved' && l.from > today && l.from <= until);
    const trip = data.trips.find((t) => t.id === today && t.locked);
    const month = today.slice(0, 7);
    const days = C.monthDays(month);
    const index = C.attendanceIndex(data);

    root.append(quickActions([
      ['roster', '⚓', 'Danh bạ hôm nay', () => App.go('roster')],
      ['leave', '📅', 'Đăng ký nghỉ', () => App.go('leave')],
      ['att', '▦', 'Bảng công', () => App.go('attendance')],
      ['certs', '🎓', 'Cập nhật bằng cấp', () => App.go('certs')],
    ]));
    const sailingToday = boat && trip && trip.selected.includes(boat.id);
    const certAlerts = crew.filter((p) => Views.crew.alerts(p, today).length).length;
    root.append(todoCard([
      { id: 'photo', n: sailingToday && !Roster.find(today, boat.id) ? 1 : 0, text: 'Hôm nay chưa gửi ảnh danh bạ của tàu', action: () => App.go('roster') },
      { id: 'certs', n: certAlerts, text: 'Người trên tàu có giấy tờ hoặc bằng sắp hết hạn', action: () => App.go('certs') },
      { id: 'leave', n: pending.length, text: 'Đơn nghỉ của tàu đang chờ duyệt', tone: 'warn', action: () => App.go('leave') },
    ]));
    root.append(h('h3.section', null, boat ? boat.name : 'Tàu chưa được chỉ định'));
    if (boat) root.append(monthReport(data, boat));
    root.append(h('div.tiles.staff-tiles', null,
      tile('today', !trip ? '—' : trip.selected.includes(S.user.boatId) ? 'Chạy' : 'Đỗ', 'Tàu hôm nay', trip ? '' : 'Chưa chốt danh sách', '', () => App.go('attendance')),
      tile('crew', crew.length, 'Thuyền viên', '', '', () => App.go('attendance')),
      tile('leave', onLeave.length, 'Đang nghỉ', onLeave.map((l) => crewById[l.personId].name).join(', '), '', () => App.go('leave')),
      tile('soon', soon.length, 'Báo nghỉ 7 ngày tới', '', '', () => App.go('leave')),
      tile('pending', pending.length, 'Đơn chờ duyệt', '', pending.length ? 'warn' : '', () => App.go('leave'))));
    const planned = (data.plans || []).find((x) => x.id === S.user.boatId + '_' + month);
    if (boat && (!planned || planned.status === 'draft' || planned.status === 'returned')) {
      root.append(h('p.note.warn', { id: 'homePlan' },
        planned?.status === 'returned' ? `Điều hành đã trả lại lịch nghỉ dự kiến tháng ${Number(month.slice(5))}. ` : `Chưa gửi lịch nghỉ dự kiến tháng ${Number(month.slice(5))}. `,
        button(planned?.status === 'returned' ? 'Xem và sửa' : 'Đăng ký', () => Plan.open(S.user.boatId, month))));
    }
    root.append(button('+ Đăng ký nghỉ', () => App.go('leave'), 'primary big', { id: 'homeLeave' }));

    const recent = leaves.filter((l) => l.status === 'pending' || l.to >= C.addDays(today, -14)).sort((a, b) => b.from.localeCompare(a.from));
    const mine = card('Báo nghỉ của tàu', 'gần đây và sắp tới',
      UI.kindNote('real', 'Ngày nghỉ thật. Được duyệt thì tính vào bảng công.'),
      recent.length
        ? h('ul.rows', null, recent.map((l) => h('li', null,
            h('div.grow', null, h('strong', null, crewById[l.personId].name), h('small', null, `${leaveName(l.type)} (${l.type}) · ${span(l)}`), l.status === 'rejected' && l.reason ? h('small', null, 'Lý do: ' + l.reason) : null),
            badge(C.STATUS[l.status], l.status === 'approved' ? 'ok' : l.status === 'rejected' ? 'bad' : 'warn'))))
        : h('p.muted', null, 'Chưa có đơn nghỉ.'));
    mine.classList.add('card-real');
    root.append(mine);
    if (boat) root.append(planCard(data, today, [boat]));

    root.append(card(`Công tháng ${Number(month.slice(5))}`, 'gồm cả nghỉ đã duyệt',
      UI.kindNote('real', 'Bảng công theo thực tế.'),
      table(['Thuyền viên', 'NĐ', 'X', 'P', 'Khác'], crew.map((p) => {
        const codes = days.map((k) => C.attendanceCode(index, k, p)).filter(Boolean);
        const n = (c) => codes.filter((x) => x === c).length;
        return [p.name, n('NĐ'), n('X'), n('P'), codes.length - n('NĐ') - n('X') - n('P')];
      }), { id: 'crewMonth' })));
  }
})();
