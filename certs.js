/* Tài khoản nhân viên tàu: xem và tự cập nhật bằng cấp của thuyền viên tàu mình. Mỗi lần lưu có thông báo về Điều hành, Quản lý, Quản trị. */
(function () {
  'use strict';
  const { h, field, button, badge, toast, modal } = UI;
  const C = Core;
  const S = Store.state;
  const MAX_SIDE = 1800;
  const SIDES = [['MAT_TRUOC', 'Mặt trước'], ['MAT_SAU', 'Mặt sau']];
  let search = '';

  const hasImage = (personId, certId, side) => (S.view.images || []).some((x) => x.personId === personId && x.certId === certId && x.side === side);
  const queuedImage = (personId, certId, side) => S.outbox.some((o) => o.type === 'image.upload' && o.personId === personId && o.certId === certId && o.side === side && o.status !== 'rejected');
  const queuedCert = (personId, certId) => S.outbox.some((o) => o.type === 'cert.save' && o.personId === personId && o.cert.id === certId && o.status !== 'rejected');

  function expiryBadge(c) {
    const n = C.daysUntil(c.expiry);
    if (n === null) return c.expiry ? badge('Ngày hết hạn chưa đúng dạng', 'warn') : badge('Chưa có ngày hết hạn', 'warn');
    if (n < 0) return badge('Đã hết hạn', 'bad');
    if (n <= 30) return badge(`Còn ${n} ngày`, 'bad');
    if (n <= 90) return badge(`Còn ${n} ngày`, 'warn');
    return badge(`Còn hạn (${n} ngày)`, 'ok');
  }

  function edit(person, cert0) {
    const isNew = !cert0;
    const draft = Object.assign({ id: Store.newId('cert'), type: '', number: '', expiry: '', issued: '', issuer: '' }, cert0 ? C.clone(cert0) : {});
    const photos = {}; // mặt -> ảnh mới đã chọn
    const types = [...new Set(S.view.crew.flatMap((p) => (p.certificates || []).map((c) => c.type)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
    const listId = 'certTypes';
    const bind = (key, attrs) => h('input', Object.assign({ value: draft[key] || '', oninput: (e) => { draft[key] = e.target.value; } }, attrs));
    const slot = (side, label) => {
      const note = h('small', { class: 'muted' }, hasImage(person.id, draft.id, side) ? 'Đã có ảnh trên hệ thống. Chọn ảnh mới để thay.' : 'Chưa có ảnh');
      const input = h('input', { type: 'file', accept: UI.IMAGE_ACCEPT, hidden: true, 'data-side': side, onchange: async (e) => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        try {
          photos[side] = await UI.readImage(f, MAX_SIDE);
          note.textContent = 'Đã chọn ảnh mới. Bấm "Lưu" để gửi.';
        } catch (err) { toast(err.message, 'bad'); }
      } });
      return h('div.slot', { 'data-side': side }, h('div.slot-main', null, h('strong', null, label), note,
        h('div.slot-actions', null, button('📷 Chụp / chọn ảnh', () => input.click(), '', { 'data-pick': side }), input)));
    };
    const body = h('div.stack', null,
      h('p.muted', null, `${person.name} · ${C.primaryRole(person)}`),
      h('datalist', { id: listId }, types.map((t) => h('option', { value: t }))),
      field('Loại bằng *', bind('type', { id: 'cType', list: listId, placeholder: 'Ví dụ: Bằng thuyền trưởng hạng 3' })),
      field('Số bằng *', bind('number', { id: 'cNumber' })),
      field('Ngày hết hạn', bind('expiry', { id: 'cExpiry', placeholder: 'dd/mm/yyyy' }), 'Gõ theo dạng ngày/tháng/năm'),
      field('Ngày cấp', bind('issued', { id: 'cIssued', placeholder: 'dd/mm/yyyy' })),
      field('Cơ quan cấp', bind('issuer', { id: 'cIssuer' })),
      h('div.images.slots', null, SIDES.map(([k, l]) => slot(k, l))),
      h('p.muted', null, 'Khi lưu, Điều hành, Quản lý và Quản trị sẽ nhận thông báo để đối chiếu.'));
    modal(isNew ? 'Thêm bằng cấp' : 'Cập nhật bằng cấp', body, (close) => [
      button('Huỷ', () => close(), 'ghost'),
      button('Lưu', async () => {
        const type = draft.type.trim();
        const number = draft.number.trim();
        if (!type || !number) return toast('Cần ghi loại bằng và số bằng.', 'warn');
        for (const k of ['expiry', 'issued']) {
          if (draft[k].trim() && !C.toISO(draft[k].trim())) return toast('Ngày chưa đúng dạng. Ví dụ: 31/12/2027.', 'warn');
        }
        const certOut = { id: draft.id, type, number, expiry: draft.expiry.trim(), issued: draft.issued.trim(), issuer: draft.issuer.trim() };
        const same = !isNew && ['type', 'number', 'expiry', 'issued', 'issuer'].every((k) => String((cert0 || {})[k] || '') === certOut[k]);
        try {
          if (!same || isNew) await Store.change({ type: 'cert.save', personId: person.id, cert: certOut });
          for (const [side, img] of Object.entries(photos)) {
            await Store.change({ type: 'image.upload', personId: person.id, certId: certOut.id, side, mimeType: img.mimeType, base64: img.base64, readOCR: false });
          }
          toast(navigator.onLine ? 'Đã lưu. Đang gửi về cho Điều hành…' : 'Đã lưu trên máy, sẽ gửi khi có mạng.', 'ok');
          close();
          App.render();
        } catch (err) { toast(err.message, 'bad'); }
      }, 'primary', { id: 'certSave' }),
    ]);
  }

  const FIELDS = [['phone', 'Điện thoại'], ['address', 'Địa chỉ thường trú'], ['dependents', 'Số người phụ thuộc']];
  const PSTATUS = { pending: ['Chờ xử lý', 'warn'], applied: ['Đã cập nhật', 'ok'], rejected: ['Không áp dụng', 'bad'] };

  /* Nhân viên tàu không tự sửa các thông tin này mà gửi đề xuất cho Điều hành hoặc Quản trị cập nhật. */
  function propose(person) {
    const draft = { phone: person.phone || '', address: person.address || '', dependents: person.dependents || '', note: '' };
    const body = h('div.stack', null,
      h('p.muted', null, `${person.name} · ${C.primaryRole(person)}. Sửa thành thông tin đúng rồi bấm "Gửi đề xuất". Điều hành hoặc Quản trị sẽ kiểm tra rồi cập nhật vào hồ sơ.`),
      field('Điện thoại', h('input', { id: 'pPhone', type: 'tel', value: draft.phone, oninput: (e) => { draft.phone = e.target.value; } })),
      field('Địa chỉ thường trú', h('input', { id: 'pAddress', value: draft.address, oninput: (e) => { draft.address = e.target.value; } })),
      field('Số người phụ thuộc', h('input', { id: 'pDependents', inputmode: 'numeric', value: draft.dependents, oninput: (e) => { draft.dependents = e.target.value; } })),
      field('Ghi chú (nếu có)', h('textarea', { id: 'pNote', rows: 2, placeholder: 'Ví dụ: đổi số điện thoại từ ngày…', oninput: (e) => { draft.note = e.target.value; } })));
    modal('Đề xuất thay đổi thông tin', body, (close) => [
      button('Huỷ', () => close(), 'ghost'),
      button('Gửi đề xuất', async () => {
        const changes = {};
        const preview = [];
        for (const [k, label] of FIELDS) {
          const to = String(draft[k] || '').trim();
          const from = String(person[k] || '');
          if (to !== from) { changes[k] = to; preview.push({ key: k, label, from, to }); }
        }
        if (draft.dependents.trim() && !/^\d{1,2}$/.test(draft.dependents.trim())) return toast('Số người phụ thuộc phải là số.', 'warn');
        if (!preview.length && !draft.note.trim()) return toast('Chưa có thay đổi hoặc ghi chú nào để gửi.', 'warn');
        try {
          await Store.change({ type: 'proposal.save', id: Store.newId('dx'), personId: person.id, changes, note: draft.note.trim(), preview });
          toast(navigator.onLine ? 'Đã gửi đề xuất.' : 'Đã lưu trên máy, sẽ gửi khi có mạng.', 'ok');
          close();
          App.render();
        } catch (err) { toast(err.message, 'bad'); }
      }, 'primary', { id: 'pSend' }),
    ]);
  }

  function proposalList(personId) {
    const list = (S.view.proposals || []).filter((x) => x.personId === personId).slice(0, 3);
    if (!list.length) return null;
    return h('div.prop-mine', null, list.map((x) => h('div.prop-line', { 'data-prop': x.id },
      badge(PSTATUS[x.status][0], PSTATUS[x.status][1]),
      h('small', null, ' ' + (x.changes.map((c) => `${c.label}: ${c.to || '(trống)'}`).join('; ') || x.note) + (x.decisionNote ? ' · ' + x.decisionNote : '')))));
  }

  Views.certs = function (root) {
    const boat = S.view.boats.find((b) => b.id === S.user.boatId);
    const q = search.trim().toLocaleLowerCase('vi');
    const people = C.sortPeople(S.view.crew.filter((p) => p.boatId === S.user.boatId && C.isWorking(p) && (!q || p.name.toLocaleLowerCase('vi').includes(q))), S.view.boats);
    root.append(h('div.hello', null, h('h2', null, 'Bằng cấp thuyền viên' + (boat ? ' · ' + boat.name : '')),
      h('span.muted', null, 'Bằng cấp: bấm "Cập nhật" khi có bằng mới hoặc gia hạn (Điều hành, Quản lý, Quản trị nhận thông báo). Thông tin khác: bấm "Đề xuất sửa thông tin" để Điều hành hoặc Quản trị cập nhật.')));
    root.append(h('div.toolbar', null, h('input', { type: 'search', id: 'certSearch', placeholder: 'Tìm tên…', value: search, 'aria-label': 'Tìm thuyền viên',
      onchange: (e) => { search = e.target.value; App.render(); } }), h('span.grow.total-count', null, `${people.length} người`)));
    if (!people.length) return root.append(h('p.note', null, S.syncing || !S.lastSync ? 'Đang tải dữ liệu…' : 'Không có thuyền viên nào.'));
    for (const p of people) {
      const list = p.certificates || [];
      root.append(h('section.card.cert-person', { 'data-person': p.id },
        h('div.card-head', null, h('h2', null, p.name), h('span.muted', null, C.primaryRole(p))),
        h('div.person-info', null, h('span', null, 'Điện thoại: ', h('strong', null, p.phone || '—')), h('span', null, 'Địa chỉ: ', h('strong', null, p.address || '—')), h('span', null, 'Người phụ thuộc: ', h('strong', null, p.dependents || '0'))),
        proposalList(p.id),
        list.length ? list.map((c) => h('div.cert-row', { 'data-cert': c.id },
          h('div', null, h('strong', null, c.type || 'Bằng'), h('small', null, ` Số ${c.number || '—'} · hạn ${c.expiry || '—'}`)),
          h('div.cert-meta', null, expiryBadge(c),
            SIDES.map(([k, l]) => badge(`${l}: ${queuedImage(p.id, c.id, k) ? 'đang gửi' : hasImage(p.id, c.id, k) ? 'đã có ảnh' : 'chưa có'}`, hasImage(p.id, c.id, k) ? 'ok' : '')),
            queuedCert(p.id, c.id) ? badge('Đang gửi', 'warn') : null,
            button('Cập nhật', () => edit(p, c), '', { 'data-edit': c.id })))) : h('p.muted', null, 'Chưa có bằng nào trong hồ sơ.'),
        h('div.toolbar', null, button('+ Thêm bằng cấp', () => edit(p, null), '', { 'data-add': p.id }), button('✉ Đề xuất sửa thông tin', () => propose(p), '', { 'data-propose': p.id }))));
    }
  };
})();
