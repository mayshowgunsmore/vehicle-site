/* smooth-drag-sort：直向清單拖 ≡ 排序，浮起來、讓位、滑回空位。不用裝套件。
 * 用法：const s = makeSortable('#list', { handle: '.ds-handle', onSort(order, info) { 存順序 } });
 * 完整說明見同一個 skill 的 SKILL.md。
 */
(function (root) {
  'use strict';
  const DEFAULTS = {
    handle: '.ds-handle', // 每列裡拖拉用的把手（選擇器）
    onSort: null,      // 排好之後呼叫：onSort(新順序的每一列, { item, from, to, by: 'drag' | 'keyboard' })
    onIdle: null,      // 每次拖完或按住取消後呼叫（不管有沒有換順序），可以在這裡補畫拖的時候延後的畫面
    hold: 500,         // 手指要按住幾毫秒才浮起來；滑鼠按下就能拖
    slop: 8,           // 還沒浮起來時手指移動超過幾 px 就當成要捲動，取消
    vibrate: false,    // 浮起來時輕震一下（只有 Android 有用，iPhone 不支援）
    edge: 60,          // 離捲動區上下邊緣幾 px 開始自動捲
    speed: 0.9,        // 最靠邊時每毫秒捲幾 px
    avoid: '',         // 蓋在畫面上的固定列（例如下面的分頁列），自動捲動時先扣掉，選擇器
    keyboard: true,    // 把手可以用上下鍵、Home、End 排序
  };
  const still = () => !!root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scrollable = el => { const o = getComputedStyle(el).overflowY; return /(auto|scroll|overlay)/.test(o) && el.scrollHeight > el.clientHeight; };
  // 清單外面最近一層會捲的地方；都沒有就是整頁
  const scrollerOf = el => { for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) if (scrollable(p)) return p; return null; };

  function makeSortable(list, options) {
    const o = Object.assign({}, DEFAULTS, options);
    let drag = null, press = null;
    const listOf = h => typeof list === 'string' ? h.closest(list) : (list && list.contains(h) ? list : null);
    const handleOf = t => {
      const h = t && t.closest ? t.closest(o.handle) : null; if (!h) return null;
      const ul = listOf(h); if (!ul) return null;
      let li = h; while (li && li.parentElement !== ul) li = li.parentElement;
      return li ? { h, ul, li } : null;
    };
    const idle = () => { if (!drag && !press && o.onIdle) setTimeout(o.onIdle); };
    const getY = s => s ? s.scrollTop : root.scrollY;
    const setY = (s, y) => s ? (s.scrollTop = y) : root.scrollTo({ top: y, behavior: 'instant' });
    // 自動捲動的上下邊緣：捲動區的範圍，再扣掉蓋在上面或下面的固定列
    const edges = s => {
      let top = 0, bot = root.innerHeight;
      if (s) { const r = s.getBoundingClientRect(); top = Math.max(top, r.top); bot = Math.min(bot, r.bottom); }
      if (o.avoid) for (const el of document.querySelectorAll(o.avoid)) {
        if (el.hidden) continue; const r = el.getBoundingClientRect(); if (!r.height) continue;
        if (r.top > root.innerHeight / 2) bot = Math.min(bot, r.top); else if (r.bottom < root.innerHeight / 2) top = Math.max(top, r.bottom);
      }
      return { top, bot };
    };
    const move = d => {
      d.dy = Math.max(d.min, Math.min(d.max, d.cy + getY(d.s) - d.sy - d.y)); d.li.style.translate = `0 ${d.dy}px`;
      const at = d.mid + d.dy; d.to = d.mids.filter(m => m < at).length; // 都用拖之前的位置算，捲動的量已經加進 dy
      d.others.forEach((r, m) => { r.style.translate = m < d.from && m >= d.to ? `0 ${d.step}px` : m >= d.from && m < d.to ? `0 ${-d.step}px` : ''; });
    };
    const tick = t => {
      const d = drag; if (!d || d.done) return;
      // 畫格慢的手機一格最多補 0.1 秒，不會一次跳太遠
      const dt = Math.min(100, t - (d.t || t)); d.t = t; const { top, bot } = edges(d.s);
      const v = d.cy < top + o.edge && d.dy > d.min ? -(top + o.edge - d.cy) : d.cy > bot - o.edge && d.dy < d.max ? d.cy - (bot - o.edge) : 0;
      if (v && dt) { const y0 = getY(d.s); setY(d.s, y0 + Math.sign(v) * Math.max(1, Math.min(o.edge, Math.abs(v)) / o.edge * o.speed * dt)); if (getY(d.s) !== y0) move(d); }
      d.raf = requestAnimationFrame(tick);
    };
    const unpress = () => { if (!press) return; clearTimeout(press.timer); press.li.classList.remove('ds-pressing'); press = null; idle(); };
    function lift(p, touch) {
      const { li, ul, id, y, cy } = p, rows = [...ul.children], others = rows.filter(r => r !== li);
      const box = li.getBoundingClientRect(), lb = ul.getBoundingClientRect(), i = rows.indexOf(li);
      const nb = rows[i + 1] || rows[i - 1], gap = nb ? Math.max(0, nb === rows[i + 1] ? nb.getBoundingClientRect().top - box.bottom : box.top - nb.getBoundingClientRect().bottom) : 0;
      const s = scrollerOf(ul);
      drag = { li, ul, id, y, cy, s, sy: getY(s), dy: 0, from: i, to: i, step: box.height + gap, mid: box.top + box.height / 2,
        min: Math.min(0, lb.top - box.top) - box.height / 2, max: Math.max(0, lb.bottom - box.bottom) + box.height / 2,
        others, mids: others.map(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; }), steps: others.map(r => r.getBoundingClientRect().height + gap) };
      ul.classList.add('ds-sorting'); li.classList.add('ds-lifted');
      if (touch && o.vibrate && navigator.vibrate) try { navigator.vibrate(10); } catch (e) {}
      drag.raf = requestAnimationFrame(tick); if (cy !== y) move(drag);
    }
    function end(e) {
      if (!drag || drag.done || e.pointerId !== drag.id) return;
      const d = drag; d.done = true; cancelAnimationFrame(d.raf);
      if (e.type === 'pointercancel') { d.to = d.from; d.others.forEach(r => r.style.translate = ''); } // 被系統手勢打斷（來電、拉通知欄）就放回原位
      const sum = (a, b) => d.steps.slice(a, b).reduce((x, y) => x + y, 0), y = d.to < d.from ? -sum(d.to, d.from) : sum(d.from, d.to);
      let fired = false;
      const fin = () => {
        if (fired) return; fired = true; drag = null;
        const { li, ul } = d; ul.classList.remove('ds-sorting'); li.classList.remove('ds-lifted', 'ds-drop'); [li, ...d.others].forEach(r => r.style.translate = '');
        if (li.isConnected && d.to !== d.from) {
          ul.insertBefore(li, d.others[d.to] || null);
          if (o.onSort) o.onSort([...ul.children], { item: li, from: d.from, to: d.to, by: 'drag' });
        }
        idle();
      };
      d.li.classList.add('ds-drop'); d.li.style.translate = `0 ${y}px`;
      if (still()) return fin();
      d.li.addEventListener('transitionend', ev => /^(translate|scale)$/.test(ev.propertyName) && fin()); setTimeout(fin, 300);
    }
    const down = e => {
      if (drag || press || e.button > 0) return;
      const t = handleOf(e.target); if (!t) return;
      e.preventDefault(); try { t.h.setPointerCapture(e.pointerId); } catch (err) {}
      const p = { h: t.h, li: t.li, ul: t.ul, id: e.pointerId, x: e.clientX, y: e.clientY, cy: e.clientY };
      if (e.pointerType === 'mouse' || !o.hold) return lift(p, e.pointerType !== 'mouse');
      press = p; t.li.classList.add('ds-pressing');
      p.timer = setTimeout(() => { if (press !== p) return; clearTimeout(p.timer); p.li.classList.remove('ds-pressing'); press = null; if (p.h.isConnected) lift(p, true); else idle(); }, o.hold);
    };
    const mv = e => {
      if (press && e.pointerId === press.id) { press.cy = e.clientY; if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > o.slop) unpress(); }
      if (drag && !drag.done && e.pointerId === drag.id && drag.li.isConnected) { drag.cy = e.clientY; move(drag); }
    };
    const up = e => { if (press && e.pointerId === press.id) unpress(); end(e); };
    const menu = e => { if (handleOf(e.target)) e.preventDefault(); }; // 長按把手不跳複製、選字的選單
    const key = e => {
      if (!o.keyboard || drag || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = handleOf(e.target); if (!t || e.target !== t.h) return;
      const rows = [...t.ul.children], i = rows.indexOf(t.li);
      const j = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: rows.length - 1 }[e.key]; if (j == null) return;
      e.preventDefault(); if (j < 0 || j >= rows.length || j === i) return;
      t.ul.insertBefore(t.li, j > i ? rows[j].nextSibling : rows[j]); t.h.focus();
      if (o.onSort) o.onSort([...t.ul.children], { item: t.li, from: i, to: j, by: 'keyboard' });
    };
    const on = [['pointerdown', down], ['pointermove', mv], ['pointerup', up], ['pointercancel', up], ['contextmenu', menu], ['keydown', key]];
    on.forEach(([n, f]) => document.addEventListener(n, f));
    return {
      busy: () => !!(drag || press),  // 拖拉或按住中：這時候不要重畫清單，等 onIdle 再畫
      destroy() { on.forEach(([n, f]) => document.removeEventListener(n, f)); if (press) unpress(); },
    };
  }
  root.makeSortable = makeSortable;
  if (typeof module === 'object' && module.exports) module.exports = makeSortable;
})(typeof window !== 'undefined' ? window : globalThis);
