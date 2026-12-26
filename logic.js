/* 計算邏輯：日期、花費、油耗、提醒。不碰畫面，tests/ 直接用 Node 測。 */
(function (root) {
  'use strict';

  /* ---------- 選項 ---------- */
  const TYPES = {
    fuel: '加油', service: '保養維修', insurance: '保險', tax: '稅費', other: '其他'
  };
  const POWER = { gas: '汽油', hybrid: '油電', diesel: '柴油', ev: '電動' };
  const KIND = { moto: '機車', car: '汽車' };
  const TAXES = { plate: '使用牌照稅', road: '公路養管費（原汽燃費）', etc: '其他稅費' };
  const INS = ['強制險', '第三人責任險', '車體險', '竊盜險', '駕駛人傷害險', '乘客險', '道路救援', '其他'];
  const OTHERS = ['驗車', '機車排氣定檢', '停車', '過路費', '罰單', '洗車', '配件', '其他'];
  const GRADES = { fuel: ['92', '95', '98', '柴油'], ev: ['家用充電', '快充', '慢充', '換電', '電池月租'] };
  const WARN_BEFORE = { insurance: 45, tax: 31, service: 30 };
  const EV_FREE_UNTIL = 2030; // 電動車免牌照稅、免公路養管費到 2030-12-31

  /* ---------- 日期（一律用當地日期字串 YYYY-MM-DD） ---------- */
  const pad = n => String(n).padStart(2, '0');
  const isDate = s => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const parts = s => s.split('-').map(Number);
  const fmt = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  const addDays = (s, n) => { const [y, m, d] = parts(s); return fmt(new Date(Date.UTC(y, m - 1, d + n))); };
  /* 加月份；遇到 31 日不存在的月份就停在月底 */
  const addMonths = (s, n) => {
    const [y, m, d] = parts(s);
    const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
    return fmt(new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))));
  };
  const monthStart = s => s.slice(0, 7) + '-01';
  const monthEnd = s => addDays(addMonths(monthStart(s), 1), -1);
  const diffDays = (a, b) => { const p = parts(a), q = parts(b); return Math.round((Date.UTC(q[0], q[1] - 1, q[2]) - Date.UTC(p[0], p[1] - 1, p[2])) / 864e5); };

  /* ---------- 車輛 ---------- */
  const isEv = v => v.power === 'ev';
  const isHeavy = v => v.kind === 'moto' && !isEv(v) && +v.cc > 250;
  const unit = v => isEv(v) ? '度' : '公升';
  const fuelName = v => isEv(v) ? '充電' : '加油';
  /* 台灣號牌底色：50cc 以下綠牌、251–549 黃牌、550 以上紅牌，其餘白牌 */
  const plateStyle = v => {
    if (isEv(v)) return 'ev';
    if (v.kind === 'moto' && +v.cc > 0) {
      if (+v.cc <= 50) return 'green';
      if (+v.cc >= 550) return 'red';
      if (+v.cc > 250) return 'yellow';
    }
    return 'white';
  };
  /* 內建追蹤項目：[項目, 公里, 月]。只是常見參考值，車主可改；0 是不看那一項，兩個都 0 就只顯示用了多久 */
  const PRESET = {
    car: [['機油', 5000, 6], ['機油濾芯', 5000, 6], ['空氣濾芯', 20000, 12], ['冷氣濾網', 15000, 12], ['火星塞', 30000, 0], ['變速箱油', 40000, 24], ['煞車皮', 40000, 0], ['煞車油', 40000, 24], ['輪胎', 50000, 60], ['輪胎換位', 10000, 12], ['四輪定位', 20000, 12], ['電瓶', 0, 36], ['冷卻液', 40000, 24], ['雨刷', 0, 12]],
    evCar: [['輪胎', 40000, 60], ['輪胎換位', 10000, 12], ['四輪定位', 20000, 12], ['煞車皮', 60000, 0], ['煞車油', 0, 24], ['冷氣濾網', 20000, 12], ['冷卻液', 80000, 48], ['電瓶', 0, 36], ['雨刷', 0, 12]],
    moto: [['機油', 1000, 3], ['機油濾芯', 5000, 12], ['齒輪油', 3000, 6], ['空氣濾芯', 5000, 0], ['火星塞', 8000, 0], ['傳動皮帶', 15000, 0], ['普利珠', 15000, 0], ['鏈條', 20000, 0], ['煞車皮', 10000, 0], ['煞車油', 20000, 24], ['輪胎', 12000, 36], ['電瓶', 0, 24], ['冷卻液', 15000, 12], ['燈泡', 0, 0]],
    bigMoto: [['機油', 3000, 6], ['機油濾芯', 6000, 12], ['齒輪油', 6000, 12], ['空氣濾芯', 10000, 0], ['火星塞', 12000, 0], ['傳動皮帶', 20000, 0], ['普利珠', 20000, 0], ['鏈條', 20000, 0], ['煞車皮', 12000, 0], ['煞車油', 20000, 24], ['輪胎', 12000, 36], ['電瓶', 0, 24], ['冷卻液', 20000, 24], ['燈泡', 0, 0]],
    evMoto: [['齒輪油', 10000, 12], ['煞車皮', 10000, 0], ['煞車油', 0, 24], ['輪胎', 15000, 36], ['電瓶', 0, 24], ['燈泡', 0, 0]]
  };
  const CUSTOM_MAX = 5; // v2 舊版每輛車的自訂追蹤項目上限；v3.0 起只用來寫給舊版看的 plans
  const ITEM_MAX = 100; // v3.0：每輛車最多幾個保養項目（不追蹤的也算）
  const CAR_MAX = 20; // 每個人最多幾輛車（停用的也算，刪除才空出名額）
  const REC_WARN = 3000; // 紀錄到這麼多筆時提醒匯出備份
  const cycle = p => ({ item: p.item, km: +p.km || 0, months: +p.months || 0 });
  const presetPlans = v => PRESET[isEv(v) ? (v.kind === 'moto' ? 'evMoto' : 'evCar') : v.kind !== 'moto' ? 'car' : +v.cc > 150 ? 'bigMoto' : 'moto']
    .filter(p => !(v.power === 'diesel' && p[0] === '火星塞')).map(([item, km, months]) => ({ item, km, months }));
  /* v2 舊格式（只有 plans）：內建的一定都在（車主改過的用車主的），後面接自訂追蹤項目 */
  const oldCustoms = v => { const base = presetPlans(v).map(p => p.item); return (v.plans || []).filter(p => p.item && !base.includes(p.item)).map(cycle); };
  const oldPlans = v => [...presetPlans(v).map(p => cycle((v.plans || []).find(q => q.item === p.item) || p)), ...oldCustoms(v)];
  /* v3.0：車輛的保養項目 list=[{item, km, months, on}]，照這個順序；on＝要追蹤提醒。
     還沒有 list 的舊車，照舊格式補成完整清單（存車時才寫進去） */
  const entry = p => ({ item: String(p.item || '').trim(), km: Math.max(0, +p.km || 0), months: Math.max(0, Math.round(+p.months || 0)), on: p.on !== false });
  const listOf = v => Array.isArray(v.list) ? v.list.map(entry).filter((p, i, a) => p.item && a.findIndex(q => q.item === p.item) === i) : oldPlans(v).map(entry);
  /* 要追蹤的項目（提醒和車輛頁用） */
  const plansOf = v => listOf(v).filter(p => p.on).map(cycle);
  /* 保養維修選單裡的全部項目（不追蹤的也能選，只是不提醒） */
  const serviceItems = v => listOf(v).map(p => p.item);
  /* 這個車種的預設項目，這輛車還沒有的（換車種後補上用） */
  const missingPresets = (v, list) => { const has = new Set((list || listOf(v)).map(p => p.item)); return presetPlans(v).filter(p => !has.has(p.item)).map(entry); };
  /* 寫給還沒更新的舊版看的 plans：刪掉或不追蹤的內建項目週期寫 0（舊版就不會提醒），自訂的只放前 5 個要追蹤的 */
  const legacyPlans = v => {
    const list = listOf(v), base = presetPlans(v), find = k => list.find(p => p.item === k);
    return [...base.map(b => { const p = find(b.item); return p && p.on ? cycle(p) : { item: b.item, km: 0, months: 0 }; }),
      ...list.filter(p => p.on && !base.some(b => b.item === p.item)).slice(0, CUSTOM_MAX).map(cycle)];
  };
  /* 存車時用：新的 list 和舊版用的 plans 一起寫 */
  const withList = (v, list) => { const o = { ...v, list: list.map(entry) }; o.plans = legacyPlans(o); return o; };
  /* 相容 v2：不在內建清單裡的追蹤項目 */
  const customsOf = v => { const base = presetPlans(v).map(p => p.item); return plansOf(v).filter(p => !base.includes(p.item)); };

  /* ---------- 紀錄 ---------- */
  const num = x => (x === '' || x == null || isNaN(+x)) ? null : +x;
  const byDate = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (num(a.odo) ?? 0) - (num(b.odo) ?? 0) || (a.created || 0) - (b.created || 0);
  const counts = r => r.type !== 'tax' || r.paid !== false; // 還沒繳的稅費不算花費
  const cost = r => counts(r) ? (num(r.amount) || 0) : 0;
  const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
  const odoNow = (v, recs) => recs.reduce((m, r) => r.vid === v.id && num(r.odo) != null ? Math.max(m, +r.odo) : m, num(v.odo0) || 0);
  /* 里程有沒有和前後紀錄矛盾；回傳提示文字或 null */
  const odoCheck = (rec, recs) => {
    const o = num(rec.odo);
    if (o == null || !isDate(rec.date)) return null;
    const same = recs.filter(r => r.vid === rec.vid && r.id !== rec.id && num(r.odo) != null);
    const prev = same.filter(r => r.date < rec.date && +r.odo > o).sort(byDate).pop();
    if (prev) return `比 ${prev.date} 記的 ${(+prev.odo).toLocaleString()} 公里還少`;
    const next = same.filter(r => r.date > rec.date && +r.odo < o).sort(byDate)[0];
    if (next) return `比 ${next.date} 記的 ${(+next.odo).toLocaleString()} 公里還多`;
    return null;
  };

  /* 保養明細：一筆保養有很多項 lines=[{item, amount, note, custom}]。
     custom 是自訂項目，工資和自訂項目都不追蹤更換週期。items 只留項目名稱，給列表和搜尋用。 */
  const LABOR = '工資';
  const cleanLine = l => ({ item: String(l.item || '').trim(), amount: num(l.amount), note: String(l.note || '').trim(), ...(l.custom ? { custom: true } : {}) });
  /* 沒有明細的舊格式（items＋labor）轉成明細；只有一項時金額才拆得出來 */
  const linesOf = (r, v) => {
    if (r.lines) return r.lines.map(cleanLine);
    const known = v ? serviceItems(v) : null, labor = num(r.labor), names = (r.items || []).filter(k => k !== LABOR || labor == null);
    const rest = num(r.amount) == null ? null : +r.amount - (labor || 0);
    const out = names.map(item => cleanLine({ item, amount: names.length === 1 && rest >= 0 ? rest : null, custom: known && item !== LABOR && !known.includes(item) }));
    return labor == null ? out : [...out, cleanLine({ item: LABOR, amount: labor })];
  };
  const itemsOf = lines => { const a = [...new Set(lines.map(l => l.item).filter(k => k !== LABOR))]; return a.length ? a : lines.length ? [LABOR] : []; };
  const tracked = r => r.lines ? r.lines.filter(l => !l.custom && l.item !== LABOR).map(l => l.item) : r.items || [];
  const lineSum = lines => lines.some(l => num(l.amount) != null) ? sum(lines, l => num(l.amount) || 0) : null;
  const laborOf = r => r.type === 'service' ? lineSum(linesOf(r).filter(l => l.item === LABOR && !l.custom)) : null;
  /* 不在這輛車追蹤清單裡的項目（刪掉或改名前的舊名稱）一律當「其他」，名稱和金額都留著，只是不追蹤 */
  const fixLines = (lines, names) => lines.map(l => l.custom || l.item === LABOR || names.includes(l.item) ? l : { ...l, custom: true });
  /* 自訂追蹤項目改名或刪除時改舊紀錄：map＝{舊名稱: 新名稱}，新名稱是 null 就是刪除。沒動到回傳 null */
  const retag = (r, v, map) => {
    if (r.type !== 'service' || r.vid !== v.id) return null;
    let hit = false;
    const lines = linesOf(r, v).map(l => {
      if (l.custom || l.item === LABOR || !Object.prototype.hasOwnProperty.call(map, l.item)) return l;
      hit = true; return map[l.item] == null ? { ...l, custom: true } : { ...l, item: map[l.item] };
    });
    return hit ? { ...r, lines, items: itemsOf(lines) } : null;
  };
  /* 刪掉的項目又加回同名的：舊紀錄裡被改成「其他」的那一項接回來。沒動到回傳 null */
  const relink = (r, v, name) => {
    if (r.type !== 'service' || r.vid !== v.id) return null;
    let hit = false;
    const lines = linesOf(r, v).map(l => l.custom && l.item === name ? (hit = true, { ...l, custom: false }) : l).map(cleanLine);
    return hit ? { ...r, lines, items: itemsOf(lines) } : null;
  };
  /* 以前分開的「維修」轉成保養維修；故障狀況、更換零件、保固寫進備註 */
  const upgrade = r => {
    if (r.type !== 'repair' && !(r.type === 'service' && r.parts)) return r;
    const { problem, parts, labor, warranty, ...o } = r, fix = r.type === 'repair';
    if (!fix) { if (labor != null) o.labor = labor; o.note = ['更換零件：' + parts, r.note].filter(Boolean).join('；'); return o; }
    o.type = 'service';
    o.lines = linesOf({ items: [parts || problem || '維修'], amount: r.amount, labor }).map(l => l.item === LABOR ? l : { ...l, custom: true });
    o.items = itemsOf(o.lines);
    o.note = [parts && problem, warranty && '保固到 ' + warranty, r.note].filter(Boolean).join('；');
    return o;
  };

  /* 油耗：兩次加滿之間的里程 ÷ 期間加的量。中間有漏記（gap）或沒填里程、公升就跳過那一段 */
  const economy = (v, recs) => {
    const f = recs.filter(r => r.vid === v.id && r.type === 'fuel' && num(r.odo) != null && num(r.qty) > 0)
      .sort((a, b) => +a.odo - +b.odo || byDate(a, b));
    const out = []; let start = null, qty = 0;
    for (const r of f) {
      if (r.gap) start = null;
      if (start) qty += +r.qty;
      if (r.full) {
        const km = start ? +r.odo - +start.odo : 0;
        if (km > 0) out.push({ id: r.id, date: r.date, km, qty, value: km / qty });
        start = r; qty = 0;
      }
    }
    const km = sum(out, x => x.km), q = sum(out, x => x.qty);
    return { list: out, avg: q ? km / q : null, unit: isEv(v) ? 'km/度' : 'km/L' };
  };

  /* 每公里成本：這段期間的花費 ÷ 這段期間走的里程 */
  const perKm = (v, recs) => {
    const mine = recs.filter(r => r.vid === v.id), o = mine.map(r => num(r.odo)).filter(x => x != null);
    if (o.length < 2) return null;
    const km = Math.max(...o) - Math.min(...o);
    return km > 0 ? { km, value: sum(mine, cost) / km } : null;
  };

  /* ---------- 提醒 ---------- */
  /* 每筆：{vid, key, kind, title, start, due, state, text, fill}
     state: over 已過期、now 現在可辦或快到了、later 之後；fill 給「記一筆」預先帶入 */
  const lastOf = (list, f) => list.filter(f).sort(byDate).pop();
  const createdDay = v => v.createdOn || '0000-00-00';

  function taxReminders(v, recs, t) {
    const out = [], [ty] = parts(t);
    const items = [];
    if (!(v.kind === 'moto' && +v.cc > 0 && +v.cc <= 150)) items.push(['plate', '04-01', '04-30']);
    items.push(['road', '07-01', '07-31']);
    for (const [item, a, b] of items) {
      /* 自己記成「還沒繳」的一定提醒，點了直接打開那一筆 */
      const debt = recs.filter(r => r.type === 'tax' && r.item === item && r.paid === false && !recs.some(q => q.type === 'tax' && q.item === item && +q.year === +r.year && q.paid !== false));
      for (const r of debt) out.push({ key: 'debt-' + r.id, kind: 'tax', title: r.year + ' 年' + TAXES[item] + '還沒繳', start: r.year + '-' + a, due: r.year + '-' + b, warn: WARN_BEFORE.tax, rec: r.id });
      for (const y of [ty, ty + 1]) {
        if (debt.some(r => +r.year === y)) continue;
        if (isEv(v) && y <= EV_FREE_UNTIL) continue;
        const start = y + '-' + a, due = y + '-' + b;
        if (recs.some(r => r.type === 'tax' && r.item === item && +r.year === y && r.paid !== false)) continue;
        if (v.reg && +v.reg.slice(0, 4) >= y) continue;      // 領牌當年在監理站已預收
        if (createdDay(v) > due) continue;                    // 開始使用本站之前的不追
        out.push({ key: 'tax-' + item + '-' + y, kind: 'tax', title: y + ' 年' + TAXES[item], start, due, warn: WARN_BEFORE.tax, fill: { type: 'tax', item, year: y } });
        break;
      }
    }
    return out;
  }

  function emissionReminder(v, recs, t) {
    if (v.kind !== 'moto' || isEv(v) || !v.reg || !v.made) return [];
    const five = addMonths(v.made + '-01', 60), [ty] = parts(t), mm = v.reg.slice(5, 7);
    for (const y of [ty - 1, ty, ty + 1]) {
      const base = y + '-' + mm + '-01', start = addMonths(base, -1), due = monthEnd(addMonths(base, 1));
      if (monthEnd(base) < five || createdDay(v) > due) continue;
      const next = addMonths(start, 12);
      if (recs.some(r => r.type === 'other' && r.item === '機車排氣定檢' && r.date >= start && r.date < next)) continue;
      return [{ key: 'emission-' + y, kind: 'emission', title: y + ' 年機車排氣定檢', start, due, warn: 30, fill: { type: 'other', item: '機車排氣定檢' } }];
    }
    return [];
  }

  function inspectReminder(v, recs, t) {
    if (v.kind === 'moto' && !isHeavy(v)) return [];
    const base = v.insp || v.reg;
    if (!base || !v.made) return [];
    const five = addMonths(v.made + '-01', 60), ten = addMonths(v.made + '-01', 120);
    const back = v.insp ? 0 : Math.max(0, (parts(t)[0] - parts(base)[0]) * 2 - 4);
    for (let k = back; k < back + 60; k++) {
      const d = addMonths(base, k * 6);
      if (d < five && !(v.insp && k === 0)) continue;
      if (k % 2 && d < ten) continue;                         // 未滿 10 年一年一次
      const start = addMonths(d, -1), due = addMonths(d, 1);
      if (createdDay(v) > due) continue;
      const step = d >= ten ? 6 : 12;
      if (recs.some(r => r.type === 'other' && r.item === '驗車' && r.date >= start && r.date < addMonths(start, step))) continue;
      return [{ key: 'inspect-' + d, kind: 'inspect', title: '定期驗車', start, due, warn: 30, note: '指定日期 ' + d, fill: { type: 'other', item: '驗車' } }];
    }
    return [];
  }

  function insuranceReminders(v, recs) {
    const out = [], latest = {};
    for (const r of recs) if (r.type === 'insurance' && isDate(r.end)) for (const k of (r.items || []))
      if (!latest[k] || latest[k].end < r.end) latest[k] = r;
    const groups = {};
    for (const k in latest) (groups[latest[k].end] = groups[latest[k].end] || { ks: [], r: latest[k] }).ks.push(k);
    for (const end in groups) {
      const { ks, r } = groups[end];
      out.push({ key: 'ins-' + ks.join('+'), kind: 'insurance', title: ks.join('、') + '到期', start: null, due: end, warn: WARN_BEFORE.insurance, fill: { type: 'insurance', items: ks, company: r.company || '', start: end, end: addMonths(end, 12) } });
    }
    return out;
  }

  /* 保養週期狀態：車輛頁和提醒共用 */
  function planStatus(v, recs, t) {
    const odo = odoNow(v, recs);
    return plansOf(v).map(p => {
      const last = lastOf(recs, r => r.vid === v.id && r.type === 'service' && tracked(r).includes(p.item));
      const s = { item: p.item, km: p.km, months: p.months, last, dueKm: null, due: null, left: null, used: null };
      if (!last) return s;
      s.days = diffDays(last.date, t); s.run = num(last.odo) != null ? odo - +last.odo : null;
      if (s.km && num(last.odo) != null) { s.dueKm = +last.odo + s.km; s.left = s.dueKm - odo; }
      if (s.months) s.due = addMonths(last.date, s.months);
      if (s.dueKm == null && !s.due) return s;              // 沒設週期：只看用了多久
      const a = s.dueKm != null ? 1 - s.left / s.km : 0;
      const b = s.due ? diffDays(last.date, t) / Math.max(1, diffDays(last.date, s.due)) : 0;
      s.used = Math.max(0, a, b);
      const nearKm = s.dueKm != null && s.left <= Math.min(500, s.km * 0.1), nearDay = s.due && diffDays(t, s.due) <= WARN_BEFORE.service;
      s.state = (s.dueKm != null && s.left < 0) || (s.due && s.due < t) ? 'over' : nearKm || nearDay ? 'now' : 'later';
      return s;
    });
  }

  const DAYS = n => n === 0 ? '今天' : n > 0 ? '還有 ' + n + ' 天' : '過了 ' + -n + ' 天';

  function reminders(v, all, t) {
    if (v.archived) return [];
    const recs = all.filter(r => r.vid === v.id);
    const off = new Set(v.mute || []);
    const list = [...taxReminders(v, recs, t), ...emissionReminder(v, recs, t), ...inspectReminder(v, recs, t), ...insuranceReminders(v, recs)];
    for (const m of list) {
      const open = m.start && m.start <= t, d = diffDays(t, m.due);
      m.state = m.due < t ? 'over' : open || diffDays(t, m.start || m.due) <= m.warn ? 'now' : 'later';
      m.sort = m.due;
      m.text = m.due < t ? DAYS(d) : m.start && !open ? m.start.slice(5).replace('-', '/') + ' 開始' : DAYS(d);
      m.sub = (m.start ? m.start + ' 到 ' + m.due : m.due) + (m.note ? '，' + m.note : '');
    }
    for (const s of planStatus(v, all, t)) {
      if (!s.state) continue;
      const bits = [];
      if (s.dueKm != null) bits.push(s.dueKm.toLocaleString() + ' 公里');
      if (s.due) bits.push(s.due);
      const kmFirst = s.dueKm != null && (!s.due || (s.state === 'over' ? s.left < 0 : 1 - s.left / s.km >= diffDays(s.last.date, t) / Math.max(1, diffDays(s.last.date, s.due))));
      list.push({
        key: 'plan-' + s.item, kind: 'service', title: '更換或檢查' + s.item, state: s.state, due: s.due,
        text: kmFirst ? (s.left < 0 ? '超過 ' + (-s.left).toLocaleString() + ' 公里' : '還有 ' + s.left.toLocaleString() + ' 公里') : DAYS(diffDays(t, s.due)),
        sub: bits.join(' 或 ') + (bits.length > 1 ? '，先到為準' : ''),
        sort: s.state === 'over' ? (s.due && s.due < t ? s.due : t) : s.due || addDays(t, s.state === 'now' ? 14 : 180),
        fill: { type: 'service', items: [s.item] }
      });
    }
    const rank = { over: 0, now: 1, later: 2 };
    return list.filter(m => !off.has(m.kind)).map(m => ({ ...m, vid: v.id }))
      .sort((a, b) => rank[a.state] - rank[b.state] || (a.sort < b.sort ? -1 : 1));
  }

  /* 最近 n 個月（含本月），舊到新 */
  const lastMonths = (t, n) => Array.from({ length: n }, (_, i) => addMonths(monthStart(t), i - n + 1).slice(0, 7));

  const api = { TYPES, POWER, KIND, TAXES, INS, OTHERS, GRADES, isDate, today, addDays, addMonths, diffDays, isEv, isHeavy, unit, fuelName, plateStyle, presetPlans, plansOf, customsOf, listOf, missingPresets, legacyPlans, withList, relink, CUSTOM_MAX, ITEM_MAX, CAR_MAX, REC_WARN, serviceItems, upgrade, LABOR, cleanLine, linesOf, fixLines, retag, itemsOf, lineSum, laborOf, num, byDate, cost, sum, odoNow, odoCheck, economy, perKm, planStatus, reminders, lastMonths };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.L = api;
})(this);
