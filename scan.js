/*
 * Đọc ảnh bảng chấm công giấy ngay trên máy, không gửi ảnh đi đâu và không dùng AI bên ngoài.
 * Cách làm: người dùng kéo 4 góc khoanh vùng các ô ngày → máy cắt từng ô → gom các ô giống nhau thành nhóm
 * → người dùng gọi tên mỗi nhóm một lần → máy nhớ các mẫu đã gọi tên (trên máy này) để lần sau tự nhận.
 */
(function () {
  'use strict';

  const hasUI = typeof UI !== 'undefined';
  /* ---------- Phần tính toán (không dính giao diện, dùng được trong kiểm thử) ---------- */
  const P = 40; // mỗi ô được lấy mẫu thành bản 40x40
  const HOG = 128; // 4x4 ô x 8 hướng nét
  const DIM = HOG + 64 + 3; // + mật độ 8x8 + tỉ lệ ngang/dọc, cỡ ngang, cỡ dọc
  const INK_T = 38; // độ tối hơn nền (0..255) để tính là mực
  const EMPTY_RATIO = 0.018; // ô có ít mực hơn mức này là ô trống

  /* Ảnh xám + ảnh "mực": độ tối so với nền xung quanh (hết ảnh hưởng của bóng đổ). */
  function prepare(imageData, cell) {
    const { width: w, height: h, data } = imageData;
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (data[j] * 0.3 + data[j + 1] * 0.59 + data[j + 2] * 0.11) | 0;
    // Nền = trung bình hộp lớn (ảnh tích phân).
    const r = Math.max(6, Math.round(cell * 0.9));
    const W = w + 1;
    const integ = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += g[y * w + x];
        integ[(y + 1) * W + x + 1] = integ[y * W + x + 1] + row;
      }
    }
    const ink = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(w, x + r + 1);
        const sum = integ[y1 * W + x1] - integ[y0 * W + x1] - integ[y1 * W + x0] + integ[y0 * W + x0];
        const mean = sum / ((x1 - x0) * (y1 - y0));
        const d = mean - g[y * w + x];
        ink[y * w + x] = d > 0 ? Math.min(255, d * 1.6) : 0;
      }
    }
    return { w, h, ink };
  }

  const lerp = (a, b, t) => a + (b - a) * t;
  /* Điểm trong tứ giác q=[tl,tr,br,bl] theo toạ độ (fx, fy) từ 0 đến 1. */
  function pointAt4(q, fx, fy) {
    const top = [lerp(q[0][0], q[1][0], fx), lerp(q[0][1], q[1][1], fx)];
    const bot = [lerp(q[3][0], q[2][0], fx), lerp(q[3][1], q[2][1], fx)];
    return [lerp(top[0], bot[0], fy), lerp(top[1], bot[1], fy)];
  }
  /* Hàm đổi toạ độ (fx, fy từ 0 đến 1) sang điểm trên ảnh. 4 góc, hoặc 6 điểm khi ảnh cong (chia đôi vùng ở giữa các cột). */
  function makeMapper(q, cols) {
    if (q.length <= 4) return (fx, fy) => pointAt4(q, fx, fy);
    const s = Math.ceil(cols / 2) / cols;
    const L = [q[0], q[4], q[5], q[3]];
    const R = [q[4], q[1], q[2], q[5]];
    return (fx, fy) => (fx <= s ? pointAt4(L, fx / s, fy) : pointAt4(R, (fx - s) / (1 - s), fy));
  }
  function sample(map, x, y) {
    const { w, h, ink } = map;
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return 0;
    const x0 = x | 0;
    const y0 = y | 0;
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const fx = x - x0;
    const fy = y - y0;
    return (ink[y0 * w + x0] * (1 - fx) + ink[y0 * w + x1] * fx) * (1 - fy) + (ink[y1 * w + x0] * (1 - fx) + ink[y1 * w + x1] * fx) * fy;
  }

  /* Dò từng đường kẻ lần lượt từ đường đầu: đường sau nằm cách đường trước xấp xỉ một bước, tìm chỗ nhiều mực nhất quanh đó. */
  function track(count, scoreAt) {
    const out = [];
    let prev = null;
    let pitch = 1;
    for (let j = 0; j <= count; j++) {
      const pred = prev === null ? 0 : prev + pitch;
      const win = prev === null ? 0.55 : 0.3;
      let bt = 0;
      let bs = -1;
      let sum = 0;
      let n = 0;
      for (let t = -win; t <= win + 1e-9; t += 0.04) {
        const sc = scoreAt(pred + t) * (prev === null ? 1 : 1 - 0.4 * (t / win) * (t / win));
        sum += sc; n++;
        if (sc > bs) { bs = sc; bt = t; }
      }
      const strong = bs > (sum / n) * 1.35;
      const pos = strong ? pred + bt : pred;
      if (strong && prev !== null) pitch = Math.min(1.3, Math.max(0.7, 0.6 * pitch + 0.4 * (pos - prev)));
      out.push(pos);
      prev = pos;
    }
    return out;
  }

  /* Căn lại lưới theo đường kẻ thật trên ảnh (đường dọc in đậm, đường ngang là nét đứt), ở cả nửa trên/dưới và nửa trái/phải
     để theo kịp ảnh chụp nghiêng, cong. Trả về vị trí các đường kẻ dạng tỉ lệ 0..1 ở bốn cạnh. */
  function snapGrid(map, q, rows, cols) {
    const vband = (f0, f1) => {
      const n = Math.max(8, Math.round(rows * 6 * (f1 - f0)));
      return track(cols, (pos) => {
        let s2 = 0;
        for (let i = 0; i < n; i++) { const [x, y] = q(pos / cols, f0 + ((i + 0.5) / n) * (f1 - f0)); s2 += sample(map, x, y); }
        return s2;
      });
    };
    const hband = (f0, f1) => {
      const n = Math.max(8, Math.round(cols * 6 * (f1 - f0)));
      const scoreAt = (pos) => {
        let s2 = 0;
        for (let i = 0; i < n; i++) { const [x, y] = q(f0 + ((i + 0.5) / n) * (f1 - f0), pos / rows); s2 += sample(map, x, y); }
        return s2;
      };
      // Các đường ngang cách đều nhau: tìm vị trí đầu a và bước b cho tổng mực lớn nhất, rồi tinh chỉnh từng đường.
      const cache = new Map();
      const sc = (pos) => { const key = Math.round(pos * 100); if (!cache.has(key)) cache.set(key, scoreAt(key / 100)); return cache.get(key); };
      let best = -1;
      let ba = 0;
      let bb = 1;
      for (let a2 = -0.2; a2 <= 0.2001; a2 += 0.03) {
        for (let b2 = 1; b2 <= 1.0001; b2 += 1) {
          let tot = 0;
          for (let k = 0; k <= rows; k++) tot += sc(a2 + b2 * k);
          if (tot > best) { best = tot; ba = a2; bb = b2; }
        }
      }
      const out = [];
      for (let k = 0; k <= rows; k++) {
        const base = ba + bb * k;
        let bt = 0; let bs2 = -1; let sum = 0; let cnt = 0;
        for (let t = -0.08; t <= 0.0801; t += 0.02) { const v = sc(base + t); sum += v; cnt++; if (v > bs2) { bs2 = v; bt = t; } }
        out.push(base + (bs2 > (sum / cnt) * 1.5 ? bt : 0));
      }
      return out;
    };
    const t1 = vband(0.02, 0.45);
    const t2 = vband(0.55, 0.98);
    const l1 = hband(0.02, 0.45);
    const l2 = hband(0.55, 0.98);
    const kv = 0.235 / 0.53;
    const Xt = t1.map((m1, j) => (m1 - (t2[j] - m1) * kv) / cols);
    const Xb = t1.map((m1, j) => (t2[j] + (t2[j] - m1) * kv) / cols);
    const Yl = l1.map((m1, k) => (m1 - (l2[k] - m1) * kv) / rows);
    const Yr = l1.map((m1, k) => (l2[k] + (l2[k] - m1) * kv) / rows);
    const mono = (arr, min) => { for (let i = 1; i < arr.length; i++) if (arr[i] < arr[i - 1] + min) arr[i] = arr[i - 1] + min; };
    mono(Xt, 0.2 / cols); mono(Xb, 0.2 / cols); mono(Yl, 0.2 / rows); mono(Yr, 0.2 / rows);
    return { Xt, Xb, Yl, Yr };
  }
  /* Vị trí trong khung của ô (c+u, r+v), theo lưới đã căn. */
  function gridPoint(q, grid, rows, cols, r, c, u, v) {
    if (!grid) return q((c + u) / cols, (r + v) / rows);
    const xt = lerp(grid.Xt[c], grid.Xt[c + 1], u);
    const xb = lerp(grid.Xb[c], grid.Xb[c + 1], u);
    const yl = lerp(grid.Yl[r], grid.Yl[r + 1], v);
    const yr = lerp(grid.Yr[r], grid.Yr[r + 1], v);
    let fy = (r + v) / rows;
    let fx = lerp(xt, xb, fy);
    for (let i = 0; i < 2; i++) { fy = lerp(yl, yr, fx); fx = lerp(xt, xb, fy); }
    return q(fx, fy);
  }

  /* Một ô → { empty, patch (40x40 độ đậm 0..255), vec }. */
  function readCell(map, q, rows, cols, r, c, grid) {
    const patch = new Uint8Array(P * P);
    let count = 0;
    for (let y = 0; y < P; y++) {
      for (let x = 0; x < P; x++) {
        const u = 0.14 + (0.72 * x) / (P - 1);
        const v = 0.14 + (0.7 * y) / (P - 1);
        const [sx, sy] = gridPoint(q, grid, rows, cols, r, c, u, v);
        const val = sample(map, sx, sy);
        patch[y * P + x] = val;
        if (val > INK_T) count++;
      }
    }
    return cellFromPatch(patch, count);
  }

  function cellFromPatch(patch, count) {
    if (count === undefined) { count = 0; for (let i = 0; i < patch.length; i++) if (patch[i] > INK_T) count++; }
    if (count / (P * P) < EMPTY_RATIO) return { empty: true, patch, vec: null };
    // Khung chữ nhật bao quanh mực (bỏ vài điểm lẻ).
    let x0 = P, y0 = P, x1 = -1, y1 = -1;
    const colSum = new Float32Array(P);
    const rowSum = new Float32Array(P);
    for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) if (patch[y * P + x] > INK_T) { colSum[x]++; rowSum[y]++; }
    for (let i = 0; i < P; i++) {
      if (colSum[i] >= 1) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); }
      if (rowSum[i] >= 1) { y0 = Math.min(y0, i); y1 = Math.max(y1, i); }
    }
    const bw = Math.max(4, x1 - x0 + 1);
    const bh = Math.max(4, y1 - y0 + 1);
    // Cắt khung bao quanh mực, thu về 32x32 (mực mềm), làm mờ nhẹ.
    const R = 32;
    const img = new Float32Array(R * R);
    for (let j = 0; j < R; j++) {
      for (let i = 0; i < R; i++) {
        const sx0 = x0 + (bw * i) / R;
        const sx1 = x0 + (bw * (i + 1)) / R;
        const sy0 = y0 + (bh * j) / R;
        const sy1 = y0 + (bh * (j + 1)) / R;
        let sum = 0;
        let n = 0;
        for (let y = Math.floor(sy0); y < Math.max(Math.floor(sy0) + 1, Math.ceil(sy1)); y++) {
          for (let x = Math.floor(sx0); x < Math.max(Math.floor(sx0) + 1, Math.ceil(sx1)); x++) {
            if (x >= 0 && x < P && y >= 0 && y < P) { sum += Math.min(1, patch[y * P + x] / 120); n++; }
          }
        }
        img[j * R + i] = n ? sum / n : 0;
      }
    }
    const blur = new Float32Array(R * R);
    for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
      let sum = 0; let wt = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx; const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= R || yy >= R) continue;
        const w = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
        sum += img[yy * R + xx] * w; wt += w;
      }
      blur[y * R + x] = sum / wt;
    }
    // Hướng nét (HOG): 4x4 ô, mỗi ô 8 hướng.
    const vec = new Float32Array(DIM);
    for (let y = 1; y < R - 1; y++) {
      for (let x = 1; x < R - 1; x++) {
        const gx = blur[y * R + x + 1] - blur[y * R + x - 1];
        const gy = blur[(y + 1) * R + x] - blur[(y - 1) * R + x];
        const mag = Math.hypot(gx, gy);
        if (mag < 1e-4) continue;
        let ang = Math.atan2(gy, gx);
        if (ang < 0) ang += Math.PI;
        const bin = Math.min(7, Math.floor((ang / Math.PI) * 8));
        vec[((y >> 3) * 4 + (x >> 3)) * 8 + bin] += mag;
      }
    }
    // Mật độ mực thô 8x8.
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      let sum = 0;
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) sum += blur[(j * 4 + dy) * R + i * 4 + dx];
      vec[HOG + j * 8 + i] = sum / 16;
    }
    // Chuẩn hoá từng phần để cùng thang đo.
    let n1 = 0; for (let i = 0; i < HOG; i++) n1 += vec[i] * vec[i];
    n1 = Math.sqrt(n1) || 1;
    for (let i = 0; i < HOG; i++) vec[i] /= n1;
    vec[HOG + 64] = Math.min(2, bw / bh) / 2;
    vec[HOG + 65] = bw / P;
    vec[HOG + 66] = bh / P;
    return { empty: false, patch, vec };
  }

  function dist(a, b) {
    let h = 0;
    for (let i = 0; i < HOG; i++) { const d = a[i] - b[i]; h += d * d; }
    let m = 0;
    for (let i = HOG; i < HOG + 64; i++) { const d = a[i] - b[i]; m += d * d; }
    let e = 0;
    for (let i = HOG + 64; i < DIM; i++) { const d = a[i] - b[i]; e += d * d; }
    return Math.sqrt(h * 1.6 + m * 14 + e * 3);
  }


  /* ---------- Học từ các ô đã gọi tên (k láng giềng gần nhất) ---------- */
  const ABS_T = 14; // xa hơn mức này thì không chắc
  const RATIO_T = 1.1; // mẫu khác nhãn gần nhất phải xa hơn mẫu cùng nhãn ít nhất chừng này lần
  /* samples: [{label, vec}]. Trả về {label, d, conf} hoặc null nếu chưa có mẫu nào. */
  function predict(vec, samples) {
    if (!samples.length) return null;
    const near = samples.map((m) => ({ d: dist(vec, m.vec), label: m.label })).sort((a, b) => a.d - b.d);
    const best = near[0];
    const other = near.find((x) => x.label !== best.label);
    const votes = {};
    for (const x of near.slice(0, 3)) votes[x.label] = (votes[x.label] || 0) + 1;
    const top = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
    return { label: best.label, d: best.d, conf: best.d < ABS_T && (!other || other.d > best.d * RATIO_T) && top === best.label };
  }
  /* Chọn các ô cần hỏi người dùng: những ô máy chưa chắc, chọn cách xa nhau để mỗi ô học được nhiều nhất. */
  function nextBatch(unsure, samples, n) {
    const pool = unsure.slice();
    const chosen = [];
    while (chosen.length < n && pool.length) {
      let bi = 0;
      let bd = -1;
      pool.forEach((it, i) => {
        let m = Infinity;
        for (const x of samples) m = Math.min(m, dist(it.vec, x.vec));
        for (const x of chosen) m = Math.min(m, dist(it.vec, x.vec));
        if (m === Infinity) m = 1000 - i; // chưa có gì: lấy theo thứ tự
        if (m > bd) { bd = m; bi = i; }
      });
      chosen.push(pool.splice(bi, 1)[0]);
    }
    return chosen;
  }

  /* ---------- Bộ nhớ mẫu (trên máy này) ---------- */
  const MODEL_KEY = 'bn.scanModel.v2';
  const MODEL_MAX = 3000;
  const enc = (vec) => { let s2 = ''; for (let i = 0; i < DIM; i++) s2 += String.fromCharCode(Math.max(0, Math.min(255, Math.round(vec[i] * 200)))); return btoa(s2); };
  const dec = (s2) => { const raw = atob(s2); const v = new Float32Array(DIM); for (let i = 0; i < DIM; i++) v[i] = raw.charCodeAt(i) / 200; return v; };
  function loadModel() {
    try { return JSON.parse(localStorage.getItem(MODEL_KEY) || '[]').map((m) => ({ label: m.l, vec: dec(m.v) })); } catch (e) { return []; }
  }
  function saveModel(model) {
    try { localStorage.setItem(MODEL_KEY, JSON.stringify(model.slice(-MODEL_MAX).map((m) => ({ l: m.label, v: enc(m.vec) })))); return true; } catch (e) { return false; }
  }
  function forgetModel() { try { localStorage.removeItem(MODEL_KEY); } catch (e) { /* bỏ qua */ } }
  /* Thêm mẫu đã gọi tên; mẫu gần như trùng một mẫu cùng nhãn thì bỏ để bộ nhớ không phình ra. */
  function learn(model, samples) {
    for (const s2 of samples) if (!model.some((m) => m.label === s2.label && dist(m.vec, s2.vec) < 2)) model.push(s2);
    return model;
  }

  /* Đọc cả vùng: mảng 2 chiều ô [r][c] có {empty, patch, vec}. */
  function readGrid(imageData, quad, rows, cols) {
    const mq = makeMapper(quad, cols);
    const pa = mq(0, 0.5);
    const pb = mq(1, 0.5);
    const map = prepare(imageData, Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) / cols);
    const grid = snapGrid(map, mq, rows, cols);
    const out = [];
    for (let r = 0; r < rows; r++) {
      const line = [];
      for (let c = 0; c < cols; c++) line.push(readCell(map, mq, rows, cols, r, c, grid));
      out.push(line);
    }
    out.grid = grid;
    return out;
  }

  const Scan = { P, DIM, prepare, pointAt: pointAt4, makeMapper, snapGrid, readCell, readGrid, dist, predict, nextBatch, loadModel, saveModel, forgetModel, learn, ABS_T };
  if (typeof self !== 'undefined') self.Scan = Scan;
  if (typeof module !== 'undefined') module.exports = Scan;
  if (hasUI) Scan.open = (opts) => openUI(opts);

  /* ---------- Giao diện ---------- */
  function openUI(opts) {
    const { h, select, button, toast, modal } = UI;
    const codes = opts.codes; // [[mã, ký hiệu trên giấy, tên]]
    const UNK = '-';
    const st = { rows: Math.max(1, opts.rowCount || 8), cols: 31, zoom: 1, quad: null };
    let img = null;
    let imageData = null;
    let closeFn = () => {};
    const body = h('div.stack', { id: 'scanBody' });
    const kindOf = (code) => (code === UNK ? 'unk' : Views.attendance && Views.attendance.kind ? Views.attendance.kind(code) : '');
    const paperOf = (code) => (codes.find((x) => x[0] === code) || [code, code])[1];
    const thumb = (cell, size) => {
      const cv = h('canvas.scan-thumb', { width: P, height: P });
      cv.style.width = cv.style.height = (size || 56) + 'px';
      const g = cv.getContext('2d');
      const im = g.createImageData(P, P);
      for (let i = 0; i < P * P; i++) { const v = 255 - Math.min(255, cell.patch[i] * 2); im.data[i * 4] = v; im.data[i * 4 + 1] = v; im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
      g.putImageData(im, 0, 0);
      return cv;
    };

    /* ----- Bước 1: khoanh vùng ----- */
    function stepRegion() {
      const model = loadModel();
      const wrap = h('div.scan-stage', { id: "scanStage" });
      const cvs = h('canvas', { id: 'scanCanvas' });
      wrap.append(cvs);
      const fit = () => Math.min(1100, Math.max(560, window.innerWidth * 0.86));
      const dims = () => { const w = Math.round(fit() * st.zoom); return { w, h: Math.round((w * img.naturalHeight) / img.naturalWidth) }; };
      const toImg = (x, y) => [(x * img.naturalWidth) / cvs.width, (y * img.naturalHeight) / cvs.height];
      const toCv = (p) => [(p[0] * cvs.width) / img.naturalWidth, (p[1] * cvs.height) / img.naturalHeight];
      const draw = () => {
        const d = dims();
        cvs.width = d.w; cvs.height = d.h;
        const g = cvs.getContext('2d');
        g.drawImage(img, 0, 0, d.w, d.h);
        const q = st.quad.map(toCv);
        const mq = makeMapper(q, st.cols);
        g.lineWidth = 1;
        g.strokeStyle = 'rgba(224,168,0,.85)';
        g.beginPath();
        for (let c = 0; c <= st.cols; c++) { const a = mq(c / st.cols, 0); const b = mq(c / st.cols, 1); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
        for (let r = 0; r <= st.rows; r++) { const a = mq(0, r / st.rows); const b = mq(1, r / st.rows); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
        g.stroke();
        g.lineWidth = 2.5; g.strokeStyle = '#c8102e';
        const ring = q.length > 4 ? [q[0], q[4], q[1], q[2], q[5], q[3]] : q;
        g.beginPath(); ring.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.stroke();
        const names = ['Ô ngày 1 của người đầu tiên', 'Ô ngày 31 của người đầu tiên', 'Ô ngày 31 của người cuối', 'Ô ngày 1 của người cuối', 'Đường kẻ giữa ngày 16 | 17 (trên)', 'Đường kẻ giữa ngày 16 | 17 (dưới)'];
        q.forEach((p, i) => {
          g.fillStyle = '#c8102e'; g.beginPath(); g.arc(p[0], p[1], 9, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#fff'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.fillText(String(i + 1), p[0], p[1] + 4);
          g.textAlign = i === 0 || i === 3 ? 'left' : i >= 4 ? 'center' : 'right';
          g.fillStyle = '#c8102e'; g.font = '12px sans-serif';
          g.fillText(names[i], p[0] + (i === 0 || i === 3 ? 14 : i >= 4 ? 0 : -14), p[1] + (i < 2 || i === 4 ? -14 : 22));
        });
      };
      let drag = -1;
      const pos = (e) => { const r = cvs.getBoundingClientRect(); return [((e.clientX - r.left) * cvs.width) / r.width, ((e.clientY - r.top) * cvs.height) / r.height]; };
      cvs.addEventListener('pointerdown', (e) => {
        const [x, y] = pos(e);
        const q = st.quad.map(toCv);
        let best = -1; let bd = 26;
        q.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = i; } });
        if (best >= 0) { drag = best; cvs.setPointerCapture(e.pointerId); e.preventDefault(); }
      });
      cvs.addEventListener('pointermove', (e) => { if (drag < 0) return; const [x, y] = pos(e); st.quad[drag] = toImg(x, y); draw(); });
      const end = () => { drag = -1; };
      cvs.addEventListener('pointerup', end);
      cvs.addEventListener('pointercancel', end);
      const rowsIn = h('input', { id: 'scanRows', type: 'number', min: '1', max: '40', value: String(st.rows), onchange: (e) => { st.rows = Math.max(1, Math.min(40, Number(e.target.value) || 1)); draw(); } });
      const colsIn = h('input', { id: 'scanCols', type: 'number', min: '28', max: '31', value: String(st.cols), onchange: (e) => { st.cols = Math.max(28, Math.min(31, Number(e.target.value) || 31)); draw(); } });
      const splitIn = h('input', { id: 'scanSplit', type: 'checkbox', checked: st.quad.length > 4, onchange: (e) => {
        if (e.target.checked) {
          const q = st.quad;
          st.quad = [q[0], q[1], q[2], q[3], [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2], [(q[3][0] + q[2][0]) / 2, (q[3][1] + q[2][1]) / 2]];
        } else st.quad = st.quad.slice(0, 4);
        draw();
      } });
      const go = button('Đọc các ô →', () => { try { readAll(); } catch (err) { toast(err.message, 'bad'); } }, 'primary', { id: 'scanGo' });
      body.replaceChildren(
        h('p.muted', null, 'Kéo 4 chấm đỏ về đúng 4 góc của vùng các ô ngày: góc 1 là góc trên-trái của ô ngày 1 người đầu tiên, góc 3 là góc dưới-phải của ô ngày cuối người cuối cùng. Lưới vàng phải trùng với các ô trên giấy. Máy tự căn lại theo đường kẻ nên chỉ cần gần đúng.'),
        h('div.toolbar', null, h('label', null, 'Số dòng người: ', rowsIn), h('label', null, ' Số cột ngày: ', colsIn), h('label', { title: 'Ảnh chụp cong hoặc lệch xa: thêm 2 chấm giữa để khoanh từng nửa' }, splitIn, ' Ảnh cong: chia đôi vùng'),
          button('−', () => { st.zoom = Math.max(0.6, st.zoom / 1.3); draw(); }, '', { 'aria-label': 'Thu nhỏ' }), button('+', () => { st.zoom = Math.min(3, st.zoom * 1.3); draw(); }, '', { 'aria-label': 'Phóng to' }), go),
        wrap,
        h('p.muted', { id: 'scanModelNote' }, model.length ? `Máy đã nhớ ${model.length} ký hiệu bạn từng gọi tên trên máy này.` : 'Máy chưa nhớ ký hiệu nào: lần đầu bạn sẽ gọi tên một số ô để máy học.'),
        model.length ? button('Xoá hết ký hiệu máy đã nhớ', () => { forgetModel(); stepRegion(); }, 'ghost', { id: 'scanForget' }) : null);
      draw();
    }

    /* ----- Đọc ô và dạy máy ----- */
    let items = []; // mọi ô có chữ
    let samples = []; // mẫu đã gọi tên (bộ nhớ cũ + lượt này)
    let batch = [];
    const taught = [];

    function readAll() {
      const cv = document.createElement('canvas');
      cv.width = img.naturalWidth; cv.height = img.naturalHeight;
      const g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      imageData = g.getImageData(0, 0, cv.width, cv.height);
      const grid = readGrid(imageData, st.quad, st.rows, st.cols);
      st.grid = grid;
      items = [];
      grid.forEach((line, r) => line.forEach((cell, c) => { if (!cell.empty) items.push({ r, c, cell, vec: cell.vec, label: null }); }));
      if (!items.length) throw new Error('Không thấy chữ nào trong vùng đã khoanh. Kiểm tra lại 4 góc.');
      samples = loadModel();
      taught.length = 0;
      stepTeach();
    }
    const unsure = () => items.filter((it) => !it.label).filter((it) => { const p = predict(it.vec, samples); it.guess = p; return !p || !p.conf; });
    const quickCodes = () => {
      const count = {};
      for (const m of samples) count[m.label] = (count[m.label] || 0) + 1;
      const base = ['NĐ', 'X', 'P', 'LĐ', 'Sc', 'BA'];
      return base.concat(Object.keys(count).filter((k) => !base.includes(k) && k !== UNK).sort((a, b) => count[b] - count[a])).slice(0, 7);
    };

    function stepTeach() {
      const need = unsure();
      if (!need.length) return stepReview();
      batch = nextBatch(need, samples, 12);
      const label = new Map();
      const total = items.length;
      const sure = total - need.length;
      const tiles = batch.map((it, i) => {
        const guess = it.guess && it.guess.label;
        const mark = h('b.scan-mark', { 'data-mark': String(i) }, '');
        const setL = (code) => { label.set(it, code); mark.textContent = code === UNK ? 'Không rõ' : code; tile.classList.toggle('done', true); };
        const quick = quickCodes().map((code) => button(paperOf(code), () => setL(code), guess === code ? 'primary' : '', { 'data-teach': `${i}|${code}`, title: (codes.find((x) => x[0] === code) || [])[2] || code }));
        const more = select({ 'aria-label': 'Ký hiệu khác', 'data-teach-more': String(i) }, [['', '⋯ khác'], ...codes.filter((x) => !quickCodes().includes(x[0])).map((x) => [x[0], x[1] + ' · ' + x[2]]), [UNK, 'Không rõ / bỏ qua']], '');
        more.addEventListener('change', () => { if (more.value) setL(more.value); });
        const tile = h('div.scan-tile', { 'data-scan-tile': String(i), 'data-cell': it.r + '|' + it.c }, thumb(it.cell, 64), mark, h('div.scan-quick', null, ...quick, button('?', () => setL(UNK), '', { 'data-teach': `${i}|-`, title: 'Không rõ, bỏ qua' }), more));
        return tile;
      });
      const next = button('Học và tiếp tục →', () => {
        let n = 0;
        for (const [it, code] of label) { it.label = code; n++; if (code !== UNK) taught.push({ label: code, vec: it.vec }); }
        if (!n) return toast('Hãy gọi tên ít nhất một ô.', 'warn');
        samples = samples.concat([...label].filter(([, code]) => code !== UNK).map(([it, code]) => ({ label: code, vec: it.vec })));
        stepTeach();
      }, 'primary', { id: 'scanNext' });
      body.replaceChildren(
        h('p', { id: 'scanProgress' }, h('strong', null, `Máy đã chắc ${sure}/${total} ô có chữ.`), ` Còn ${need.length} ô chưa chắc. Gọi tên các ô dưới đây (nút sáng là máy đoán), càng gọi nhiều, máy càng nhận ra nhiều ô còn lại.`),
        h('div.scan-tiles', { id: 'scanTiles' }, tiles),
        h('div.toolbar', null, next,
          button('Để máy đoán phần còn lại', () => { for (const it of need) if (!it.label) it.label = it.guess ? it.guess.label : UNK; stepReview(); }, '', { id: 'scanSkip', title: 'Các ô máy không chắc sẽ được điền theo dự đoán, bạn soát lại ở bước sau' }),
          button('← Khoanh lại vùng', () => stepRegion(), 'ghost', { id: 'scanBack' })));
    }

    /* ----- Soát lại và ghép người ----- */
    function stepReview() {
      for (const it of items) if (!it.label) { const p = predict(it.vec, samples); it.label = p ? p.label : UNK; it.auto = true; }
      const people = opts.people;
      const map = new Map(); // dòng trên giấy -> id người
      for (let r = 0; r < st.rows; r++) map.set(r, people[r] ? people[r].id : '');
      const use = new Map();
      const rowItems = (r) => items.filter((it) => it.r === r);
      const draw = () => {
        const pick = (r) => {
          const sel = select({ 'data-person-for': String(r), 'aria-label': 'Người của dòng này' }, [['', '— không điền —'], ...people.map((p) => [p.id, p.name])], map.get(r));
          sel.addEventListener('change', () => { map.set(r, sel.value); use.set(r, !!sel.value); draw(); });
          return sel;
        };
        const nameCrop = (r) => {
          const mq = makeMapper(st.quad, st.cols);
          const L = mq(0, (r + 0.5) / st.rows);
          const R = mq(1, (r + 0.5) / st.rows);
          const cw = Math.hypot(R[0] - L[0], R[1] - L[1]) / st.cols;
          const T = mq(0, r / st.rows);
          const B = mq(0, (r + 1) / st.rows);
          const chh = Math.hypot(B[0] - T[0], B[1] - T[1]);
          const sx = Math.max(0, L[0] - 8.5 * cw); const sy = Math.max(0, L[1] - chh * 0.65);
          const sw = Math.min(img.naturalWidth - sx, 9.6 * cw); const sh = Math.min(img.naturalHeight - sy, chh * 1.3);
          const cv = h('canvas.scan-name', { width: Math.round(sw / 2), height: Math.round(sh / 2) });
          cv.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
          return cv;
        };
        const table = h('table.prop-table', { id: 'scanPeople' }, h('thead', null, h('tr', null, h('th', null, 'Điền'), h('th', null, 'Dòng trên giấy'), h('th', null, 'Người trong bảng'), h('th', null, 'Đọc được'))),
          h('tbody', null, Array.from({ length: st.rows }, (_, r) => {
            const its = rowItems(r);
            const codesOfRow = its.map((it) => it.label).filter((c) => c !== UNK);
            const work = Core.attTotals(codesOfRow).work;
            const unk = its.filter((it) => it.label === UNK).length;
            const chk = h('input', { type: 'checkbox', 'data-scan-use': String(r), checked: use.has(r) ? use.get(r) : !!map.get(r) && its.length > 0, disabled: !map.get(r), onchange: (e) => use.set(r, e.target.checked) });
            return h('tr', null, h('td', null, chk), h('td', null, nameCrop(r)), h('td', null, pick(r)), h('td', null, `${its.length} ô · ${Core.fmtCong(work)} công${unk ? ' · ' + unk + ' ô không rõ' : ''}`));
          })));
        const byCode = new Map();
        for (const it of items) { if (!byCode.has(it.label)) byCode.set(it.label, []); byCode.get(it.label).push(it); }
        const groups = [...byCode.entries()].sort((a, b) => b[1].length - a[1].length).map(([code, list]) => {
          const sorted = list.slice().sort((a, b) => (a.guess ? 0 : 1) - (b.guess ? 0 : 1) || (b.auto ? 1 : 0) - (a.auto ? 1 : 0));
          const tiles = sorted.slice(0, 60).map((it) => {
            const sel = select({ 'data-relabel': `${it.r}|${it.c}`, 'aria-label': 'Sửa ký hiệu' }, [...codes.map((x) => [x[0], x[1]]), [UNK, 'Không rõ']], it.label);
            sel.addEventListener('change', () => { it.label = sel.value; it.auto = false; taughtFix(it); draw(); });
            return h('div.scan-tile.small', { title: `Dòng ${it.r + 1}, ngày ${it.c + 1}` }, thumb(it.cell, 44), sel);
          });
          return h('details.scan-group', { 'data-group': code, open: code === UNK || list.some((x) => x.auto) }, h('summary', null, h('b.code', { class: kindOf(code) }, code === UNK ? '-' : paperOf(code)), ` ${list.length} ô`),
            h('div.scan-tiles', null, tiles), list.length > 60 ? h('small.muted', null, `Hiện 60/${list.length} ô.`) : null);
        });
        const apply = button('Điền vào bảng', () => {
          const out = [];
          map.forEach((pid, r) => {
            if (!pid || !(use.has(r) ? use.get(r) : rowItems(r).length > 0)) return;
            const codesRow = Array(st.cols).fill('');
            rowItems(r).forEach((it) => { codesRow[it.c] = it.label; });
            out.push({ personId: pid, codes: codesRow });
          });
          // Ghi nhớ các ô đã gọi tên và đã sửa để lần sau máy nhận nhanh hơn.
          const model = loadModel();
          learn(model, taught);
          saveModel(model);
          closeFn();
          opts.onApply(out);
        }, 'primary', { id: 'scanApply' });
        body.replaceChildren(
          h('p.muted', null, 'Chọn đúng người cho từng dòng (mặc định theo thứ tự bảng). Dòng trống thì bỏ tích. Bên dưới là toàn bộ ô theo từng ký hiệu: ô nào sai thì sửa ngay tại ô đó, máy sẽ nhớ cách bạn sửa.'),
          h('div.pe-read-list', null, table), h('h3', null, 'Soát các ô theo ký hiệu'), h('div.scan-groups', { id: 'scanGroups' }, groups),
          h('div.toolbar', null, apply, button('← Gọi tên thêm', () => { for (const it of items) if (it.auto) it.label = null; stepTeach(); }, 'ghost', { id: 'scanMore' })));
      };
      const taughtFix = (it) => { if (it.label !== UNK) taught.push({ label: it.label, vec: it.vec }); };
      draw();
    }

    /* ----- Mở ----- */
    img = new Image();
    img.onload = () => {
      const w = img.naturalWidth; const hh = img.naturalHeight;
      st.quad = [[w * 0.2, hh * 0.27], [w * 0.92, hh * 0.27], [w * 0.92, hh * 0.68], [w * 0.2, hh * 0.68]];
      stepRegion();
    };
    img.src = opts.source;
    modal('Khoanh vùng đọc ảnh bảng giấy', body, (c) => { closeFn = c; return [button('Đóng', () => c(), 'ghost', { id: 'scanClose' })]; }, { wide: true });
  }
})();
