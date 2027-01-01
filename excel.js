/* Excel 匯出與匯入。「車輛」「保養項目」「全部紀錄」「保養維修明細」存完整資料，匯入只讀這幾張；其餘工作表給人看。 */
(function (root) {
  'use strict';
  const L = root.L || require('./logic.js');
  const yes = b => b ? '是' : '否';
  const D = s => L.isDate(s) ? new Date(s + 'T00:00:00Z') : null;
  const label = r => r.type === 'tax' ? L.TAXES[r.item] || r.item : r.type === 'other' ? r.item : r.type === 'service' || r.type === 'insurance' ? (r.items || []).join('、') : L.TYPES[r.type];

  /* [標題, 欄寬, 取值, 格式]；date＝日期、int＝整數、dec＝小數 */
  const REC = {
    date: ['日期', 12, r => D(r.date), 'date'], car: ['車輛', 14, (r, v) => v.name], type: ['類別', 8, r => L.TYPES[r.type]],
    item: ['項目', 26, label], amount: ['金額', 10, r => L.num(r.amount), 'int'], counted: ['計入花費', 10, L.cost, 'int'], odo: ['里程', 10, r => L.num(r.odo), 'int'],
    shop: ['店家', 18, r => r.shop || ''], qty: ['公升或度', 10, r => L.num(r.qty), 'dec'], price: ['每單位價格', 11, r => r.qty > 0 && r.amount > 0 ? Math.round(r.amount / r.qty * 100) / 100 : null, 'dec'],
    grade: ['油品或充電方式', 15, r => r.grade || ''], full: ['加滿', 7, r => r.type === 'fuel' ? yes(r.full) : ''], gap: ['中間有漏記', 11, r => r.type === 'fuel' ? yes(r.gap) : ''],
    labor: ['工資', 9, L.laborOf, 'int'],
    /* v5.6 折扣：「金額」是實付；全部紀錄存原價、折扣方式、折扣（扣幾元或幾折）、折扣備註，分頁給人看的是折了幾元 */
    gross: ['原價', 10, r => L.hasDisc(r) ? L.num(r.gross) : null, 'int'], disc: ['折扣方式', 10, r => L.hasDisc(r) ? L.DISC_KIND[r.disc] : ''],
    dval: ['折扣', 8, r => L.hasDisc(r) ? L.num(r.dval) : null, 'num'], doff: ['折扣（元）', 11, L.discOf, 'int'], dnote: ['折扣備註', 20, r => L.hasDisc(r) ? r.dnote || '' : ''],
    company: ['保險公司', 14, r => r.company || ''], start: ['保險起日', 12, r => D(r.start), 'date'], end: ['保險迄日', 12, r => D(r.end), 'date'],
    year: ['稅規費年度', 10, r => r.type === 'tax' ? L.num(r.year) : null, 'year'], paid: ['已繳', 7, r => r.type === 'tax' ? yes(r.paid !== false) : ''],
    note: ['備註', 26, r => r.note || ''], id: ['編號', 18, r => r.id], vid: ['車輛編號', 18, r => r.vid],
    eco: ['油耗', 10, (r, v, x) => x.eco[r.id] ?? null, 'dec'], ecoUnit: ['油耗單位', 10, (r, v, x) => x.eco[r.id] ? (L.isEv(v) ? 'km/度' : 'km/L') : '']
  };
  const ALL = ['date', 'car', 'type', 'item', 'amount', 'gross', 'disc', 'dval', 'dnote', 'counted', 'odo', 'shop', 'qty', 'grade', 'full', 'gap', 'labor', 'company', 'start', 'end', 'year', 'paid', 'note', 'id', 'vid'];
  const SHEETS = [
    ['加油', ['fuel'], ['date', 'car', 'odo', 'qty', 'price', 'amount', 'gross', 'doff', 'dnote', 'grade', 'full', 'eco', 'ecoUnit', 'shop', 'note']],
    ['保養維修', ['service'], ['date', 'car', 'item', 'odo', 'amount', 'gross', 'doff', 'dnote', 'labor', 'shop', 'note']],
    ['保險', ['insurance'], ['car', 'company', 'item', 'start', 'end', 'amount', 'gross', 'doff', 'dnote', 'date', 'note']],
    ['稅規費', ['tax'], ['year', 'car', 'item', 'amount', 'paid', 'date', 'note']],
    ['其他', ['other'], ['date', 'car', 'item', 'amount', 'gross', 'doff', 'dnote', 'odo', 'shop', 'note']],
    ['里程', ['odo'], ['date', 'car', 'odo', 'note']] // v3.7 直接更新的目前里程
  ];
  /* 保養維修明細：一項一列，匯入時用「紀錄編號」接回那一筆保養 */
  const LINE = [
    ['日期', 12, r => D(r.date), 'date'], ['車輛', 14, (r, v) => v.name], ['項目', 20, (r, v, l) => l.item], ['金額', 10, (r, v, l) => l.amount, 'int'], ['備註', 30, (r, v, l) => l.note],
    ['其他項目', 10, (r, v, l) => yes(l.custom)], ['里程', 10, r => L.num(r.odo), 'int'], ['店家', 18, r => r.shop || ''], ['紀錄編號', 18, r => r.id]
  ];
  const MUTE = { tax: '稅規費', emission: '排氣定檢', inspect: '驗車', insurance: '保險', service: '保養' };
  const CAR = [
    ['名稱', 14, v => v.name], ['車牌', 12, v => v.plate || ''], ['車種', 8, v => L.KIND[v.kind]], ['動力', 8, v => L.POWER[v.power]], ['排氣量', 9, v => L.num(v.cc), 'int'],
    ['出廠年月', 11, v => v.made || ''], ['發照日期', 12, v => D(v.reg), 'date'], ['指定檢驗日', 12, v => D(v.insp), 'date'], ['起始里程', 10, v => L.num(v.odo0), 'int'], ['目前里程', 10, (v, x) => L.odoNow(v, x.recs), 'int'],
    ['狀態', 8, v => v.archived ? '已停用' : '使用中'], ['關閉的提醒', 16, v => (v.mute || []).map(k => MUTE[k]).filter(Boolean).join('、')],
    ['開始使用日', 12, v => D(v.createdOn), 'date'], ['編號', 18, v => v.id]
  ];
  /* 保養項目：一輛車一項一列（v3.3 起車輛的保養週期只在這張，「車輛」不再有「保養週期」欄），照車輛設定的順序 */
  const ITEM = [['車輛', 14, (v, p) => v.name], ['順序', 7, (v, p, i) => i + 1, 'int'], ['項目', 20, (v, p) => p.item], ['每幾公里', 11, (v, p) => p.km, 'int'], ['每幾個月', 11, (v, p) => p.months, 'int'], ['追蹤', 7, (v, p) => yes(p.on)], ['車輛編號', 18, v => v.id]];
  const FMT = { date: 'yyyy-mm-dd', int: '#,##0', dec: '#,##0.00', year: '0', num: 'General' };
  const colName = n => { let s = ''; while (n) { s = String.fromCharCode(65 + (n - 1) % 26) + s; n = Math.floor((n - 1) / 26); } return s; };

  function dress(ws, n) {
    const h = ws.getRow(1);
    h.height = 22;
    for (let i = 1; i <= n; i++) {
      const c = h.getCell(i);
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2A2D31' } };
      c.alignment = { vertical: 'middle' };
    }
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    if (ws.rowCount > 1) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: ws.rowCount, column: n } };
  }
  function table(wb, name, cols, rows) {
    const ws = wb.addWorksheet(name);
    ws.columns = cols.map(c => ({ header: c[0], width: c[1] + 2, style: FMT[c[3]] ? { numFmt: FMT[c[3]] } : {} }));
    rows.forEach(r => ws.addRow(r));
    dress(ws, cols.length);
    return ws;
  }

  async function build(ExcelJS, vehicles, records, opt) {
    const { from = '', to = '', vid = '', today } = opt;
    const cars = vehicles.filter(v => !vid || v.id === vid), byId = Object.fromEntries(cars.map(v => [v.id, v]));
    const recs = records.filter(r => byId[r.vid] && (!from || r.date >= from) && (!to || r.date <= to)).sort(L.byDate);
    const x = { recs: records, eco: {} };
    cars.forEach(v => L.economy(v, records).list.forEach(e => { x.eco[e.id] = Math.round(e.value * 100) / 100; }));
    const wb = new ExcelJS.Workbook();
    wb.creator = '汽機車保養紀錄';

    /* 總覽 */
    const o = wb.addWorksheet('總覽');
    o.columns = [16, 12, 14, 14, 14, 14, 12].map(width => ({ width }));
    o.addRow(['汽機車保養紀錄']).font = { bold: true, size: 16 };
    o.addRow(['匯出日期', D(today)]).getCell(2).numFmt = FMT.date;
    o.addRow(['範圍', (vid ? byId[vid].name : '全部車輛') + '，' + (from || to ? (from || '最早') + ' 到 ' + (to || '最新') : '全部期間')]);
    o.addRow([]);
    const hd = o.addRow(['車輛', '車牌', '紀錄筆數', '花費合計', '目前里程', '平均油耗', '單位']);
    hd.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2A2D31' } }; });
    const cC = colName(ALL.indexOf('counted') + 1), cV = colName(ALL.indexOf('vid') + 1), cT = colName(ALL.indexOf('type') + 1), cD = 'A', N = Math.max(recs.length + 1, 2);
    const rng = c => `'全部紀錄'!$${c}$2:$${c}$${N}`;
    cars.forEach(v => {
      const mine = recs.filter(r => r.vid === v.id), e = L.economy(v, recs);
      const row = o.addRow([v.name, v.plate || '', mine.length, { formula: `SUMIFS(${rng(cC)},${rng(cV)},"${v.id}")`, result: L.sum(mine, L.cost) }, L.odoNow(v, records), e.avg ? Math.round(e.avg * 100) / 100 : null, e.avg ? e.unit : '']);
      row.getCell(4).numFmt = row.getCell(5).numFmt = FMT.int; row.getCell(6).numFmt = FMT.dec;
    });

    table(wb, '車輛', CAR, cars.map(v => CAR.map(c => c[2](v, x))));
    table(wb, '保養項目', ITEM, cars.flatMap(v => L.listOf(v).map((p, i) => ITEM.map(c => c[2](v, p, i)))));
    const pick = (keys, list) => list.map(r => keys.map(k => REC[k][2](r, byId[r.vid], x)));
    const all = table(wb, '全部紀錄', ALL.map(k => REC[k]), pick(ALL, recs));
    const ci = ALL.indexOf('counted') + 1, L_ = k => colName(ALL.indexOf(k) + 1);
    recs.forEach((r, i) => { const n = i + 2; all.getCell(n, ci).value = { formula: `IF(${L_('paid')}${n}="否",0,${L_('amount')}${n})`, result: L.cost(r) }; });
    SHEETS.forEach(([name, types, keys]) => {
      table(wb, name, keys.map(k => REC[k]), pick(keys, recs.filter(r => types.includes(r.type))));
      if (name === '保養維修') table(wb, '保養維修明細', LINE, recs.filter(r => r.type === 'service').flatMap(r => { const v = byId[r.vid]; return L.linesOf(r, v).map(l => LINE.map(c => c[2](r, v, l))); }));
    });

    /* 年度統計：用公式加總「全部紀錄」，在 Excel 改了金額會跟著變 */
    const ws = wb.addWorksheet('年度統計'), T = L.SPEND; // 「里程」不算花費，不放這張
    ws.columns = [{ header: '年度', width: 10 }, ...T.map(t => ({ header: L.TYPES[t], width: 12, style: { numFmt: FMT.int } })), { header: '合計', width: 13, style: { numFmt: FMT.int } }];
    [...new Set(recs.map(r => +r.date.slice(0, 4)))].sort().forEach((y, i) => {
      const n = i + 2, of = recs.filter(r => +r.date.slice(0, 4) === y);
      ws.addRow([y, ...T.map(t => ({ formula: `SUMIFS(${rng(cC)},${rng(cT)},"${L.TYPES[t]}",${rng(cD)},">="&DATE($A${n},1,1),${rng(cD)},"<="&DATE($A${n},12,31))`, result: L.sum(of.filter(r => r.type === t), L.cost) })), { formula: `SUM(B${n}:${colName(T.length + 1)}${n})`, result: L.sum(of, L.cost) }]);
    });
    dress(ws, T.length + 2);
    return wb.xlsx.writeBuffer();
  }

  /* ---------- 匯入 ---------- */
  const text = c => {
    let v = c && c.value;
    if (v && typeof v === 'object' && !(v instanceof Date)) v = 'result' in v ? v.result : v.richText ? v.richText.map(t => t.text).join('') : v.text ?? '';
    return v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? '' : String(v).trim();
  };
  const date = s => { const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s); if (!m) return ''; const d = m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0'); return L.isDate(d) ? d : ''; };
  const number = s => { const n = L.num(s.replace(/[,\s]|公里|元/g, '')); return n != null && n >= 0 ? n : null; };
  const keyOf = (o, s) => Object.keys(o).find(k => o[k] === s);
  const okId = s => /^[\w-]{1,60}$/.test(s);
  const split = s => s.split(/[、,，]/).map(t => t.trim()).filter(Boolean);
  const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function rowsOf(wb, name) {
    const ws = wb.getWorksheet(name);
    if (!ws) return null;
    const heads = {}, out = [];
    ws.getRow(1).eachCell((c, i) => { heads[text(c)] = i; });
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const g = h => heads[h] ? text(row.getCell(heads[h])) : '';
      if (Object.keys(heads).some(h => h !== '計入花費' && g(h))) out.push([n, g]);
    });
    out.has = h => !!heads[h];
    return out;
  }
  /* v2.2 防呆 */
  const need = (rows, sheet, cols) => {
    if (!rows) return;
    const miss = cols.filter(c => Array.isArray(c) ? !c.some(rows.has) : !rows.has(c)).map(c => Array.isArray(c) ? c.join('」或「') : c);
    if (miss.length) throw new Error(`「${sheet}」工作表少了「${miss.join('」「')}」欄，整份沒有匯入。請用這個網站匯出的 Excel，第一列的標題不要改。`);
  };
  // 有這欄、有寫字、卻看不懂的數字欄
  const badNum = (rows, g, cols) => cols.find(h => rows.has(h) && g(h) !== '' && number(g(h)) == null);
  // 檔案裡沒有這欄時，網站上已有的那筆保留原本的內容，不清掉
  const CF = { 車牌: ['plate'], 排氣量: ['cc'], 出廠年月: ['made'], 發照日期: ['reg'], 指定檢驗日: ['insp'], 起始里程: ['odo0'], 狀態: ['archived'], 關閉的提醒: ['mute'], 開始使用日: ['createdOn'] };
  const RF = { 金額: ['amount'], 里程: ['odo'], 店家: ['shop'], 備註: ['note'], 公升或度: ['qty'], 油品或充電方式: ['grade'], 加滿: ['full'], 中間有漏記: ['gap'], 保險公司: ['company'], 保險起日: ['start'], 保險迄日: ['end'], 稅規費年度: ['year'], 已繳: ['paid'], 項目: ['items', 'item'], 原價: ['gross'], 折扣方式: ['disc'], 折扣: ['dval'], 折扣備註: ['dnote'] };
  const keep = (rows, map, it, was) => { if (was) for (const h in map) if (!rows.has(h)) for (const f of map[h]) { if (f in was) it[f] = was[f]; else delete it[f]; } };
  // 欄位的中文名稱（確認畫面列出改了哪些）
  const FL = { name: '名稱', plate: '車牌', kind: '車種', power: '動力', cc: '排氣量', made: '出廠年月', reg: '發照日期', insp: '指定檢驗日', odo0: '起始里程', archived: '狀態', mute: '關閉的提醒', list: '保養項目', createdOn: '開始使用日',
    vid: '車輛', type: '類別', date: '日期', amount: '金額', odo: '里程', shop: '店家', note: '備註', qty: '公升或度', grade: '油品或充電方式', full: '加滿', gap: '中間有漏記', lines: '保養維修項目', items: '項目', company: '保險公司', start: '保險起日', end: '保險迄日', item: '項目', year: '稅規費年度', paid: '已繳', gross: '原價', disc: '折扣方式', dval: '折扣', dnote: '折扣備註' };
  // 同一筆的判斷：同車、同天、同類別、同金額、同里程、同項目
  const what = r => r.type === 'service' ? L.itemsOf(r.lines || []).join('、') : r.type === 'insurance' ? (r.items || []).join('、') : r.type === 'fuel' ? String(r.qty ?? '') : r.item || '';
  const fp = r => [r.vid, r.date, r.type, r.amount ?? '', r.odo ?? '', what(r)].join('|');

  /* 在 Excel 手動加的保養維修（沒有明細列）：照「項目」和「工資」欄做成明細；只有一項時金額才拆得出來 */
  const typed = (o, v) => {
    const known = L.serviceItems(v), labor = L.num(o.labor), names = o.items.filter(k => k !== L.LABOR || labor == null);
    const rest = L.num(o.amount) == null ? null : +o.amount - (labor || 0);
    const out = names.map(item => L.cleanLine({ item, amount: names.length === 1 && rest >= 0 ? rest : null, custom: item !== L.LABOR && !known.includes(item) }));
    return labor == null ? out : [...out, L.cleanLine({ item: L.LABOR, amount: labor })];
  };

  async function parse(ExcelJS, buf, vehicles, records, today) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const cr = rowsOf(wb, '車輛'), rr = rowsOf(wb, '全部紀錄');
    if (!cr && !rr) throw new Error('這個檔案沒有「車輛」或「全部紀錄」工作表，請用這個網站匯出的 Excel。');
    need(cr, '車輛', ['名稱', '車種', '動力']); need(rr, '全部紀錄', ['日期', '類別', ['車輛', '車輛編號']]);
    const cars = [], recs = [], bad = [], ghost = { cars: [], recs: [] };
    let dup = 0;
    for (const [n, g] of cr || []) {
      const kind = keyOf(L.KIND, g('車種')), power = keyOf(L.POWER, g('動力')), name = g('名稱');
      if (!name || !kind || !power) { bad.push('車輛第 ' + n + ' 列：缺名稱，或車種、動力不是網站的選項'); continue; }
      const nb = badNum(cr, g, ['排氣量', '起始里程']); if (nb) { bad.push(`車輛第 ${n} 列：「${nb}」看不懂（${g(nb)}），請只寫數字`); continue; }
      const id = okId(g('編號')) ? g('編號') : (vehicles.find(v => v.name === name) || {}).id || newId('v');
      if (okId(g('編號')) && !vehicles.some(v => v.id === id)) ghost.cars.push(name);
      const made = g('出廠年月').slice(0, 7);
      cars.push({ id, name, plate: g('車牌'), kind, power, cc: number(g('排氣量')), made: /^\d{4}-(0[1-9]|1[0-2])$/.test(made) ? made : '', reg: date(g('發照日期')), insp: date(g('指定檢驗日')), odo0: number(g('起始里程')) || 0,
        archived: g('狀態') === '已停用', mute: split(g('關閉的提醒')).map(s => keyOf(MUTE, s)).filter(Boolean), createdOn: date(g('開始使用日')) || today });
      keep(cr, CF, cars[cars.length - 1], vehicles.find(v => v.id === id));
      const was = vehicles.find(v => v.id === id); if (was && was.ord != null) cars[cars.length - 1].ord = was.ord; // 車輛順序（v3.5）不寫進 Excel，網站上已經有的車照網站的順序
    }
    /* 保養項目：網站上已經有的車，照網站現在的清單，檔案裡的可以新增項目、改週期和追蹤，不會刪除（改名認不出會變新的一項）。
       網站上沒有的車照檔案；檔案裡沒有這輛車的項目，就用車種預設清單 */
    const ir = rowsOf(wb, '保養項目'), sheet = {};
    if (ir) need(ir, '保養項目', [['車輛', '車輛編號'], '項目']);
    for (const [n, g] of ir || []) {
      const c = cars.find(x => x.id === g('車輛編號')) || cars.find(x => g('車輛') && (x.name === g('車輛') || x.plate === g('車輛'))), why = m => bad.push('保養項目第 ' + n + ' 列：' + m);
      const item = g('項目').replace(/[、,，:：;；]/g, ' ').trim();
      if (!c) { why('「車輛」工作表裡沒有「' + (g('車輛') || g('車輛編號')) + '」'); continue; }
      if (!item) { why('沒有寫項目'); continue; }
      if (item === L.LABOR || item === '其他') { why('「' + item + '」是選單固定有的，不用寫在這裡'); continue; }
      const nb = badNum(ir, g, ['順序', '每幾公里', '每幾個月']); if (nb) { why(`「${nb}」看不懂（${g(nb)}），請只寫數字`); continue; }
      const mine = sheet[c.id] = sheet[c.id] || [];
      if (mine.some(p => p.item === item)) { why('「' + c.name + '」已經有「' + item + '」這一項，重複的不匯入'); continue; }
      mine.push({ item, km: number(g('每幾公里')) || 0, months: number(g('每幾個月')) || 0, on: g('追蹤') !== '否', ord: number(g('順序')) ?? 1e9 + n });
    }
    for (const c of cars) {
      const was = vehicles.find(v => v.id === c.id), file = (sheet[c.id] || []).sort((a, b) => a.ord - b.ord).map(({ ord, ...p }) => p);
      let list;
      if (was) {
        list = L.listOf(was).map(p => ({ ...p }));
        if (ir) for (const p of file) {
          const q = list.find(x => x.item === p.item);
          if (!q) { list.push(p); continue; }
          if (ir.has('每幾公里')) q.km = p.km; if (ir.has('每幾個月')) q.months = p.months; if (ir.has('追蹤')) q.on = p.on;
        }
      } else list = file.length ? file : L.listOf(c);
      if (list.length > L.ITEM_MAX) { bad.push(`車輛「${c.name}」的保養項目超過 ${L.ITEM_MAX} 個，只匯入前 ${L.ITEM_MAX} 個`); list = list.slice(0, L.ITEM_MAX); }
      Object.assign(c, L.withList(c, list));
    }
    const known = [...cars, ...vehicles.filter(v => !cars.some(c => c.id === v.id))];
    const seen = new Set(), detail = {};
    const dr = rowsOf(wb, '保養維修明細');
    for (const [n, g] of dr || []) {
      const l = L.cleanLine({ item: g('項目'), amount: number(g('金額')), note: g('備註'), custom: g('其他項目') === '是' }), k = g('紀錄編號');
      if (!l.item) { bad.push('保養維修明細第 ' + n + ' 列：沒有寫項目'); continue; }
      if (badNum(dr, g, ['金額'])) { bad.push(`保養維修明細第 ${n} 列：「金額」看不懂（${g('金額')}），請只寫數字`); (detail[k] = detail[k] || { n, lines: [] }).bad = true; continue; }
      (detail[k] = detail[k] || { n, lines: [] }).lines.push(l);
    }
    for (const [n, g] of rr || []) {
      // v5.3 以前匯出的檔案：類別「稅費」、記在「其他」的驗車和排氣定檢都當成稅規費
      const type = g('類別') === '稅費' || g('類別') === '其他' && /^(驗車|機車排氣定檢)$/.test(g('項目')) ? 'tax' : keyOf(L.TYPES, g('類別')),
         d = date(g('日期')), why = m => bad.push('全部紀錄第 ' + n + ' 列：' + m);
      const v = known.find(c => c.id === g('車輛編號')) || known.find(c => g('車輛') && (c.name === g('車輛') || c.plate === g('車輛')));
      if (!v) { why('找不到車輛「' + g('車輛') + '」'); continue; }
      if (!type) { why('類別「' + g('類別') + '」不是網站的選項'); continue; }
      if (!d) { why('日期看不懂，請用 2026-01-31 這種格式'); continue; }
      const nb = badNum(rr, g, ['金額', '里程', '公升或度', '工資', '稅規費年度', '稅費年度', '原價']); if (nb) { why(`「${nb}」看不懂（${g(nb)}），請只寫數字`); continue; }
      const own = okId(g('編號')) && !seen.has(g('編號')), id = own ? g('編號') : newId('r') + n, was = records.find(z => z.id === id);
      seen.add(id);
      const r = { id, vid: v.id, type, date: d, amount: number(g('金額')), odo: number(g('里程')), shop: g('店家'), note: g('備註') };
      const item = g('項目');
      if (type === 'fuel') Object.assign(r, { qty: number(g('公升或度')), grade: g('油品或充電方式'), full: g('加滿') !== '否', gap: g('中間有漏記') === '是' });
      if (type === 'service') { 
        const d = detail[g('編號')], hand = { items: split(item), labor: number(g('工資')), amount: r.amount };
        if (d && d.bad) { why('保養維修明細有金額看不懂，這筆沒有匯入'); continue; }
        r.lines = d ? d.lines : was && was.lines && (L.itemsOf(was.lines).join('、') === item || !dr && !rr.has('項目')) ? L.linesOf(was) : typed(hand, v);
        r.lines = L.fixLines(r.lines, L.serviceItems(v)); // 不在這輛車追蹤清單的名稱當成「其他」
        r.items = L.itemsOf(r.lines);
        if (!r.lines.length) { why('保養維修沒有寫項目'); continue; }
      }
      if (type === 'insurance') Object.assign(r, { items: split(item), company: g('保險公司'), start: date(g('保險起日')), end: date(g('保險迄日')) });
      if (type === 'tax') Object.assign(r, { item: keyOf(L.TAXES, item) || (/牌照/.test(item) ? 'plate' : /養管|燃料|汽燃/.test(item) ? 'road' : /驗車/.test(item) ? 'inspect' : /排氣/.test(item) ? 'emission' : 'etc'), year: number(g('稅規費年度') || g('稅費年度')) || +d.slice(0, 4), paid: g('已繳') !== '否' });
      if (type === 'other') r.item = L.OTHERS.includes(item) ? item : '其他';
      if (type === 'other' && r.item === '其他' && item && item !== '其他') r.note = [item, r.note].filter(Boolean).join('；');
      if (type !== 'service') keep(rr, RF, r, was && was.type === type ? was : null);
      else keep(rr, Object.fromEntries(Object.entries(RF).filter(([h]) => !['工資', '項目'].includes(h))), r, was && was.type === type ? was : null);
      if (type === 'insurance' && (!(r.items || []).length || !r.end)) { why('保險缺險種或迄日'); continue; }
      if (type === 'odo') { if (r.odo == null) { why('「里程」類別要填里程'); continue; } r.amount = null; r.shop = ''; } // v3.7
      /* v5.6 折扣：有折扣方式就照原價和折扣重算實付（在 Excel 改折扣也會跟著算）；檔案有這欄但空白就是沒折扣；舊檔沒有這欄照網站原本的 */
      if (rr.has('折扣方式')) {
        const dk = keyOf(L.DISC_KIND, g('折扣方式'));
        if (!g('折扣方式') || !L.DISC.includes(type)) { if (g('折扣方式') && !L.DISC.includes(type)) { why(L.TYPES[type] + '不能有折扣，請把折扣那幾欄清空'); continue; } Object.assign(r, { gross: null, disc: null, dval: null, dnote: null }); }
        else {
          if (!dk) { why(`「折扣方式」請寫扣金額或打折（現在是 ${g('折扣方式')}）`); continue; }
          const gross = number(g('原價')) ?? r.amount, dn = L.discApply(gross, dk, String(g('折扣')).replace(/[,\s]|元/g, ''));
          if (g('折扣') === '') { why('有寫折扣方式，請填「折扣」（扣幾元或幾折）'); continue; }
          if (dn.error) { why(dn.error); continue; }
          Object.assign(r, { gross, amount: dn.pay, disc: dk, dval: dn.rate ?? dn.off, dnote: g('折扣備註').slice(0, L.DNOTE_MAX) });
        }
      }
      // 沒有編號的列（在 Excel 新加的）：網站上或這個檔案裡已經有一樣的就不再新增
      if (!own) { const k = fp(r); if (records.some(z => fp(z) === k) || recs.some(z => fp(z) === k)) { dup++; continue; } }
      else if (!was) ghost.recs.push(r);
      recs.push(r);
    }
    for (const k in detail) if (!detail[k].bad && !recs.some(r => r.id === k && r.type === 'service')) bad.push('保養維修明細第 ' + detail[k].n + ' 列：「全部紀錄」裡沒有這個紀錄編號的保養維修');
    /* 比較前整理成同樣的樣子，才不會把沒改過的當成有改 */
    const even = o => {
      if (o.kind) { const { plans, ...r } = o; return { ...r, list: L.listOf(o), mute: (o.mute || []).filter(k => MUTE[k]) }; }
      if (o.type !== 'service') return o; const r = { ...o }; r.lines = L.linesOf(o); r.items = L.itemsOf(r.lines); return r; };
    /* 和網站上一樣的就不用寫 */
    const same = (a, b) => { const c = o => JSON.stringify(Object.keys(o).filter(k => !['created', 'updated'].includes(k) && o[k] != null && o[k] !== '' && o[k] !== false && !(Array.isArray(o[k]) && !o[k].length)).sort().map(k => [k, o[k]])); return c(a) === c(b); };
    const empty = x => x == null || x === '' || x === false || (Array.isArray(x) && !x.length);
    const fields = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !['created', 'updated', 'id'].includes(k) && !(empty(a[k]) && empty(b[k])) && JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => FL[k] || k);
    const diff = (list, old) => {
      const res = { add: [], change: [], same: 0, info: [] };
      for (const it of list) {
        const was = old.find(z => z.id === it.id);
        if (!was) res.add.push(it); else if (same(even(was), even(it))) res.same++;
        else { const m = even({ ...was, ...it }); res.change.push(m); res.info.push({ o: m, fields: fields(even(was), m) }); }
      }
      return res;
    };
    const out = { cars: diff(cars, vehicles), recs: diff(recs, records), bad, ghost };
    out.recs.same += dup; out.dup = dup;
    return out;
  }

  root.X = { build, parse, label, MUTE, newId };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.X;
})(typeof window === 'undefined' ? globalThis : window);
