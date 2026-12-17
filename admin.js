/* Trang "Quản trị": tài khoản, nạp dữ liệu cũ, thông tin tàu, nhật ký. */
(function () {
  'use strict';
  const { h, select, field, button, badge, toast, modal, confirmBox } = UI;
  const C = Core;
  const S = Store.state;
  let users = null;
  let logs = null;
  let loading = false;
  let loadedFor = '';

  async function load() {
    loading = true;
    try {
      users = (await Store.call('users.list')).users;
      loadedFor = S.user.username;
    } catch (e) {
      users = [];
      toast(e.message, 'bad');
    }
    loading = false;
    App.render();
  }

  function showPassword(name, pw) {
    modal('Mật khẩu tạm của ' + name, h('div.stack', null, h('p.big-code', { id: 'tempPw' }, pw), h('p', null, 'Gửi cho người dùng. Mật khẩu này chỉ hiện một lần và phải đổi khi đăng nhập.')),
      (close) => [button('Đã ghi lại', close, 'primary')]);
  }

  function editUser(u) {
    const d = u ? Object.assign({}, u) : { username: '', name: '', role: 'staff', boatId: '', active: true };
    const username = h('input', { value: d.username, disabled: !!u, autocapitalize: 'none', id: 'uName', oninput: (e) => (d.username = e.target.value) });
    const boat = select({ id: 'uBoat', onchange: (e) => (d.boatId = e.target.value) }, [['', '— Chọn tàu —'], ...S.view.boats.map((b) => [b.id, b.name])], d.boatId);
    const boatField = field('Tàu được chỉ định', boat);
    boatField.hidden = d.role !== 'staff';
    modal(u ? 'Sửa tài khoản' : 'Tạo tài khoản', h('div.stack', null,
      field('Tên đăng nhập', username, 'Không dấu, không khoảng trắng. Ví dụ: Tau_18'),
      field('Tên hiển thị', h('input', { value: d.name, id: 'uFull', oninput: (e) => (d.name = e.target.value) })),
      field('Nhóm quyền', select({ id: 'uRole', onchange: (e) => { d.role = e.target.value; boatField.hidden = d.role !== 'staff'; } }, Object.entries(C.ROLE_NAMES), d.role)),
      boatField,
      h('label.check', null, h('input', { type: 'checkbox', checked: d.active, onchange: (e) => (d.active = e.target.checked) }), 'Đang hoạt động')),
    (close) => [button('Huỷ', close), button('Lưu', async () => {
      try {
        const res = await Store.call('users.save', { user: d, isNew: !u });
        close();
        users = null;
        App.render();
        if (res.tempPassword) showPassword(res.user.username, res.tempPassword);
        else toast('Đã lưu tài khoản.', 'ok');
      } catch (e) {
        toast(e.message, 'bad');
      }
    }, 'primary', { id: 'saveUser' })]);
  }

  function usersCard() {
    const card = h('section.card', null, h('div.toolbar', null, h('h2.grow', null, 'Tài khoản'), button('+ Tạo tài khoản', () => editUser(null), 'primary', { id: 'addUser' })));
    if (loadedFor !== S.user.username) users = null;
    if (!users) {
      if (!loading) load();
      card.append(h('p.muted', null, 'Đang tải…'));
      return card;
    }
    card.append(h('div.scroll-x.cards-wrap', null, h('table.list.cards', null,
      h('thead', null, h('tr', null, ['Tên đăng nhập', 'Tên hiển thị', 'Quyền', 'Tàu', 'Trạng thái', ''].map((x) => h('th', null, x)))),
      h('tbody', null, users.map((u) => h('tr', { 'data-user': u.username },
        h('td', null, h('strong', null, u.username)), h('td', { 'data-label': 'Tên hiển thị' }, u.name), h('td', { 'data-label': 'Quyền' }, C.ROLE_NAMES[u.role]), h('td', { 'data-label': 'Tàu' }, S.view.boats.find((b) => b.id === u.boatId)?.name || ''),
        h('td', { 'data-label': 'Trạng thái' }, !u.active ? badge('Đã khoá', 'bad') : u.locked ? badge('Tạm khoá', 'warn') : u.mustChange ? badge('Chưa đổi mật khẩu', 'warn') : badge('Hoạt động', 'ok')),
        h('td.row-actions', null, button('Sửa', () => editUser(u), 'ghost'),
          button('Cấp lại mật khẩu', async () => {
            if (!(await confirmBox('Cấp lại mật khẩu', `Tài khoản ${u.username} sẽ bị đăng xuất trên mọi thiết bị.`, 'Cấp lại'))) return;
            try {
              const res = await Store.call('users.reset', { username: u.username });
              users = null;
              App.render();
              showPassword(u.username, res.tempPassword);
            } catch (e) {
              toast(e.message, 'bad');
            }
          }, 'ghost'))))))));
    return card;
  }

  function importCard() {
    const state = { html: null, json: null };
    const out = h('div.stack', { id: 'importPreview' });
    const lockPast = h('input', { type: 'checkbox', checked: true, onchange: () => preview() });
    const overwrite = h('input', { type: 'checkbox' });

    function convert() {
      const source = state.json || state.html?.state;
      return source ? Importer.convert(source, { lockPast: lockPast.checked }) : null;
    }
    function preview() {
      try {
        const result = convert();
        const templates = state.html?.templates;
        const parts = [];
        if (result) {
          const d = result.data;
          parts.push(h('p', null, `Sẽ nạp: ${d.boats.length} tàu, ${d.crew.length} thuyền viên, ${d.trips.length} ngày, ${d.leaves.length} lịch nghỉ, ${d.adjust.length} ô công sửa tay.`));
          if (result.warnings.length) parts.push(h('ul.issues.warn', null, result.warnings.slice(0, 30).map((w) => h('li', null, w))));
        }
        if (templates) parts.push(h('p', null, 'Có 2 mẫu Excel trong tệp.'));
        if (result || templates) parts.push(button('Nạp lên máy chủ', run, 'primary', { id: 'runImport' }));
        out.replaceChildren(...parts);
      } catch (e) {
        out.replaceChildren(h('p.note.bad', null, e.message));
      }
    }
    async function run(e) {
      const btn = e.target;
      btn.disabled = true;
      btn.textContent = 'Đang nạp…';
      try {
        const result = convert();
        const templates = state.html?.templates;
        const total = { boats: 0, crew: 0, trips: 0, leaves: 0, adjust: 0, settings: 0, skipped: 0 };
        const errors = [];
        if (templates) {
          await Store.call('templates.save', { templates });
          await Store.clearTemplates();
        }
        if (result) {
          const d = result.data;
          const batches = [{ boats: d.boats, crew: d.crew }];
          for (let i = 0; i < d.trips.length; i += 100) batches.push({ trips: d.trips.slice(i, i + 100) });
          batches.push({ leaves: d.leaves, settings: d.settings });
          for (let i = 0; i < d.adjust.length; i += 2000) batches.push({ adjust: d.adjust.slice(i, i + 2000) });
          for (const data of batches) {
            const res = await Store.call('import', { data, overwrite: overwrite.checked });
            for (const k in res.count) total[k] += res.count[k];
            errors.push(...res.errors);
          }
        }
        await Store.sync();
        await Store.preloadTemplates();
        out.replaceChildren(...[h('p.note.ok', { id: 'importDone' }, `Đã nạp: ${total.crew} thuyền viên, ${total.trips} ngày, ${total.leaves} lịch nghỉ${total.skipped ? `; bỏ qua ${total.skipped} mục đã có` : ''}${templates ? '; đã lưu mẫu Excel' : ''}.`),
          errors.length ? h('ul.issues.bad', null, errors.map((x) => h('li', null, x))) : null].filter(Boolean));
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Nạp lên máy chủ';
        toast(err.message, 'bad');
      }
    }
    const pick = (label, accept, id, handle) => field(label, h('input', { type: 'file', accept, id, onchange: async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        handle(await file.text());
        preview();
      } catch (err) {
        out.replaceChildren(h('p.note.bad', null, err.message));
      }
    } }));
    return h('details.card', { id: 'importCard' }, h('summary', null, 'Nạp dữ liệu từ bản cũ (HTML V70 / sao lưu JSON)'), h('div.stack', null,
      h('p.muted', null, 'Tệp được đọc ngay trên máy này. Chọn tệp HTML V70 để lấy mẫu Excel; nếu đã nhập liệu trên bản cũ, chọn thêm tệp sao lưu JSON mới nhất (dữ liệu JSON được ưu tiên).'),
      pick('Tệp HTML V70', '.html,.htm', 'importHtml', (text) => (state.html = Importer.readHtml(text))),
      pick('Tệp sao lưu JSON (nếu có)', '.json', 'importJson', (text) => (state.json = JSON.parse(text))),
      h('label.check', null, lockPast, 'Chốt các ngày trước hôm nay (để tính công)'),
      h('label.check', null, overwrite, 'Ghi đè mục đã có trên máy chủ'), out));
  }

  let importNode = null;

  function boatsCard() {
    return h('details.card', null, h('summary', null, 'Thông tin tàu'), h('div.stack', null, S.view.boats.map((b) => {
      const d = Object.assign({}, b);
      const input = (key, label) => field(label, h('input', { value: d[key] || '', oninput: (e) => (d[key] = e.target.value) }));
      return h('div.grid3', null, input('name', 'Tên tàu'), input('reg', 'Số đăng ký'), h('div.end', null, button('Lưu ' + b.id, () => {
        delete d.v;
        Store.change({ type: 'boat.save', record: d });
        toast('Đã lưu.', 'ok');
      })));
    })));
  }

  function logCard() {
    const list = h('div.scroll-x');
    return h('details.card', { ontoggle: async (e) => {
      if (!e.target.open || logs) return;
      try {
        logs = (await Store.call('audit.list')).rows;
        list.replaceChildren(h('table.list', null, h('tbody', null, logs.map((r) => h('tr', null, h('td', null, new Date(r.at).toLocaleString('vi-VN')), h('td', null, r.user), h('td', null, r.action), h('td', null, r.detail))))));
        logs = null;
      } catch (err) {
        list.replaceChildren(h('p.note.bad', null, err.message));
      }
    } }, h('summary', null, 'Nhật ký thao tác (300 dòng gần nhất)'), list);
  }

  /* Đọc ảnh danh bạ bằng Gemini: lưu mã khoá trên máy chủ. */
  let ai = null;
  async function aiLoad() {
    ai = { loading: true };
    try {
      ai = await Store.call('ai.status');
    } catch (e) {
      ai = { error: e.message };
    }
    App.render();
  }
  function aiCard() {
    if (!ai) aiLoad();
    const key = h('input', { type: 'password', id: 'aiKey', 'data-k': 'ai.key', autocomplete: 'off', placeholder: 'Dán mã khoá (API key)' });
    const send = async (value) => {
      try {
        ai = await Store.call('ai.save', { key: value });
        toast(ai.configured ? 'Đã bật đọc ảnh danh bạ.' : 'Đã tắt đọc ảnh.', 'ok');
        App.render();
      } catch (e) {
        toast(e.message, 'bad');
      }
    };
    return h('section.card', { id: 'aiCard' },
      h('div.card-head', null, h('h2', null, 'Đọc ảnh danh bạ tự động'),
        !ai || ai.loading ? badge('Đang kiểm tra…', '') : ai.error ? badge(ai.error, 'bad') : ai.configured ? badge('Đang bật', 'ok') : badge('Chưa bật', 'warn')),
      h('p.muted', null, 'Dùng Google Gemini. Lấy mã khoá tại aistudio.google.com bằng tài khoản hệ thống, rồi dán vào đây. Mã khoá chỉ lưu trên máy chủ.'),
      h('p.note.warn', null, 'Ảnh danh bạ có thông tin cá nhân. Nên bật thanh toán (billing) cho mã khoá: theo điều khoản của Google, ở gói miễn phí nội dung gửi lên có thể được dùng để cải thiện sản phẩm và có người xem lại.'),
      h('div.toolbar', null, key, button('Lưu mã khoá', () => key.value.trim() && send(key.value.trim()), 'primary', { id: 'aiSave' }),
        ai && ai.configured ? button('Tắt đọc ảnh', () => send(''), '', { id: 'aiOff' }) : null));
  }

  /* Chức vụ thuyền viên: chỉ quản trị thấy và sửa. Chức vụ mặc định giữ tên, chức vụ thêm đổi tên và xoá được. */
  let roleDraft = null;
  function rolesCard() {
    const used = {};
    for (const p of S.view.crew) for (const r of new Set([C.normRole(p.primaryRole || p.role), ...C.qualifications(p)].filter(Boolean))) used[r] = (used[r] || 0) + 1;
    if (!roleDraft) roleDraft = C.REPORT_ROLES.map((name) => ({ name, from: name }));
    const dirty = () => roleDraft.map((x) => x.name + '|' + x.from).join(';') !== C.REPORT_ROLES.map((n) => n + '|' + n).join(';');
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= roleDraft.length) return; [roleDraft[i], roleDraft[j]] = [roleDraft[j], roleDraft[i]]; App.render(); };
    const rows = roleDraft.map((r, i) => {
      const builtin = C.BUILTIN_ROLES.includes(r.from);
      const n = used[r.from] || 0;
      return h('tr', { 'data-role-row': r.from || '(mới)' },
        h('td.stt', null, String(i + 1)),
        h('td', null, builtin ? h('span', null, h('strong', null, r.name), ' ', badge('mặc định', '')) : h('input', { value: r.name, 'data-k': `roles.name.${i}`, 'aria-label': 'Tên chức vụ', maxlength: 40, oninput: (e) => (r.name = e.target.value), onchange: () => App.render() })),
        h('td', { 'data-label': 'Đang dùng' }, r.from ? `${n} người` : '—'),
        h('td.row-actions', null,
          button('▲', () => move(i, -1), '', { 'aria-label': 'Lên', disabled: i === 0 }), button('▼', () => move(i, 1), '', { 'aria-label': 'Xuống', disabled: i === roleDraft.length - 1 }),
          builtin ? null : button('Xoá', () => {
            if (r.from && n) return toast(`Chức vụ "${r.from}" đang có ${n} người dùng. Hãy đổi chức vụ của họ trước.`, 'bad');
            roleDraft.splice(i, 1);
            App.render();
          }, 'danger', { 'data-del-role': i })));
    });
    const add = h('input', { id: 'newRole', placeholder: 'Tên chức vụ mới, ví dụ: Bếp trưởng', maxlength: 40, 'data-k': 'roles.new' });
    const addNow = () => {
      const name = add.value.trim();
      if (!name) return;
      if (roleDraft.some((x) => x.name.trim().toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'))) return toast('Chức vụ này đã có.', 'bad');
      roleDraft.push({ name, from: '' });
      add.value = '';
      App.render();
    };
    add.onkeydown = (e) => e.key === 'Enter' && (e.preventDefault(), addNow());
    return h('section.card', { id: 'rolesCard' },
      h('div.card-head', null, h('h2', null, 'Chức vụ thuyền viên'), h('span.muted', null, `${roleDraft.length} chức vụ`)),
      h('p.muted', null, 'Danh sách này hiện ở ô chọn chức vụ của hồ sơ, danh sách chạy tàu và thống kê. 7 chức vụ mặc định giữ nguyên tên vì hệ thống dựa vào chúng để kiểm tra thuyền trưởng, máy trưởng, bếp. Chức vụ thêm vào đổi tên được; khi đổi tên, hồ sơ và danh sách chạy tàu cũ đổi theo.'),
      h('div.scroll-x', null, h('table.list.cards', null, h('thead', null, h('tr', null, ['STT', 'Chức vụ', 'Đang dùng', ''].map((x) => h('th', null, x)))), h('tbody', null, rows))),
      h('div.toolbar', null, add, button('+ Thêm', addNow, '', { id: 'addRole' }),
        h('span.grow'),
        button('Bỏ thay đổi', () => { roleDraft = null; App.render(); }, '', { id: 'roleReset', disabled: !dirty() }),
        button('Lưu danh sách chức vụ', async () => {
          if (roleDraft.some((x) => !x.name.trim())) return toast('Tên chức vụ không được để trống.', 'bad');
          try {
            const res = await Store.call('roles.save', { roles: roleDraft.map((x) => ({ name: x.name.trim(), from: x.from })) });
            toast(res.changedCrew || res.changedTrips ? `Đã lưu. Đã đổi tên trong ${res.changedCrew} hồ sơ và ${res.changedTrips} ngày chạy tàu.` : 'Đã lưu danh sách chức vụ.', 'ok');
            roleDraft = null;
            await Store.sync();
            App.render();
          } catch (e) {
            toast(e.message, 'bad');
          }
        }, 'primary', { id: 'roleSave', disabled: !dirty() })));
  }

  Views.admin = function (root) {
    if (!S.online || !S.token) {
      root.append(h('p.note.warn', null, 'Trang Quản trị cần có mạng.'));
      return;
    }
    // Giữ nguyên khung nạp dữ liệu khi trang vẽ lại để không mất tệp đã chọn.
    importNode = importNode || importCard();
    root.append(usersCard(), rolesCard(), aiCard(), importNode, boatsCard(), logCard());
  };
  Store.on((reason) => {
    if (reason === 'logout') {
      users = null;
      ai = null;
      importNode = null;
      roleDraft = null;
    }
  });
})();
