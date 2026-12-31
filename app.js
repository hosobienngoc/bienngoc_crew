/* Khung ứng dụng: đăng nhập, menu, trạng thái đồng bộ, xử lý xung đột. */
(function () {
  'use strict';
  const { h, button, field, toast, modal, confirmBox } = UI;
  const C = Core;
  const APP_BUILD = '1.46.1';

  /* Các tệp của ứng dụng phải cùng một phiên bản. Nếu trình duyệt còn giữ tệp cũ (hoặc tải lên GitHub thiếu tệp),
     báo rõ và cho tải lại bản mới thay vì để trang lỗi khó hiểu. */
  async function hardReload() {
    try {
      const regs = (navigator.serviceWorker && (await navigator.serviceWorker.getRegistrations())) || [];
      await Promise.all(regs.map((r) => r.unregister()));
      if (window.caches) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
    } catch (e) { /* vẫn tải lại */ }
    location.reload();
  }
  function staleNotice(root) {
    let tried = false;
    try { tried = sessionStorage.getItem('bn.stale') === '1'; sessionStorage.setItem('bn.stale', '1'); } catch (e) { /* bỏ qua */ }
    if (!tried) { hardReload(); return; }
    root.replaceChildren(h('main', null,
      h('p.note.bad', { id: 'staleNotice' }, `Ứng dụng đang có tệp lẫn giữa hai phiên bản (trang ${APP_BUILD}, nhưng tệp core.js là ${C.BUILD || 'cũ'}). Bấm "Tải lại bản mới". Nếu vẫn báo, hãy kiểm tra lại các tệp đã tải lên GitHub (thiếu hoặc chưa ghi đè core.js).`),
      h('button', { type: 'button', class: 'primary', onclick: hardReload }, 'Tải lại bản mới')));
  }
  const S = Store.state;

  /* Chức năng xếp theo nhóm. "prim": nút nằm ngay trên thanh đáy điện thoại, các nút khác nằm trong nút "Thêm". */
  const GROUPS = {
    ops: 'Vận hành tàu',
    time: 'Chấm công và nghỉ',
    hr: 'Nhân sự',
    sys: 'Hệ thống',
  };
  const MENU = [
    { id: 'home', label: 'Tổng quan', icon: '📊', roles: ['admin', 'coord', 'staff', 'manager'], prim: ['admin', 'coord', 'staff', 'manager'] },
    { id: 'today', label: 'Danh bạ thuyền viên', short: 'Danh bạ', icon: '⚓', group: 'ops', roles: ['admin', 'coord', 'manager'], prim: ['admin', 'coord', 'manager'] },
    { id: 'roster', label: 'Danh bạ thuyền viên', short: 'Danh bạ', icon: '⚓', group: 'ops', roles: ['staff'], prim: ['staff'] },
    { id: 'guests', label: 'Số khách', icon: '👥', group: 'ops', roles: ['admin', 'coord', 'manager'] },
    { id: 'plan', label: 'Lịch nghỉ dự kiến', short: 'Dự kiến', icon: '🗓', group: 'ops', roles: ['admin', 'coord', 'staff', 'manager'] },
    { id: 'attendance', label: 'Bảng công', icon: '▦', group: 'time', roles: ['admin', 'coord', 'staff', 'manager'], prim: ['admin', 'coord', 'staff', 'manager'] },
    { id: 'leave', label: 'Báo nghỉ', icon: '📅', group: 'time', roles: ['admin', 'coord', 'staff', 'manager'], prim: ['admin', 'coord', 'staff'] },
    { id: 'crew', label: 'Hồ sơ thuyền viên', short: 'Hồ sơ', icon: '👤', group: 'hr', roles: ['admin', 'coord', 'manager'], prim: ['manager'] },
    { id: 'hr', label: 'Nhân sự', icon: '🧾', group: 'hr', roles: ['admin', 'coord', 'manager'] },
    { id: 'proposals', label: 'Đề xuất', icon: '✉', group: 'hr', roles: ['admin', 'coord', 'manager'] },
    { id: 'certs', label: 'Thuyền viên', icon: '🎓', group: 'hr', roles: ['staff'] },
    { id: 'admin', label: 'Quản trị', icon: '⚙', group: 'sys', roles: ['admin'] },
  ];

  const app = {
    page: '',
    moreOpen: false,
    canEdit: () => S.user && (S.user.role === 'admin' || S.user.role === 'coord'),
    render: scheduleRender,
    go(page) {
      app.page = page;
      history.replaceState(null, '', '#' + page);
      renderNow();
      window.scrollTo(0, 0);
    },
  };
  self.App = app;

  let pending = false;
  function scheduleRender() {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      renderNow();
    }, 0);
  }

  /* Vẽ lại nhưng giữ ô đang nhập và vị trí cuộn. */
  function renderNow() {
    const root = document.getElementById('app');
    root.classList.remove('shell', 'side-min', 'side-off');
    if (!S.user) return renderLogin(root);
    if (S.user.mustChange) return renderForcedChange(root);
    Core.applyRoles(S.view && S.view.settings);
    Core.applyAreas(S.view && S.view.settings);
    Core.applyAttCodes(S.view && S.view.settings);
    const items = MENU.filter((m) => m.roles.includes(S.user.role));
    if (!items.some((m) => m.id === app.page)) app.page = items[0].id;

    const active = document.activeElement;
    const key = active && active.getAttribute && active.getAttribute('data-k');
    let sel = null;
    let typed = null;
    if (key && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      typed = active.value;
      try {
        sel = [active.selectionStart, active.selectionEnd];
      } catch (e) { /* loại ô không hỗ trợ chọn chữ */ }
    }
    const y = window.scrollY;
    const wrap = root.querySelector('.scroll-x');
    const x = wrap ? [wrap.scrollLeft, wrap.scrollTop] : null;

    // Giữ vị trí đang xem trong khung ảnh danh bạ.
    const panes = [...root.querySelectorAll('[data-scroll]')].map((el) => [el.dataset.scroll, el.scrollLeft, el.scrollTop]);
    const main = h('main', { id: 'main' });
    const badgeOf = (m) => (m.id === 'leave' && pendingCount() && app.canEdit() ? pendingCount() : m.id === 'plan' && app.canEdit() && Plan.waiting().length ? Plan.waiting().length : 0);
    const isPrim = (m) => (m.prim || []).includes(S.user.role);
    const navBtn = (m) => h('button', { type: 'button', class: (m.id === app.page ? 'active ' : '') + (isPrim(m) ? 'prim' : ''), onclick: () => { app.moreOpen = false; app.go(m.id); }, 'data-page': m.id, title: m.label },
      h('i', { 'aria-hidden': 'true' }, m.icon), h('span.full', null, m.label), h('span.short', null, m.short || m.label), badgeOf(m) ? h('b.count', null, badgeOf(m)) : null);
    const navKids = [];
    let lastGroup = '';
    items.forEach((m) => {
      if (m.group && m.group !== lastGroup) navKids.push(h('div.grp', null, h('span', null, GROUPS[m.group])));
      lastGroup = m.group || '';
      navKids.push(navBtn(m));
    });
    const extra = items.filter((m) => !isPrim(m));
    const moreCount = extra.reduce((n, m) => n + badgeOf(m), 0);
    navKids.push(h('button', { type: 'button', id: 'navMore', class: 'more' + (extra.some((m) => m.id === app.page) || app.moreOpen ? ' active' : ''), 'aria-expanded': String(!!app.moreOpen), onclick: () => { app.moreOpen = !app.moreOpen; scheduleRender(); } },
      h('i', { 'aria-hidden': 'true' }, '☰'), h('span.short', null, 'Thêm'), moreCount ? h('b.count', null, moreCount) : null));
    navKids.push(h('button', { type: 'button', id: 'navCollapse', class: 'collapse', title: 'Thu gọn hoặc mở rộng thanh chức năng', 'aria-label': 'Thu gọn hoặc mở rộng thanh chức năng', onclick: toggleSide },
      h('i', { 'aria-hidden': 'true' }, sideMin() ? '»' : '«'), h('span.full', null, 'Thu gọn')));
    const nav = h('nav.tabs', null, navKids);
    let sheet = null;
    if (app.moreOpen && extra.length) {
      const kids = [];
      let g = '';
      extra.forEach((m) => {
        if (m.group && m.group !== g) kids.push(h('div.grp', null, GROUPS[m.group]));
        g = m.group || '';
        kids.push(h('button', { type: 'button', class: m.id === app.page ? 'active' : '', 'data-more-page': m.id, onclick: () => { app.moreOpen = false; app.go(m.id); } },
          h('i', { 'aria-hidden': 'true' }, m.icon), h('span', null, m.label), badgeOf(m) ? h('b.count', null, badgeOf(m)) : null));
      });
      sheet = h('div.more-wrap', null, h('div.more-shade', { onclick: () => { app.moreOpen = false; scheduleRender(); } }), h('div.more-sheet', { id: 'moreSheet', role: 'menu' }, kids));
    }
    if (C.BUILD !== APP_BUILD) return staleNotice(root);
    try { sessionStorage.removeItem('bn.stale'); } catch (e) { /* bỏ qua */ }
    root.replaceChildren(...[header(), nav, problems(), main, sheet].filter(Boolean));
    root.classList.add('shell');
    root.classList.toggle('side-min', sideMin());
    root.classList.toggle('side-off', sideMode() === 'off');
    try {
      applyPrefs(app.page);
      Views[app.page](main);
      savePrefs(app.page);
    } catch (e) {
      // Không để trắng trang: báo lỗi để người dùng chụp gửi lại.
      console.error(e);
      main.append(h('p.note.bad', { id: 'viewError' }, `Trang này bị lỗi hiển thị, hãy chụp màn hình gửi quản trị: ${e.message}`));
    }
    for (const [id, left, top] of panes) {
      const el = root.querySelector(`[data-scroll="${CSS.escape(id)}"]`);
      if (el) [el.scrollLeft, el.scrollTop] = [left, top];
    }

    if (key) {
      const el = root.querySelector(`[data-k="${CSS.escape(key)}"]`);
      if (el) {
        if (typed !== null && el.value !== typed && el.type !== 'date') el.value = typed;
        el.focus({ preventScroll: true });
        if (sel && sel[0] !== null) {
          try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* bỏ qua */ }
        }
      }
    }
    const wrap2 = root.querySelector('.scroll-x');
    if (wrap2 && x) [wrap2.scrollLeft, wrap2.scrollTop] = x;
    window.scrollTo(0, y);
  }

  /* Thanh chức năng bên trái có 3 trạng thái: đầy đủ (max), chỉ biểu tượng (min), ẩn hẳn (off). */
  const sideMode = () => { try { return localStorage.getItem('bn.side') || 'max'; } catch (e) { return 'max'; } };
  const sideMin = () => sideMode() === 'min';
  const setSide = (v) => {
    try { localStorage.setItem('bn.side', v); } catch (e) { /* bỏ qua */ }
    scheduleRender();
  };
  function toggleSide() { setSide(sideMin() ? 'max' : 'min'); }
  function toggleSideOff() {
    if (sideMode() === 'off') setSide((() => { try { return localStorage.getItem('bn.side.prev') || 'max'; } catch (e) { return 'max'; } })());
    else {
      try { localStorage.setItem('bn.side.prev', sideMode()); } catch (e) { /* bỏ qua */ }
      setSide('off');
    }
  }
  const pendingCount = () => S.view.leaves.filter((l) => l.status === 'pending').length;

  function statusText() {
    const waiting = S.outbox.filter((o) => o.status === 'queued' || o.status === 'sending').length;
    if (S.syncing) return ['Đang đồng bộ…', 'busy'];
    if (!S.token) return ['Cần đăng nhập lại để đồng bộ' + (waiting ? ` (còn ${waiting})` : ''), 'warn'];
    if (!S.online) return ['Đang offline' + (waiting ? ` · còn ${waiting} thay đổi chờ gửi` : ''), 'warn'];
    if (S.error) return [S.error, 'bad'];
    if (waiting) return [`Còn ${waiting} thay đổi chờ gửi`, 'warn'];
    return ['Đã đồng bộ' + (S.lastSync ? ' ' + new Date(S.lastSync).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : ''), 'ok'];
  }

  function toggleBigText() {
    const on = !document.body.classList.contains('big-text');
    document.body.classList.toggle('big-text', on);
    try { localStorage.setItem('bn_bigtext', on ? '1' : '0'); } catch (e) { /* bỏ qua */ }
  }
  try { if (localStorage.getItem('bn_bigtext') === '1') document.body.classList.add('big-text'); } catch (e) { /* bỏ qua */ }

  function header() {
    const [text, tone] = statusText();
    return h('header.top', null,
      h('button.side-toggle', { type: 'button', id: 'sideToggle', title: 'Ẩn hoặc hiện thanh chức năng', 'aria-label': 'Ẩn hoặc hiện thanh chức năng', 'aria-expanded': String(sideMode() !== 'off'), onclick: toggleSideOff }, '☰'),
      h('div.brand', null, h('img', { src: 'mark.png', alt: '', width: '34', height: '30' }), h('span', null, h('strong', null, 'BIEN NGOC'), h('small', null, 'CRUISES · HALONG BAY'))),
      h('button.sync', { type: 'button', id: 'syncStatus', class: tone, onclick: () => (S.token ? Store.sync() : relogin()), title: 'Bấm để đồng bộ ngay' }, text),
      h('button.textsize', { type: 'button', id: 'bigText', 'aria-label': 'Chữ to', title: 'Chữ to / chữ thường', onclick: toggleBigText }, 'Aa'),
      h('button.who', { type: 'button', id: 'account', onclick: accountMenu }, S.user.name || S.user.username, h('small', null, C.ROLE_NAMES[S.user.role])));
  }

  async function relogin() {
    if (!navigator.onLine) return toast('Chưa có mạng.', 'bad');
    const pass = h('input', { type: 'password', autocomplete: 'current-password' });
    modal('Đăng nhập lại để đồng bộ', field('Mật khẩu của ' + S.user.username, pass), (close) => [
      button('Để sau', close),
      button('Đăng nhập', async () => {
        try {
          await Store.login(S.user.username, pass.value);
          close();
          Store.sync();
          renderNow();
        } catch (e) {
          toast(e.message, 'bad');
        }
      }, 'primary'),
    ]);
  }

  /* Tên dễ hiểu của một thay đổi đang chờ. */
  function describe(op) {
    const person = (id) => S.view.crew.find((p) => p.id === id)?.name || S.base.crew.find((p) => p.id === id)?.name || id;
    const leave = (id) => S.base.leaves.find((l) => l.id === id);
    switch (op.type) {
      case 'trip.save': return 'Danh sách tàu chạy ngày ' + C.viDate(op.record.id);
      case 'crew.save': return 'Hồ sơ ' + op.record.name;
      case 'boat.save': return 'Thông tin tàu ' + op.record.name;
      case 'leave.save': return `Lịch nghỉ ${person(op.record.personId)} ${C.viDate(op.record.from)} – ${C.viDate(op.record.to)}`;
      case 'leave.delete': return 'Xoá lịch nghỉ ' + (leave(op.id) ? person(leave(op.id).personId) : '');
      case 'leave.decide': return (op.decision === 'approved' ? 'Duyệt' : 'Từ chối') + ' lịch nghỉ ' + (leave(op.id) ? person(leave(op.id).personId) : '');
      case 'sheet.set': return `Nhân sự bảng công ${op.month}`;
      case 'adjust.set': return `Công ${person(op.personId)} ngày ${C.viDate(op.date)}`;
      case 'quota.set': return 'Hạn mức ngày nghỉ tháng ' + op.month;
      case 'plan.save':
      case 'plan.decide': {
        const [b, m] = (op.record ? op.record.id : op.id).split('_');
        return `Lịch nghỉ dự kiến ${S.view.boats.find((x) => x.id === b)?.name || b} tháng ${Number(m.slice(5))}`;
      }
      case 'plan.max': return 'Số ngày nghỉ tối đa tháng ' + op.month;
      case 'roster.upload': return 'Ảnh danh bạ ngày ' + C.viDate(op.date);
      case 'roster.decide': return 'Duyệt ảnh danh bạ';
      case 'proposal.save': return 'Đề xuất thay đổi thông tin ' + person(op.personId);
      case 'proposal.decide': return (op.decision === 'apply' ? 'Áp dụng' : 'Từ chối') + ' đề xuất';
      case 'cert.save': return 'Bằng cấp của ' + person(op.personId);
      case 'image.upload': return 'Ảnh bằng cấp của ' + person(op.personId);
      default: return op.type;
    }
  }

  function problems() {
    const bad = S.outbox.filter((o) => o.status === 'conflict' || o.status === 'rejected');
    if (!bad.length) return null;
    return h('section.problems', null,
      h('strong', null, `${bad.length} thay đổi chưa được lưu lên máy chủ`),
      bad.map((op) => h('div.problem', null,
        h('span', null, describe(op), ': ', op.status === 'conflict'
          ? 'dữ liệu trên máy chủ đã được sửa ở nơi khác. Màn hình đang hiện bản của máy này (chưa lưu). Chọn bản muốn giữ.'
          : op.message),
        op.status === 'conflict' ? button('Giữ bản của tôi', () => Store.keepMine(op.opId), 'primary') : null,
        button(op.status === 'conflict' ? 'Giữ bản trên máy chủ' : 'Bỏ thay đổi này', () => Store.discard(op.opId)))));
  }

  function accountMenu() {
    modal(S.user.name || S.user.username, h('div.stack', null,
      h('p.muted', null, `Tài khoản ${S.user.username} · ${C.ROLE_NAMES[S.user.role]} · phiên bản ${APP_BUILD}`)),
    (close) => [
      button('Đổi mật khẩu', () => { close(); changeDialog(); }),
      button('Đăng xuất', async () => {
        const waiting = S.outbox.length;
        if (waiting && !(await confirmBox('Đăng xuất', `Còn ${waiting} thay đổi chưa gửi. Chúng được giữ trên máy và gửi khi bạn đăng nhập lại.`, 'Đăng xuất'))) return;
        close();
        await Store.logout();
      }),
      button('Xoá dữ liệu trên máy này', async () => {
        if (await confirmBox('Xoá dữ liệu trên máy', 'Dùng khi giao máy cho người khác. Mọi thay đổi chưa gửi sẽ mất.', 'Xoá')) await Store.wipeDevice();
      }, 'danger'),
    ]);
  }

  function passwordForm() {
    const old = h('input', { type: 'password', autocomplete: 'current-password', id: 'oldPw' });
    const pw = h('input', { type: 'password', autocomplete: 'new-password', id: 'newPw' });
    const again = h('input', { type: 'password', autocomplete: 'new-password', id: 'newPw2' });
    const body = h('div.stack', null,
      field('Mật khẩu hiện tại', old),
      field('Mật khẩu mới', pw, 'Tối thiểu 4 ký tự. Quản trị và Điều hành nên dùng từ 6 ký tự.'),
      field('Nhập lại mật khẩu mới', again));
    const submit = async () => {
      if (pw.value.length < 4) return toast('Mật khẩu mới tối thiểu 4 ký tự.', 'bad');
      if (pw.value !== again.value) return toast('Hai lần nhập không giống nhau.', 'bad');
      try {
        await Store.changePassword(old.value, pw.value);
        toast('Đã đổi mật khẩu.', 'ok');
        return true;
      } catch (e) {
        toast(e.message, 'bad');
      }
    };
    return { body, submit };
  }

  function changeDialog() {
    const form = passwordForm();
    modal('Đổi mật khẩu', form.body, (close) => [button('Huỷ', close), button('Lưu', async () => (await form.submit()) && close(), 'primary')]);
  }

  function renderForcedChange(root) {
    if (root.querySelector('#forced')) return;
    const form = passwordForm();
    root.replaceChildren(h('form.login', {
      id: 'forced',
      onsubmit: async (e) => {
        e.preventDefault();
        if (await form.submit()) renderNow();
      },
    }, h('h1', null, 'Đổi mật khẩu lần đầu'), h('p', null, 'Bạn đang dùng mật khẩu tạm. Hãy đặt mật khẩu của riêng bạn.'), form.body,
    h('button.primary.big', { type: 'submit' }, 'Lưu và vào ứng dụng'), button('Đăng xuất', () => Store.logout(), 'ghost')));
  }

  function renderLogin(root) {
    if (root.querySelector('#loginForm')) return;
    const needUrl = !(self.BN_CONFIG && self.BN_CONFIG.API_URL);
    const url = h('input', { type: 'url', id: 'apiUrl', placeholder: 'https://script.google.com/macros/s/…/exec', value: localStorage.getItem('bn_api') || '' });
    const user = h('input', { id: 'username', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
    const pass = h('input', { id: 'password', type: 'password', autocomplete: 'current-password', required: true });
    const submit = h('button.primary.big', { type: 'submit' }, 'Đăng nhập');
    root.replaceChildren(h('form.login', {
      id: 'loginForm',
      onsubmit: async (e) => {
        e.preventDefault();
        if (needUrl) {
          const v = url.value.trim();
          if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(v) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(v)) return toast('Địa chỉ máy chủ chưa đúng.', 'bad');
          localStorage.setItem('bn_api', v);
        }
        submit.disabled = true;
        try {
          const r = await Store.login(user.value, pass.value);
          if (r.offline) toast('Đang mở dữ liệu trên máy (không có mạng).', 'warn');
          app.page = 'home';
          root.replaceChildren();
          renderNow();
          Store.sync().then(Store.preloadTemplates);
        } catch (err) {
          toast(err.message, 'bad');
        } finally {
          submit.disabled = false;
        }
      },
    }, h('img.logo', { src: 'logo.png', alt: 'Bien Ngoc Cruises', width: '220', height: '156' }), h('p.muted.center', null, 'Quản lý thuyền viên'),
    S.error ? h('p.note.warn', null, S.error) : null,
    needUrl ? field('Địa chỉ máy chủ', url, 'Quản trị viên cung cấp. Chỉ cần nhập một lần.') : null,
    field('Tên đăng nhập', user), field('Mật khẩu', pass), submit));
  }

  Store.on((reason) => {
    const root = document.getElementById('app');
    if (reason === 'logout') {
      document.getElementById('modals').replaceChildren();
      root.replaceChildren();
      return renderNow();
    }
    if (!S.user || S.user.mustChange) return scheduleRender();
    if (reason === 'status') {
      // Chỉ cập nhật dòng trạng thái, không làm gián đoạn việc đang nhập.
      const el = document.getElementById('syncStatus');
      if (el) {
        const [text, tone] = statusText();
        el.textContent = text;
        el.className = 'sync ' + tone;
      }
      return;
    }
    scheduleRender();
  });
  Store.onNote = (note, tone) => toast(note, tone || 'warn');
  Store.onImage = (op, res) => {
    if (res.reading) toast('Đã tải ảnh lên. Đang đọc chữ…', 'ok');
    else if (op.readOCR && res.ocr) toast('Đã tải ảnh và đọc được thông tin. Mở hồ sơ để đối chiếu.', 'ok');
    else toast(res.warnings[0] || 'Đã tải ảnh lên.', res.warnings[0] ? 'warn' : 'ok');
    if (self.Views.onImage) self.Views.onImage(op, res);
  };

  async function start() {
    if ('serviceWorker' in navigator && !self.BN_NO_SW) navigator.serviceWorker.register('sw.js').catch(() => {});
    app.page = 'home';
    const resumed = await Store.resume().catch(() => false);
    renderNow();
    if (resumed) Store.sync().then(Store.preloadTemplates);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  /*
   * iPhone: sau khi đóng bộ chọn ngày hoặc bàn phím, Safari đôi khi giữ khung nhìn cũ,
   * làm thanh menu dưới đáy nằm lơ lửng giữa màn hình. Ép trình duyệt tính lại bố cục.
   */
  /* Nhớ bộ lọc hay dùng (tàu, chế độ xem…) theo từng tài khoản trên máy này. Không lưu tháng và tên tìm kiếm. */
  const prefsDone = {};
  const prefKey = (page) => 'bn_pref_' + ((S.user && S.user.username) || '') + '_' + page;
  function applyPrefs(page) {
    const pr = Views[page] && Views[page].prefs;
    const id = prefKey(page);
    if (!pr || prefsDone[id]) return;
    prefsDone[id] = true;
    try {
      const saved = JSON.parse(localStorage.getItem(id) || '{}');
      pr.keys.forEach((k) => { if (k in saved && typeof saved[k] === typeof pr.state[k]) pr.state[k] = saved[k]; });
    } catch (e) { /* bộ nhớ trình duyệt không dùng được */ }
  }
  function savePrefs(page) {
    const pr = Views[page] && Views[page].prefs;
    if (!pr) return;
    try {
      const o = {};
      pr.keys.forEach((k) => { o[k] = pr.state[k]; });
      localStorage.setItem(prefKey(page), JSON.stringify(o));
    } catch (e) { /* bỏ qua */ }
  }

  /* Phím "/" nhảy tới ô tìm kiếm; nút lên đầu trang hiện khi trang dài. */
  function conveniences() {
    addEventListener('keydown', (e) => {
      const t = e.target;
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      const box = document.querySelector('main input[type=search]');
      if (box) { e.preventDefault(); box.focus(); box.select(); }
    });
    const up = document.createElement('button');
    up.type = 'button';
    up.id = 'toTop';
    up.className = 'to-top';
    up.textContent = '↑';
    up.setAttribute('aria-label', 'Lên đầu trang');
    up.hidden = true;
    up.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    document.body.append(up);
    addEventListener('scroll', () => { up.hidden = window.scrollY < 700; }, { passive: true });
  }
  conveniences();

  function fixViewport() {
    const nudge = () => {
      const nav = document.querySelector('nav.tabs');
      const y = window.scrollY;
      if (nav) { nav.classList.add('repaint'); requestAnimationFrame(() => nav.classList.remove('repaint')); }
      window.scrollTo(window.scrollX, y + 1);
      window.scrollTo(window.scrollX, y);
    };
    let t = 0;
    let lastScroll = 0;
    addEventListener('scroll', () => { lastScroll = Date.now(); }, { passive: true });
    // Không chen vào khi trang đang tự cuộn (ví dụ chọn tàu thì cuộn tới bảng).
    const later = () => { clearTimeout(t); t = setTimeout(() => { if (Date.now() - lastScroll > 700) nudge(); }, 400); };
    addEventListener('focusout', (e) => { if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) later(); }, true);
    addEventListener('change', (e) => { if (e.target && e.target.tagName === 'INPUT' && /date|month|time/.test(e.target.type)) later(); }, true);
    if (window.visualViewport) { visualViewport.addEventListener('resize', later); }
    addEventListener('orientationchange', later);
  }
  fixViewport();
  addEventListener('DOMContentLoaded', start);
})();
