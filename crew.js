/* Trang "Thuyền viên": danh bạ, hồ sơ, bằng cấp và ảnh. */
(function () {
  'use strict';
  const { h, select, field, button, badge, toast, download, modal, confirmBox } = UI;
  const C = Core;
  const S = Store.state;
  const filter = { boat: '', q: '', status: 'working', alert: false, missing: '' };
  const stat = { page: 1, open: true, bucket: 'all' };
  const STAT_PAGE = 10;
  const has = (v) => String(v == null ? '' : v).trim() !== '';
  const MISSING = [
    ['doc', 'Số CCCD', (p) => !has(p.doc)], ['dob', 'Ngày sinh', (p) => !has(p.dob)], ['phone', 'Điện thoại', (p) => !has(p.phone)],
    ['hometown', 'Quê quán', (p) => !has(p.hometown)], ['address', 'Địa chỉ thường trú', (p) => !has(p.address)],
    ['boatId', 'Tàu mặc định', (p) => !has(p.boatId)], ['department', 'Vị trí theo hợp đồng', (p) => !has(p.department)],
    ['contractNumber', 'Số hợp đồng', (p) => !has(p.contractNumber)], ['contractStart', 'Ngày bắt đầu hợp đồng', (p) => !has(p.contractStart)],
    ['contractEnd', 'Hạn hợp đồng', (p) => has(p.contractType) && p.contractType !== 'indefinite' && !has(p.contractEnd)],
    ['taxCode', 'Mã số thuế', (p) => !has(p.taxCode)], ['socialInsurance', 'Số sổ BHXH', (p) => !has(p.socialInsurance)],
    ['seamanBook', 'Sổ thuyền viên', (p) => !has(p.seamanBook)], ['emergencyPhone', 'Liên hệ khẩn cấp', (p) => !has(p.emergencyPhone)],
    ['certificates', 'Bằng cấp', (p) => !(p.certificates || []).length],
    ['certExpiry', 'Bằng chưa có ngày hết hạn', (p) => (p.certificates || []).some((c) => !has(c.expiry))],
  ];
  const missingOf = (p) => MISSING.filter(([, , f]) => f(p)).map(([k, label]) => [k, label]);

  /* Các giấy tờ có hạn của một người: hợp đồng có thời hạn và từng bằng. */
  /* Các mốc hạn bổ sung trong hồ sơ nhân sự. */
  const DATE_FIELDS = [['seamanBookExpiry', 'Sổ thuyền viên'], ['healthCheckExpiry', 'Khám sức khoẻ'], ['probationEnd', 'Hết thử việc']];

  function deadlines(p, today) {
    const out = [];
    for (const [k, what] of DATE_FIELDS) if (has(p[k])) out.push({ what, date: p[k], n: C.daysUntil(p[k], today) });
    if (p.contractType !== 'indefinite' && p.contractEnd) out.push({ what: 'Hợp đồng', date: p.contractEnd, n: C.daysUntil(p.contractEnd, today) });
    for (const c of p.certificates || []) if (has(c.expiry)) out.push({ what: c.type || 'Bằng', date: c.expiry, n: C.daysUntil(c.expiry, today) });
    return out.filter((x) => x.n !== null);
  }

  /* Các nhóm thông tin nhân sự bổ sung: [khoá, nhãn, loại nhập, gợi ý]. */
  const SECTIONS = [
    ['Thông tin cá nhân bổ sung', [
      ['employeeCode', 'Mã nhân viên'], ['maritalStatus', 'Tình trạng hôn nhân', ['', 'Độc thân', 'Đã kết hôn', 'Đã ly hôn', 'Khác']], ['ethnicity', 'Dân tộc'],
      ['educationLevel', 'Trình độ học vấn', ['', 'THCS', 'THPT', 'Trung cấp', 'Cao đẳng', 'Đại học', 'Sau đại học']], ['major', 'Chuyên ngành'], ['dependents', 'Số người phụ thuộc', 'number'],
      ['email', 'Email', 'email'], ['currentAddress', 'Nơi ở hiện tại']]],
    ['Giấy tờ, bảo hiểm và thuế', [
      ['docIssueDate', 'Ngày cấp CCCD', 'date'], ['docIssuePlace', 'Nơi cấp CCCD'], ['taxCode', 'Mã số thuế cá nhân'],
      ['socialInsurance', 'Số sổ BHXH'], ['healthInsurance', 'Số thẻ BHYT'], ['seamanBook', 'Số sổ thuyền viên'],
      ['seamanBookExpiry', 'Hạn sổ thuyền viên', 'date'], ['healthCheckExpiry', 'Hạn giấy khám sức khoẻ', 'date'], ['probationEnd', 'Hết thử việc', 'date']]],
    ['Liên hệ khẩn cấp', [['emergencyName', 'Họ tên người liên hệ'], ['emergencyRelation', 'Quan hệ'], ['emergencyPhone', 'Điện thoại', 'tel']]],
    ['Tài khoản ngân hàng (chỉ Quản trị và Điều hành thấy)', [['bankName', 'Ngân hàng'], ['bankAccount', 'Số tài khoản', 'numeric'], ['bankHolder', 'Chủ tài khoản']]],
  ];
  const openSections = new Set();

  const MAX_SIDE = 1800;

  function alerts(p, today) {
    const out = [];
    for (const [k, what] of DATE_FIELDS) {
      const n = has(p[k]) ? C.daysUntil(p[k], today) : null;
      if (n !== null && n < 0) out.push([`${what} hết hạn`, 'bad']);
      else if (n !== null && n <= 30) out.push([`${what} còn ${n} ngày`, 'warn']);
    }
    if (p.contractType !== 'indefinite' && p.contractEnd) {
      const n = C.daysUntil(p.contractEnd, today);
      if (n !== null && n < 0) out.push(['Hợp đồng hết hạn', 'bad']);
      else if (n !== null && n <= 30) out.push([`Hợp đồng còn ${n} ngày`, 'warn']);
    }
    for (const c of p.certificates || []) {
      const n = C.daysUntil(c.expiry, today);
      if (n !== null && n < 0) out.push([`${c.type || 'Bằng'} hết hạn`, 'bad']);
      else if (n !== null && n <= 90) out.push([`${c.type || 'Bằng'} còn ${n} ngày`, 'warn']);
    }
    return out;
  }

  Views.crew = function (root) {
    const data = S.view;
    const edit = App.canEdit();
    const today = C.todayISO();
    const boatName = (id) => data.boats.find((b) => b.id === id)?.name || 'Chưa phân tàu';
    const q = filter.q.trim().toLocaleLowerCase('vi');
    const list = C.sortPeople(data.crew.filter((p) =>
      (!filter.boat || (filter.boat === '-' ? !p.boatId : p.boatId === filter.boat)) &&
      (!filter.status || (p.employmentStatus || 'working') === filter.status) &&
      (!filter.alert || alerts(p, today).length) &&
      (!filter.missing || missingOf(p).some(([k]) => k === filter.missing)) &&
      (!q || [p.name, p.doc, p.phone, p.contractNumber].some((x) => String(x || '').toLocaleLowerCase('vi').includes(q)))), data.boats);

    root.append(statsPanel(data, today, boatName));
    root.append(h('div.toolbar', null,
      select({ 'data-k': 'crew.boat', 'aria-label': 'Tàu', onchange: (e) => { filter.boat = e.target.value; App.render(); } }, [['', 'Tất cả tàu'], ...data.boats.map((b) => [b.id, b.name]), ['-', 'Chưa phân tàu']], filter.boat),
      select({ 'data-k': 'crew.status', 'aria-label': 'Trạng thái', onchange: (e) => { filter.status = e.target.value; App.render(); } }, [['', 'Mọi trạng thái'], ...Object.entries(C.EMPLOYMENT)], filter.status),
      h('input', { type: 'search', 'data-k': 'crew.q', id: 'crewSearch', placeholder: 'Tên, CCCD, điện thoại, số hợp đồng…', value: filter.q, onchange: (e) => { filter.q = e.target.value; App.render(); } }),
      h('label.check', null, h('input', { type: 'checkbox', checked: filter.alert, onchange: (e) => { filter.alert = e.target.checked; App.render(); } }), 'Sắp/đã hết hạn'),
      filter.missing ? button(`Đang lọc: thiếu ${(MISSING.find((m) => m[0] === filter.missing) || [])[1]} ✕`, () => { filter.missing = ''; App.render(); }, 'chip-on', { id: 'clearMissing' }) : null,
      h('span.grow.total-count', null, `${list.length} người`),
      button('Xuất danh mục Excel', async () => download(await Excel.directory(list), 'BienNgoc_DanhMucThuyenVien.xlsx')),
      edit ? button('+ Thêm thuyền viên', () => editor(null), 'primary', { id: 'addCrew' }) : null));

    root.append(h('div.scroll-x.cards-wrap', null, h('table.list.cards', null,
      h('thead', null, h('tr', null, ['STT', 'Họ và tên', 'Chức vụ theo hợp đồng', 'Tàu', 'Ngày sinh', 'CCCD', 'Điện thoại', 'Trạng thái', 'Cần chú ý'].map((x) => h('th', null, x)))),
      h('tbody', null, list.map((p, i) => h('tr', { tabindex: 0, 'data-crew': p.id, onclick: () => editor(p.id), onkeydown: (e) => e.key === 'Enter' && editor(p.id) },
        h('td.stt', null, String(i + 1)), h('td', null, h('strong', null, p.name)), h('td', { 'data-label': 'Chức vụ HĐ' }, p.department || '—'), h('td', { 'data-label': 'Tàu' }, boatName(p.boatId)), h('td', { 'data-label': 'Ngày sinh' }, p.dob), h('td', { 'data-label': 'CCCD' }, p.doc), h('td', { 'data-label': 'Điện thoại' }, p.phone),
        h('td', { 'data-label': 'Trạng thái' }, C.EMPLOYMENT[p.employmentStatus || 'working']),
        h('td', null, alerts(p, today).map(([t, tone]) => badge(t, tone)))))))));
  };

  /* Thống kê hồ sơ: quân số, hạn giấy tờ, thông tin còn thiếu của người đang làm việc. */
  function statsPanel(data, today, boatName) {
    const all = data.crew;
    const working = all.filter((p) => (p.employmentStatus || 'working') === 'working');
    const count = (st) => all.filter((p) => (p.employmentStatus || 'working') === st).length;
    const full = working.filter((p) => !missingOf(p).length).length;
    const items = [];
    for (const p of working) for (const d of deadlines(p, today)) items.push(Object.assign({ p }, d));
    const BUCKETS = [['expired', 'Đã hết hạn', (n) => n < 0, 'bad'], ['d30', 'Còn ≤ 30 ngày', (n) => n >= 0 && n <= 30, 'warn'], ['d60', '31–60 ngày', (n) => n > 30 && n <= 60, 'warn'], ['d90', '61–90 ngày', (n) => n > 60 && n <= 90, 'warn']];
    const inB = (b, x) => b[2](x.n);
    const shown = items.filter((x) => (stat.bucket === 'all' ? x.n <= 90 : inB(BUCKETS.find((b) => b[0] === stat.bucket), x))).sort((a, b) => a.n - b.n);
    const pages = Math.max(1, Math.ceil(shown.length / STAT_PAGE));
    stat.page = Math.min(Math.max(1, stat.page), pages);
    const slice = shown.slice((stat.page - 1) * STAT_PAGE, stat.page * STAT_PAGE);
    const tile = (num, label, tone, attrs) => h('div.stat-tile', Object.assign({ class: tone || '' }, attrs), h('b', null, String(num)), h('span', null, label));
    const missCounts = MISSING.map(([k, label, f]) => [k, label, working.filter(f).length]);
    const maxMiss = Math.max(1, ...missCounts.map((x) => x[2]));
    return h('details.card.crew-stats', { id: 'crewStats', open: stat.open, ontoggle: (e) => { stat.open = e.target.open; } },
      h('summary', null, h('h2', null, 'Thống kê hồ sơ'), h('span.muted', null, `${working.length} người đang làm việc · ${items.filter((x) => x.n < 0).length} giấy tờ hết hạn · ${working.length - full} hồ sơ còn thiếu`)),
      h('div.stat-tiles', null,
        tile(working.length, 'Đang làm việc'), tile(count('paused'), 'Tạm nghỉ'), tile(count('left'), 'Đã nghỉ việc'),
        tile(`${full}/${working.length}`, 'Hồ sơ đủ thông tin', full === working.length ? 'ok' : 'warn')),
      h('h3.stat-title', null, 'Hạn bằng cấp và hợp đồng'),
      h('div.stat-chips', null,
        h('button', { type: 'button', class: 'chip' + (stat.bucket === 'all' ? ' on' : ''), onclick: () => { stat.bucket = 'all'; stat.page = 1; App.render(); } }, `Tất cả ≤ 90 ngày (${items.filter((x) => x.n <= 90).length})`),
        BUCKETS.map((b) => h('button', { type: 'button', class: `chip ${b[3]}` + (stat.bucket === b[0] ? ' on' : ''), 'data-bucket': b[0], onclick: () => { stat.bucket = b[0]; stat.page = 1; App.render(); } }, `${b[1]} (${items.filter((x) => inB(b, x)).length})`))),
      shown.length ? h('div.scroll-x', null, h('table.list.stat-deadlines', null,
        h('thead', null, h('tr', null, ['Thuyền viên', 'Tàu', 'Giấy tờ', 'Hạn', 'Còn lại'].map((x) => h('th', null, x)))),
        h('tbody', null, slice.map((x) => h('tr', { tabindex: 0, 'data-deadline': x.p.id, onclick: () => editor(x.p.id), onkeydown: (e) => e.key === 'Enter' && editor(x.p.id) },
          h('td', null, h('strong', null, x.p.name)), h('td', null, boatName(x.p.boatId)), h('td', null, x.what), h('td', null, C.viDate(C.toISO(x.date))),
          h('td', null, badge(x.n < 0 ? `Quá ${-x.n} ngày` : x.n === 0 ? 'Hết hạn hôm nay' : `${x.n} ngày`, x.n <= 30 ? 'bad' : 'warn'))))))) : h('p.muted', null, 'Không có giấy tờ nào ở mức này.'),
      shown.length > STAT_PAGE ? h('div.pager', null, h('span.muted', null, `${(stat.page - 1) * STAT_PAGE + 1}–${Math.min(shown.length, stat.page * STAT_PAGE)} / ${shown.length}`),
        button('‹ Trước', () => { stat.page--; App.render(); }, '', { disabled: stat.page <= 1 }), h('span.pg-now', null, `Trang ${stat.page}/${pages}`), button('Sau ›', () => { stat.page++; App.render(); }, '', { disabled: stat.page >= pages })) : null,
      h('h3.stat-title', null, 'Thông tin còn thiếu (người đang làm việc)'),
      h('p.muted', null, 'Bấm một dòng để lọc danh sách bên dưới những người còn thiếu mục đó.'),
      h('div.miss-list', null, missCounts.map(([k, label, n]) => h('button', { type: 'button', class: 'miss-row' + (filter.missing === k ? ' on' : '') + (n ? '' : ' done'), 'data-miss': k, disabled: !n, onclick: () => { Object.assign(filter, { missing: k, status: 'working', boat: '', q: '', alert: false }); App.render(); } },
        h('span.miss-name', null, label), h('span.miss-bar', null, h('i', { class: 'bw' + Math.round((n / maxMiss) * 10) })), h('b', null, n ? `${n}/${working.length}` : '✓ đủ')))));
  }

  Views.crew.alerts = alerts;
  Views.crew.showAlerts = () => Object.assign(filter, { boat: '', q: '', status: 'working', alert: true, missing: '' });

  function editor(id) {
    const data = S.view;
    const edit = App.canEdit();
    const existing = id ? data.crew.find((p) => p.id === id) : null;
    const p = existing ? C.clone(existing) : { id: Store.newId('crew'), name: '', boatId: filter.boat && filter.boat !== '-' ? filter.boat : '', primaryRole: '', concurrentRoles: [], certificates: [], employmentStatus: 'working', nationality: 'Việt Nam', issuingCountry: 'Việt Nam' };
    delete p.images;
    p.primaryRole = C.primaryRole(p);
    p.concurrentRoles = C.qualifications(p).filter((r) => r !== p.primaryRole);
    p.certificates = p.certificates || [];
    let dirty = false;
    let ocrTarget = null;
    let reading = false; // đang tải và đọc hợp đồng
    let openCerts = (p.certificates || []).length > 0; // mở sẵn nếu hồ sơ đã có bằng cấp
    let openWork = false; // mở sẵn mục Việc làm và hợp đồng sau khi điền

    const bind = (obj, key, attrs) => h('input', Object.assign({ value: obj[key] || '', disabled: !edit, oninput: (e) => { obj[key] = e.target.value; dirty = true; } }, attrs));
    const sel = (obj, key, options, label) => select({ disabled: !edit, 'aria-label': label, onchange: (e) => { obj[key] = e.target.value; dirty = true; } }, options, obj[key] || '');
    const body = h('div.stack');

    const draw = () => {
      const concurrent = h('div.chips', null, C.REPORT_ROLES.map((r) => h('label.check', null, h('input', {
        type: 'checkbox', checked: p.concurrentRoles.includes(r), disabled: !edit || r === p.primaryRole,
        onchange: (e) => {
          p.concurrentRoles = e.target.checked ? [...p.concurrentRoles, r] : p.concurrentRoles.filter((x) => x !== r);
          dirty = true;
        },
      }), r)));

      const certs = p.certificates.map((c, i) => certBlock(c, i));
      body.replaceChildren(
        contractBox(),
        h('div.grid3', null,
          field('Họ và tên *', bind(p, 'name', { id: 'fName' })),
          field('Chức vụ *', select({ id: 'fRole', disabled: !edit, onchange: (e) => { p.primaryRole = e.target.value; p.concurrentRoles = p.concurrentRoles.filter((r) => r !== p.primaryRole); dirty = true; draw(); } }, [['', '— Chọn —'], ...C.REPORT_ROLES.map((r) => [r, r])], p.primaryRole)),
          field('Tàu mặc định *', select({ id: 'fBoat', disabled: !edit, onchange: (e) => { p.boatId = e.target.value; dirty = true; } }, [['', 'Chưa phân tàu'], ...data.boats.map((b) => [b.id, b.name])], p.boatId)),
          field('Ngày sinh', bind(p, 'dob', { placeholder: 'dd/mm/yyyy', id: 'fDob' })),
          field('Số CCCD', bind(p, 'doc', { inputmode: 'numeric', id: 'fDoc' })),
          field('Giới tính', sel(p, 'gender', [['', '—'], ['Nam', 'Nam'], ['Nữ', 'Nữ']], 'Giới tính')),
          field('Quốc tịch', bind(p, 'nationality')),
          field('Nơi sinh', bind(p, 'birthplace')),
          field('Quê quán', bind(p, 'hometown', { id: 'fHometown' })),
          field('Địa chỉ thường trú', bind(p, 'address', { id: 'fAddress' })),
          field('Điện thoại', bind(p, 'phone', { inputmode: 'tel' }))),
        ...SECTIONS.map(([title, fields]) => h('details', { open: openSections.has(title), ontoggle: (e) => { if (e.target.open) openSections.add(title); else openSections.delete(title); } },
          h('summary', null, title, fields.some(([k]) => has(p[k])) ? h('span.badge.ok', null, ` ${fields.filter(([k]) => has(p[k])).length}/${fields.length}`) : h('span.muted', null, ' chưa nhập')),
          h('div.grid3', null, fields.map(([k, label, kind]) => field(label, Array.isArray(kind)
            ? sel(p, k, kind.map((v) => [v, v || '—']), label)
            : bind(p, k, kind === 'numeric' || kind === 'tel' ? { inputmode: kind, id: 'f_' + k } : { type: kind || 'text', id: 'f_' + k })))))),
        h('fieldset', null, h('legend', null, 'Chức vụ kiêm nhiệm'), concurrent),
        h('details', { open: openCerts, id: 'certsBox', ontoggle: (e) => (openCerts = e.target.open) },
          h('summary', null, 'Bằng cấp / chứng chỉ', (p.certificates || []).length ? h('span.badge.ok', null, ` ${p.certificates.length}`) : h('span.muted', null, ' chưa nhập')), certs,
          edit ? button('+ Thêm bằng cấp', () => {
            const roles = [p.primaryRole, ...p.concurrentRoles].filter(Boolean);
            p.certificates.push({ id: Store.newId('cert'), type: '', number: '', expiry: '', issued: '', issuer: '', firstIssued: '', roles, preferredRoles: [] });
            dirty = true;
            openCerts = true;
            draw();
          }, '', { id: 'addCert' }) : null,
          existing ? looseImages() : null),
        h('details', { open: openWork, ontoggle: (e) => (openWork = e.target.open) }, h('summary', null, 'Việc làm và hợp đồng'), h('div.grid3', null,
          field('Trạng thái', sel(p, 'employmentStatus', Object.entries(C.EMPLOYMENT), 'Trạng thái')),
          field('Vị trí theo hợp đồng', sel(p, 'department', [['', '—'], ...C.DEPARTMENTS.map((r) => [r, r])], 'Vị trí theo hợp đồng')),
          field('Ngày bắt đầu làm', bind(p, 'hireDate', { type: 'date' })),
          field('Ngày nghỉ việc', bind(p, 'terminationDate', { type: 'date' }), 'Từ ngày này không còn tính công'),
          field('Loại hợp đồng', sel(p, 'contractType', [['', 'Chưa xác định'], ['fixed', 'Có thời hạn'], ['indefinite', 'Không xác định thời hạn'], ['probation', 'Thử việc'], ['seasonal', 'Thời vụ']], 'Loại hợp đồng')),
          field('Số hợp đồng', bind(p, 'contractNumber')),
          field('Ngày ký', bind(p, 'contractSigned', { type: 'date' })),
          field('Bắt đầu hợp đồng', bind(p, 'contractStart', { type: 'date' })),
          field('Hết hạn hợp đồng', bind(p, 'contractEnd', { type: 'date' })),
          field('Ghi chú', h('textarea', { rows: 2, disabled: !edit, value: p.employmentNotes || '', oninput: (e) => { p.employmentNotes = e.target.value; dirty = true; } })))));
    };

    /* ---------- Tệp hợp đồng lao động ---------- */
    function contractBox() {
      const list = (S.view.contracts || []).filter((x) => x.personId === p.id).sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt)));
      if (!edit && !list.length) return h('span');
      const file = h('input', { type: 'file', accept: '.pdf,.doc,.docx,application/pdf', hidden: true, id: 'contractFile', onchange: (e) => {
        const f = e.target.files[0];
        e.target.value = '';
        if (f) uploadContract(f);
      } });
      return h('fieldset.contracts', null, h('legend', null, 'Tệp hợp đồng lao động'),
        list.length ? h('ul', null, list.map((x) => h('li', { 'data-contract': x.id },
          h('span.grow', null, h('strong', null, x.fileName), h('small', null, `Tải lên ${new Date(x.uploadedAt).toLocaleDateString('vi-VN')} bởi ${x.by}`)),
          button('Tải về', () => getContract(x), 'ghost'),
          edit ? button('Xoá', () => deleteContract(x), 'ghost danger') : null))) : null,
        edit ? h('div.toolbar', null,
          button(reading ? 'Đang đọc hợp đồng…' : '📄 Tải hợp đồng lên và tự điền', () => file.click(), '', { id: 'contractUpload', disabled: reading }), file,
          h('small.muted', null, 'PDF hoặc Word, tối đa 10 MB. Cần có mạng.')) : null);
    }

    const oldServer = (e) => (e.code === 'BAD' ? 'Máy chủ Apps Script chưa được cập nhật lên bản 1.11 nên chưa nhận hợp đồng.' : e.message);
    /* Đọc tệp thành base64. Thử arrayBuffer trước, lỗi thì dùng FileReader; báo rõ lý do khi không đọc được. */
    const fromReader = (f) => new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(',') + 1));
      r.onerror = () => no(r.error);
      r.readAsDataURL(f);
    });
    async function toBase64(f) {
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(bin);
      } catch (first) {
        try {
          return await fromReader(f);
        } catch (second) {
          const why = (second && second.name) || (first && first.name) || '';
          throw new Error(`Điện thoại/trình duyệt không mở được tệp "${f.name}"${why ? ' (' + why + ')' : ''}. Thường do tệp chưa tải về máy (iCloud, Google Drive, Zalo) hoặc đã bị di chuyển. Hãy lưu tệp vào máy, bấm chọn lại; nếu vẫn lỗi, gửi tệp về máy tính rồi tải lên từ máy tính.`);
        }
      }
    }

    async function uploadContract(f) {
      if (!/\.(pdf|docx?)$/i.test(f.name)) return toast('Chỉ nhận tệp PDF hoặc Word (.pdf, .docx, .doc).', 'bad');
      if (f.size > 10 * 1024 * 1024) return toast('Tệp vượt quá 10 MB.', 'bad');
      if (!navigator.onLine) return toast('Cần có mạng để tải hợp đồng lên.', 'bad');
      reading = true;
      draw();
      try {
        const res = await Store.call('contract.upload', { personId: p.id, personName: p.name, fileName: f.name, base64: await toBase64(f) });
        await Store.sync();
        reading = false;
        if (!body.isConnected) return;
        draw();
        if (res.readError) toast(res.readError, 'bad');
        review(Contract.parseContract(res.text, data.boats), res.text);
      } catch (e) {
        reading = false;
        draw();
        toast(oldServer(e), 'bad');
      }
    }

    /* Cho xem lại trước khi điền, để không ghi đè nhầm thông tin đang đúng. */
    function review(found, text) {
      const boat = (v) => data.boats.find((b) => b.id === v)?.name || v;
      const date = (v) => (v ? C.viDate(v) : '');
      const types = { fixed: 'Có thời hạn', indefinite: 'Không xác định thời hạn', probation: 'Thử việc', seasonal: 'Thời vụ' };
      const FIELDS = [['name', 'Họ và tên'], ['dob', 'Ngày sinh'], ['doc', 'Số CCCD'], ['gender', 'Giới tính'], ['nationality', 'Quốc tịch'], ['birthplace', 'Nơi sinh'], ['hometown', 'Quê quán'], ['address', 'Địa chỉ thường trú'], ['phone', 'Điện thoại'],
        ['primaryRole', 'Chức vụ'], ['boatId', 'Tàu mặc định', boat], ['department', 'Vị trí theo hợp đồng'], ['hireDate', 'Ngày bắt đầu làm', date],
        ['contractType', 'Loại hợp đồng', (v) => types[v] || ''], ['contractNumber', 'Số hợp đồng'], ['contractSigned', 'Ngày ký', date], ['contractStart', 'Bắt đầu hợp đồng', date], ['contractEnd', 'Hết hạn hợp đồng', date]];
      const values = Object.assign({}, found);
      if (values.contractType === 'indefinite' && p.contractEnd) values.contractEnd = '';
      const rows = FIELDS.filter(([k]) => k in values && (values[k] || p[k])).map(([k, label, show]) => ({ k, label, show: show || ((v) => v), now: p[k] || '', same: values[k] === (p[k] || '') }));
      const changed = rows.filter((r) => !r.same);
      const KEY = [['doc', 'Số CCCD'], ['phone', 'Điện thoại'], ['address', 'Địa chỉ thường trú'], ['dob', 'Ngày sinh'], ['name', 'Họ và tên']];
      const missing = KEY.filter(([k]) => !values[k]).map(([, l]) => l);
      const read = text ? h('details', null, h('summary', null, 'Xem chữ máy đọc được'), h('pre.doc-text', null, text)) : null;
      const miss = missing.length ? h('p.note', { id: 'contractMissing' }, 'Chưa đọc được: ' + missing.join(', ') + '. Thường do phần này viết tay hoặc hợp đồng không ghi. Mở "Xem chữ máy đọc được" để kiểm tra, rồi nhập tay.') : null;
      if (!changed.length) {
        modal('Đọc hợp đồng', h('div.stack', null,
          h('p.note', null, rows.length ? 'Tệp đã lưu. Mọi thông tin đọc được đều khớp với hồ sơ: ' + rows.map((r) => r.label).join(', ') + '.' : 'Tệp đã lưu nhưng chưa đọc được thông tin nào. Hãy điền tay.'), miss, read),
        (close) => [button('Đóng', close, 'primary')], { wide: true });
        return;
      }
      // Ô đang trống và thông tin hợp đồng được chọn sẵn; thông tin cá nhân đã có thì để người dùng quyết định.
      for (const r of rows) r.on = !r.same && (!r.now || r.k.startsWith('contract'));
      modal('Thông tin đọc được từ hợp đồng', h('div.stack', null,
        h('p.note', null, 'Đối chiếu với hợp đồng, bỏ chọn dòng sai rồi bấm Điền vào hồ sơ. Sau đó bấm Lưu hồ sơ.'), miss,
        h('div.table-wrap', null, h('table.stat.review-doc', null,
          h('thead', null, h('tr', null, ['Điền', 'Ô thông tin', 'Đang có', 'Đọc được'].map((x) => h('th', null, x)))),
          h('tbody', null, rows.map((r) => h('tr', { 'data-field': r.k },
            h('td', null, r.same ? '' : h('input', { type: 'checkbox', checked: r.on, 'aria-label': 'Điền ' + r.label, onchange: (e) => (r.on = e.target.checked) })),
            h('td', null, r.label),
            h('td', null, r.now ? r.show(r.now) : '—'),
            h('td', null, h('strong', null, values[r.k] ? r.show(values[r.k]) : '(để trống)'), r.same ? ' (khớp)' : '')))))), read),
      (close) => [button('Bỏ qua', close), button('Điền vào hồ sơ', () => {
        for (const r of rows.filter((x) => x.on)) p[r.k] = values[r.k];
        p.concurrentRoles = p.concurrentRoles.filter((x) => x !== p.primaryRole);
        dirty = true;
        openWork = true;
        close();
        draw();
        toast('Đã điền. Kiểm tra lại rồi bấm Lưu hồ sơ.', 'ok');
      }, 'primary', { id: 'contractApply' })], { wide: true });
    }

    async function getContract(x) {
      try {
        const res = await Store.call('contract.get', { id: x.id });
        const bytes = Uint8Array.from(atob(res.base64), (c) => c.charCodeAt(0));
        // Tên không dấu để mọi máy đều giữ đúng tên tệp.
        const safe = res.fileName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9 ._-]/g, '_');
        download(new Blob([bytes], { type: res.mimeType }), safe);
      } catch (e) {
        toast(oldServer(e), 'bad');
      }
    }

    async function deleteContract(x) {
      if (!(await confirmBox('Xoá hợp đồng', `Xoá tệp "${x.fileName}"? Tệp chuyển vào thùng rác Drive. Thông tin đã điền trong hồ sơ không đổi.`, 'Xoá'))) return;
      try {
        await Store.call('contract.delete', { id: x.id });
        await Store.sync();
        draw();
      } catch (e) {
        toast(oldServer(e), 'bad');
      }
    }

    function certBlock(c, i) {
      const queued = S.outbox.filter((o) => o.type === 'image.upload' && o.personId === p.id && o.certId === c.id && o.status !== 'rejected').length;
      const imgs = S.view.images.filter((x) => x.personId === p.id && x.certId === c.id);
      const left = C.daysUntil(c.expiry);
      const block = h('div.cert', { 'data-cert': c.id },
        h('div.grid3', null,
          field('Loại bằng *', bind(c, 'type', { 'data-f': 'type' })), field('Số bằng *', bind(c, 'number', { 'data-f': 'number' })),
          field('Ngày hết hạn', bind(c, 'expiry', { placeholder: 'dd/mm/yyyy', 'data-f': 'expiry' }), left === null ? '' : left < 0 ? 'Đã hết hạn' : `Còn ${left} ngày`),
          field('Ngày cấp', bind(c, 'issued', { placeholder: 'dd/mm/yyyy' })), field('Ngày cấp lần đầu', bind(c, 'firstIssued', { placeholder: 'dd/mm/yyyy' })), field('Cơ quan cấp', bind(c, 'issuer'))),
        h('div.chips', null, h('small', null, 'Dùng cho:'), [p.primaryRole, ...p.concurrentRoles].filter(Boolean).map((r) => h('label.check', null, h('input', {
          type: 'checkbox', checked: (c.roles || []).map(C.normRole).includes(r), disabled: !edit,
          onchange: (e) => {
            c.roles = e.target.checked ? [...(c.roles || []), r] : (c.roles || []).filter((x) => C.normRole(x) !== r);
            c.preferredRoles = (c.preferredRoles || []).filter((x) => c.roles.includes(x));
            dirty = true;
          },
        }), r))),
        h('div.images', null, imgs.map(imageLink), queued ? badge(`${queued} ảnh chờ gửi`, 'warn') : null));
      if (edit) {
        const side = select({ 'aria-label': 'Mặt ảnh' }, [['MAT_TRUOC', 'Mặt trước'], ['MAT_SAU', 'Mặt sau'], ['BO_SUNG', 'Bổ sung']], 'MAT_TRUOC');
        const ocr = h('input', { type: 'checkbox', checked: true });
        const file = h('input', { type: 'file', accept: UI.IMAGE_ACCEPT, hidden: true, 'data-upload': c.id, onchange: async (e) => {
          const f = e.target.files[0];
          e.target.value = '';
          if (!f) return;
          try {
            const img = await UI.readImage(f, MAX_SIDE);
            if (!(await save(false))) return;
            ocrTarget = c.id;
            await Store.change({ type: 'image.upload', personId: p.id, certId: c.id, side: side.value, mimeType: img.mimeType, base64: img.base64, readOCR: ocr.checked });
            toast(navigator.onLine ? 'Đang tải ảnh lên…' : 'Ảnh đã lưu trên máy, sẽ tải lên khi có mạng.', 'ok');
            draw();
          } catch (err) {
            toast(err.message, 'bad');
          }
        } });
        block.append(h('div.toolbar', null, side, h('label.check', null, ocr, 'Đọc chữ (OCR)'), button('📷 Chụp / chọn ảnh', () => file.click()), file,
          button('Xoá bằng', async () => {
            if (!(await confirmBox('Xoá bằng cấp', 'Xoá bằng này khỏi hồ sơ? Ảnh trên Drive vẫn được giữ.', 'Xoá'))) return;
            p.certificates.splice(i, 1);
            dirty = true;
            draw();
          }, 'ghost danger')));
      }
      return block;
    }

    function looseImages() {
      const ids = new Set(p.certificates.map((c) => c.id));
      const loose = S.view.images.filter((x) => x.personId === p.id && !ids.has(x.certId));
      return loose.length ? h('div.images', null, h('small', null, 'Ảnh khác:'), loose.map(imageLink)) : null;
    }

    function imageLink(x) {
      const label = x.side === 'MAT_TRUOC' ? 'Mặt trước' : x.side === 'MAT_SAU' ? 'Mặt sau' : 'Ảnh';
      return button(`🖼 ${label}`, async () => {
        try {
          const res = await Store.call('image.get', { personId: p.id, fileId: x.fileId });
          modal(p.name + ' · ' + label, h('img.full', { src: `data:${res.mimeType};base64,${res.base64}`, alt: label }), null, { wide: true });
        } catch (e) {
          toast(e.message, 'bad');
        }
      }, 'ghost', { title: x.fileName });
    }

    let close;
    async function save(andClose) {
      if (!edit) return false;
      if (!p.name.trim() || !p.primaryRole) {
        toast('Cần nhập họ tên và chức vụ.', 'bad');
        return false;
      }
      if (!existing && !p.boatId) {
        toast('Hãy chọn tàu mặc định.', 'bad');
        return false;
      }
      if (p.certificates.some((c) => !c.type || !c.number)) {
        toast('Mỗi bằng cần có loại bằng và số bằng.', 'bad');
        return false;
      }
      if (p.contractStart && p.contractEnd && p.contractEnd < p.contractStart) {
        toast('Ngày hết hạn hợp đồng không được trước ngày bắt đầu.', 'bad');
        return false;
      }
      if (p.employmentStatus === 'left') {
        const prev = S.view.crew.find((x) => x.id === p.id);
        const was = prev && prev.employmentStatus === 'left';
        const end = C.toISO(p.terminationDate);
        if (!was && !end) {
          toast('Hãy ghi "Ngày nghỉ việc" (mục Việc làm và hợp đồng) để giữ đúng công đã làm.', 'bad');
          return false;
        }
        if (end && (!was || C.toISO(prev.terminationDate) !== end)
          && !(await confirmBox('Xác nhận nghỉ việc', `${p.name} nghỉ việc từ ngày ${C.viDate(end)}. Công, lịch nghỉ và tên trong danh sách chạy tàu từ ngày này trở đi sẽ bị xoá; công trước ngày đó được giữ.`, 'Xác nhận'))) return false;
      }
      if (andClose && p.doc) {
        const same = data.crew.filter((x) => x.id !== p.id && x.doc === p.doc);
        if (same.length && !(await confirmBox('Trùng số CCCD', `Số CCCD này đang có ở hồ sơ: ${same.map((x) => x.name).join(', ')}. Vẫn lưu?`, 'Vẫn lưu'))) return false;
      }
      if (dirty || (!existing && !S.view.crew.some((x) => x.id === p.id))) {
        const record = C.clone(p);
        delete record.v;
        record.role = record.primaryRole;
        record.roles = [record.primaryRole, ...record.concurrentRoles].join(', ');
        const cert = C.certFor(record, record.primaryRole);
        record.certificate = cert.number;
        record.expiry = cert.expiry;
        dirty = false;
        await Store.change({ type: 'crew.save', record });
        if (andClose) toast('Đã lưu hồ sơ.', 'ok');
      }
      if (andClose) close();
      return true;
    }

    /* Điền thông tin đọc được từ ảnh vào các ô còn trống. */
    Views.onImage = (op, res) => {
      if (op.personId !== p.id || !body.isConnected) return;
      const c = p.certificates.find((x) => x.id === (op.certId || ocrTarget));
      if (c && res.ocr) {
        const map = { type: res.ocr.certificateType, number: res.ocr.certificateNumber, expiry: res.ocr.expiryDate, issued: res.ocr.issueDate, firstIssued: res.ocr.firstIssueDate };
        for (const [k, v] of Object.entries(map)) {
          if (v && !c[k]) {
            c[k] = v;
            dirty = true;
          }
        }
      }
      draw();
    };

    draw();
    close = modal(existing ? p.name : 'Thêm thuyền viên', body,
      (done) => [button(edit ? 'Huỷ' : 'Đóng', done), edit ? button('Lưu hồ sơ', () => save(true), 'primary', { id: 'saveCrew' }) : null],
      { wide: true, onClose: () => (Views.onImage = null) });
  }
  Views.crew.prefs = { state: filter, keys: ['boat', 'status'] };
})();
