/* 計算邏輯：日期、花費、油耗、提醒。不碰畫面，tests/ 直接用 Node 測。 */
(function (root) {
  'use strict';

  /* ---------- 選項 ---------- */
  const TYPES = {
    fuel: '加油', service: '保養維修', insurance: '保險', tax: '稅規費', other: '其他', odo: '里程'
  };
  /* 記一筆的類別按鈕、花費統計用的（「里程」另外從頁首和儀表板更新，v3.7） */
  const SPEND = ['fuel', 'service', 'insurance', 'tax', 'other'];
  const POWER = { gas: '汽油', hybrid: '油電', diesel: '柴油', ev: '電動' };
  const KIND = { moto: '機車', car: '汽車' };
  /* 稅規費（v5.4 由「稅費」改名）：驗車、機車排氣定檢從「其他」搬進來 */
  const TAXES = { plate: '使用牌照稅', road: '公路養管費（原汽燃費）', inspect: '驗車', emission: '機車排氣定檢', etc: '其他稅規費' };
  const INS = ['強制險', '第三人責任險', '車體險', '竊盜險', '駕駛人傷害險', '乘客險', '道路救援', '其他'];
  const OTHERS = ['停車', '過路費', '罰單', '洗車', '配件', '其他'];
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
  /* 內建追蹤項目：[項目, 公里, 月]。只是常見參考值，車主可改；0 是不看那一項，兩個都 0 就只顯示用了多久。
     v3.9 起只分汽車、機車兩份（不看動力和排氣量），輪胎分前輪胎、後輪胎 */
  const PRESET = {
    car: [['機油', 5000, 6], ['機油濾芯', 5000, 6], ['空氣濾芯', 20000, 12], ['冷氣濾網', 15000, 12], ['火星塞', 30000, 0], ['變速箱油', 40000, 24], ['煞車皮', 40000, 0], ['煞車油', 40000, 24], ['前輪胎', 40000, 60], ['後輪胎', 50000, 60], ['輪胎換位', 10000, 12], ['四輪定位', 20000, 12], ['電瓶', 0, 36], ['冷卻液', 40000, 24], ['雨刷', 0, 12]],
    moto: [['機油', 1000, 3], ['機油濾芯', 5000, 12], ['齒輪油', 3000, 6], ['空氣濾芯', 5000, 0], ['火星塞', 8000, 0], ['傳動皮帶', 15000, 0], ['普利珠', 15000, 0], ['鏈條', 20000, 0], ['煞車皮', 10000, 0], ['煞車油', 20000, 24], ['前輪胎', 18000, 36], ['後輪胎', 12000, 36], ['電瓶', 0, 24], ['冷卻液', 15000, 12], ['燈泡', 0, 0]]
  };
  const ITEM_MAX = 100; // v3.0：每輛車最多幾個保養項目（不追蹤的也算）
  const CAR_MAX = 20; // 每個人最多幾輛車（停用的也算，刪除才空出名額）
  const REC_WARN = 3000; // 紀錄到這麼多筆時提醒匯出備份
  const cycle = p => ({ item: p.item, km: +p.km || 0, months: +p.months || 0 });
  const presetPlans = v => PRESET[v.kind === 'moto' ? 'moto' : 'car'].map(([item, km, months]) => ({ item, km, months }));
  /* 車輛的保養項目 list=[{item, km, months, on}]，照這個順序；on＝要追蹤提醒。
     v3.3 起只存 list；萬一有車沒有 list，就用這個車種的預設清單（存車時才寫進去） */
  const entry = p => ({ item: String(p.item || '').trim(), km: Math.max(0, +p.km || 0), months: Math.max(0, Math.round(+p.months || 0)), on: p.on !== false });
  const listOf = v => Array.isArray(v.list) ? v.list.map(entry).filter((p, i, a) => p.item && a.findIndex(q => q.item === p.item) === i) : presetPlans(v).map(entry);
  /* 要追蹤的項目（提醒和車輛頁用） */
  const plansOf = v => listOf(v).filter(p => p.on).map(cycle);
  /* 保養維修選單裡的全部項目（不追蹤的也能選，只是不提醒） */
  const serviceItems = v => listOf(v).map(p => p.item);
  /* 存車時用：只寫 list（v3.3 起不再另寫舊版用的 plans，舊資料裡的 plans 存車時一併拿掉） */
  const withList = (v, list) => { const { plans, ...o } = v; o.list = list.map(entry); return o; };

  /* ---------- 紀錄 ---------- */
  const num = x => (x === '' || x == null || isNaN(+x)) ? null : +x;
  const byDate = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (num(a.odo) ?? 0) - (num(b.odo) ?? 0) || (a.created || 0) - (b.created || 0);
  const counts = r => r.type !== 'odo' && (r.type !== 'tax' || r.paid !== false); // 還沒繳的稅規費、「里程」不算花費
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
  /* ---------- 直接更新目前里程（v3.7）：類別「里程」（odo）只有日期、里程、備註，不算花費 ---------- */
  const ODO_JUMP = 5000; // 一次多這麼多公里先問一次，防多打一個 0
  const isOdo = r => r.type === 'odo';
  const byKm = (a, b) => +a.odo - +b.odo || byDate(a, b);
  const recName = (r, v) => r.type === 'fuel' ? fuelName(v) : TYPES[r.type];
  /* 目前里程是哪一筆記的：{ km, rec }；rec 為 null 表示用的是車輛設定的起始里程（或還沒有里程） */
  const odoInfo = (v, recs) => {
    const km = odoNow(v, recs), top = recs.filter(r => r.vid === v.id && num(r.odo) != null).sort(byKm).pop();
    return { km, rec: top && +top.odo >= km ? top : null };
  };
  /* 同一輛車同一天已經有的「里程」紀錄（再更新就蓋掉它） */
  const odoSameDay = (v, recs, date) => recs.find(r => r.vid === v.id && isOdo(r) && r.date === date) || null;
  /* 更新里程前的檢查（id＝正在改或要蓋掉的那一筆，不拿來比）：
     { block, rec }＝不能存（rec 是打錯時要去改的那一筆）；{ jump }＝比目前多很多，先問；{ same }＝跟目前一樣；{}＝可以存 */
  function odoUpdate(v, recs, val, date, id) {
    const o = num(val);
    if (o == null || o < 0) return { block: '請填里程（公里）。' };
    const mine = recs.filter(r => r.vid === v.id && r.id !== id && num(r.odo) != null), km = n => (+n).toLocaleString();
    const before = mine.filter(r => r.date <= date && +r.odo > o).sort(byKm).pop();
    if (before) return { block: `比 ${before.date} ${recName(before, v)}記的 ${km(before.odo)} 公里還少`, rec: before };
    const after = mine.filter(r => r.date > date && +r.odo < o).sort(byDate)[0];
    if (after) return { block: `比 ${after.date} ${recName(after, v)}記的 ${km(after.odo)} 公里還多`, rec: after };
    const base = num(v.odo0) || 0;
    if (o < base) return { block: `比車輛設定的起始里程 ${km(base)} 公里還少` };
    const now = odoNow(v, mine);
    if (o === now) return { same: true };
    const old = recs.find(r => r.id === id && num(r.odo) != null), ref = Math.max(now, old ? +old.odo : 0); // 和畫面上看到的比（含要蓋掉的那筆）
    return o - ref > ODO_JUMP ? { jump: o - ref } : {};
  }

  /* ---------- 折扣（v5.6）：整筆一個折扣，amount 存實付，統計照舊用 amount ----------
     gross＝原價、disc＝'off' 扣金額或 'rate' 打折、dval＝扣幾元或幾折（存成 1～99，85＝85 折）、dnote＝折扣備註；沒折扣就不存這幾欄 */
  const DISC = ['fuel', 'service', 'insurance', 'other']; // 稅規費是固定金額、里程沒有金額，不放折扣
  const DISC_KIND = { off: '扣金額', rate: '打折' };
  const DNOTE_MAX = 100;
  /* 照平常說法填幾折：9＝9 折、8.5＝85 折、85＝85 折；回傳付原價的百分比（1～99），看不懂回傳 null */
  const rateOf = x => {
    const n = num(typeof x === 'string' ? x.trim().replace(/折$/, '') : x);
    if (n == null || n <= 0) return null;
    const p = Math.round((n < 10 ? n * 10 : n) * 100) / 100;
    return p >= 1 && p < 100 ? p : null;
  };
  const rateName = p => (p % 10 === 0 ? p / 10 : p) + ' 折';
  /* 算實付：{ pay, off } 或 { error } */
  function discApply(gross, kind, val) {
    const g = num(gross);
    if (g == null || g < 0) return { error: '有折扣要先填金額（原價）。' };
    if (kind === 'rate') {
      const p = rateOf(val); if (p == null) return { error: '打折請填幾折，例如 9（9 折）或 85（85 折），可以填 1 到 99。' };
      const pay = Math.round(g * p / 100); return { pay, off: g - pay, rate: p };
    }
    if (kind === 'off') {
      const v = num(val); if (v == null || v < 0) return { error: '扣金額請填 0 以上的數字。' };
      if (v > g) return { error: `扣的金額比原價 ${g.toLocaleString()} 元還多，請再確認。` };
      return { pay: Math.round((g - v) * 100) / 100, off: v };
    }
    return { error: '請選扣金額或打折。' };
  }
  const hasDisc = r => !!r && DISC_KIND[r.disc] != null && num(r.gross) != null;
  /* 這筆折了多少元（沒折扣回傳 null） */
  const discOf = r => hasDisc(r) && num(r.amount) != null ? Math.round((+r.gross - +r.amount) * 100) / 100 : null;
  /* 折扣寫成字：「扣 200 元」「9 折」 */
  const discText = r => !hasDisc(r) ? '' : r.disc === 'rate' ? rateName(+r.dval) : '扣 ' + (+r.dval).toLocaleString() + ' 元';

  /* 保養明細：一筆保養有很多項 lines=[{item, amount, note, custom}]。
     custom 是自訂項目，工資和自訂項目都不追蹤更換週期。items 只留項目名稱，給列表和搜尋用。 */
  const LABOR = '工資';
  const cleanLine = l => ({ item: String(l.item || '').trim(), amount: num(l.amount), note: String(l.note || '').trim(), ...(l.custom ? { custom: true } : {}) });
  /* v3.3 起只認明細 lines（不再轉換以前 items＋labor 分開存的舊格式） */
  const linesOf = r => (r.lines || []).map(cleanLine);
  const itemsOf = lines => { const a = [...new Set(lines.map(l => l.item).filter(k => k !== LABOR))]; return a.length ? a : lines.length ? [LABOR] : []; };
  const tracked = r => (r.lines || []).filter(l => !l.custom && l.item !== LABOR).map(l => l.item);
  const lineSum = lines => lines.some(l => num(l.amount) != null) ? sum(lines, l => num(l.amount) || 0) : null;
  const laborOf = r => r.type === 'service' ? lineSum(linesOf(r).filter(l => l.item === LABOR && !l.custom)) : null;
  /* 不在這輛車追蹤清單裡的項目（刪掉或改名前的舊名稱）一律當「其他」，名稱和金額都留著，只是不追蹤 */
  const fixLines = (lines, names) => lines.map(l => l.custom || l.item === LABOR || names.includes(l.item) ? l : { ...l, custom: true });
  /* 自訂追蹤項目改名或刪除時改舊紀錄：map＝{舊名稱: 新名稱}，新名稱是 null 就是刪除。沒動到回傳 null */
  const retag = (r, v, map) => {
    if (r.type !== 'service' || r.vid !== v.id) return null;
    let hit = false;
    const lines = linesOf(r).map(l => {
      if (l.custom || l.item === LABOR || !Object.prototype.hasOwnProperty.call(map, l.item)) return l;
      hit = true; return map[l.item] == null ? { ...l, custom: true } : { ...l, item: map[l.item] };
    });
    return hit ? { ...r, lines, items: itemsOf(lines) } : null;
  };
  /* 刪掉的項目又加回同名的：舊紀錄裡被改成「其他」的那一項接回來。沒動到回傳 null */
  const relink = (r, v, name) => {
    if (r.type !== 'service' || r.vid !== v.id) return null;
    let hit = false;
    const lines = linesOf(r).map(l => l.custom && l.item === name ? (hit = true, { ...l, custom: false }) : l).map(cleanLine);
    return hit ? { ...r, lines, items: itemsOf(lines) } : null;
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

  /* 驗車、排氣定檢 v5.4 起記在「稅規費」；v5.3 以前記在「其他」的也算做過了 */
  const isTax = (r, k) => r.type === 'tax' && r.item === k || r.type === 'other' && r.item === TAXES[k];

  function emissionReminder(v, recs, t) {
    if (v.kind !== 'moto' || isEv(v) || !v.reg || !v.made) return [];
    const five = addMonths(v.made + '-01', 60), [ty] = parts(t), mm = v.reg.slice(5, 7);
    for (const y of [ty - 1, ty, ty + 1]) {
      const base = y + '-' + mm + '-01', start = addMonths(base, -1), due = monthEnd(addMonths(base, 1));
      if (monthEnd(base) < five || createdDay(v) > due) continue;
      const next = addMonths(start, 12);
      if (recs.some(r => isTax(r, 'emission') && r.date >= start && r.date < next)) continue;
      return [{ key: 'emission-' + y, kind: 'emission', title: y + ' 年機車排氣定檢', start, due, warn: 30, fill: { type: 'tax', item: 'emission' } }];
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
      if (recs.some(r => isTax(r, 'inspect') && r.date >= start && r.date < addMonths(start, step))) continue;
      return [{ key: 'inspect-' + d, kind: 'inspect', title: '定期驗車', start, due, warn: 30, note: '指定日期 ' + d, fill: { type: 'tax', item: 'inspect' } }];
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
      /* 還剩多少（v3.6 起提醒和儀表板進度條共用）：公里和月數都有時用比較快到的那個 */
      const kmFirst = s.dueKm != null && (!s.due || (s.state === 'over' ? s.left < 0 : a >= b));
      s.text = kmFirst ? (s.left < 0 ? '超過 ' + (-s.left).toLocaleString() + ' 公里' : '還有 ' + s.left.toLocaleString() + ' 公里') : DAYS(diffDays(t, s.due));
      s.both = s.dueKm != null && !!s.due;
      s.sub = [s.dueKm != null ? s.dueKm.toLocaleString() + ' 公里' : '', s.due || ''].filter(Boolean).join(' 或 ') + (s.both ? '，先到為準' : '');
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
      list.push({
        key: 'plan-' + s.item, kind: 'service', title: '更換或檢查' + s.item, state: s.state, due: s.due,
        text: s.text, sub: s.sub,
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

  const api = { DISC, DISC_KIND, DNOTE_MAX, rateOf, rateName, discApply, hasDisc, discOf, discText, TYPES, POWER, KIND, TAXES, INS, OTHERS, GRADES, isDate, today, addDays, addMonths, diffDays, isEv, isHeavy, unit, fuelName, plateStyle, presetPlans, plansOf, listOf, withList, relink, ITEM_MAX, CAR_MAX, REC_WARN, serviceItems, LABOR, cleanLine, linesOf, fixLines, retag, itemsOf, lineSum, laborOf, num, byDate, cost, sum, odoNow, odoCheck, SPEND, ODO_JUMP, isOdo, odoInfo, odoSameDay, odoUpdate, economy, perKm, planStatus, reminders, lastMonths };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.L = api;
})(this);
