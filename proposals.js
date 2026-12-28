/* Điều hành, Quản trị: duyệt đề xuất thay đổi thông tin do nhân viên tàu gửi. Quản lý chỉ xem. */
(function () {
  'use strict';
  const { h, field, button, badge, toast, modal } = UI;
  const S = Store.state;
  const STATUS = { pending: ['Chờ xử lý', 'warn'], applied: ['Đã cập nhật', 'ok'], rejected: ['Không áp dụng', 'bad'] };
  const when = (iso) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  function decide(x, decision) {
    const draft = { note: '' };
    const apply = decision === 'apply';
    modal(apply ? 'Áp dụng đề xuất' : 'Từ chối đề xuất',
      h('div.stack', null,
        h('p', null, apply ? `Cập nhật hồ sơ ${x.personName} theo các thay đổi đã đề xuất?` : `Không áp dụng đề xuất của ${x.by} cho ${x.personName}?`),
        field('Ghi chú trả lời (tuỳ chọn)', h('input', { id: 'dNote', oninput: (e) => { draft.note = e.target.value; } }))),
      (close) => [button('Huỷ', () => close(), 'ghost'), button(apply ? 'Áp dụng' : 'Từ chối', async () => {
        try {
          await Store.change({ type: 'proposal.decide', id: x.id, decision, note: draft.note.trim() });
          close();
          App.render();
        } catch (err) { toast(err.message, 'bad'); }
      }, 'primary', { id: 'dOk' })]);
  }

  function card(x, canDecide) {
    const person = S.view.crew.find((p) => p.id === x.personId);
    return h('section.card.prop-card', { 'data-prop': x.id },
      h('div.card-head', null, h('h2', null, x.personName), h('span.muted', null, `${x.boatName || 'chưa phân tàu'} · gửi bởi ${x.by} · ${when(x.at)}`), badge(STATUS[x.status][0], STATUS[x.status][1])),
      x.changes.length ? h('table.prop-table', null, h('thead', null, h('tr', null, h('th', null, 'Thông tin'), h('th', null, 'Hiện tại trong hồ sơ'), h('th', null, 'Đề xuất'))),
        h('tbody', null, x.changes.map((c) => h('tr', null, h('td', null, c.label), h('td', null, (x.status === 'pending' && person ? person[c.key] : c.from) || '(trống)'), h('td', null, h('strong', null, c.to || '(trống)')))))) : null,
      x.note ? h('p', null, h('em', null, 'Ghi chú: '), x.note) : null,
      x.status !== 'pending' ? h('p.muted', null, `${x.decidedBy} · ${when(x.decidedAt)}${x.decisionNote ? ' · ' + x.decisionNote : ''}`) : null,
      x.status === 'pending' && canDecide ? h('div.toolbar', null, button('Áp dụng vào hồ sơ', () => decide(x, 'apply'), 'primary', { 'data-apply': x.id }), button('Từ chối', () => decide(x, 'reject'), '', { 'data-reject': x.id })) : null);
  }

  Views.proposals = function (root) {
    const canDecide = S.user.role === 'admin' || S.user.role === 'coord';
    const list = S.view.proposals || [];
    const pending = list.filter((x) => x.status === 'pending');
    const done = list.filter((x) => x.status !== 'pending');
    root.append(h('div.hello', null, h('h2', null, 'Đề xuất thay đổi thông tin'),
      h('span.muted', null, 'Nhân viên tàu đề xuất sửa điện thoại, địa chỉ, số người phụ thuộc. Hồ sơ chỉ đổi khi bạn bấm "Áp dụng".')));
    root.append(h('h3', null, `Chờ xử lý (${pending.length})`));
    if (!pending.length) root.append(h('p.note', null, 'Không có đề xuất nào đang chờ.'));
    pending.forEach((x) => root.append(card(x, canDecide)));
    if (done.length) root.append(h('details.prop-done', null, h('summary', null, `Đã xử lý (${done.length})`), done.map((x) => card(x, false))));
  };
})();
