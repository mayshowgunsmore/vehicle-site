/* 畫面與操作。登入和存檔在 store.js（Firebase）：vehicles/<編號>、records/<編號>，一筆一份文件，每個人只有自己的。 */
{
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => Math.round(n).toLocaleString('zh-TW');
  const dec = (n, d = 1) => n.toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
  const mem = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { } }, del(k) { try { localStorage.removeItem(k); } catch { } } };
  const VIEWS = ['home', 'log', 'stats', 'cars', 'excel'];

  let ready = { vehicles: false, records: false }, cars = [], recs = [];
  let vid = mem.get('vid') || '', view = 'home', shown = 60, allDue = false, drawnDay = L.today(), wantAdd = false;
  let form = null, carForm = null; // 正在填的表單
  let carPage = '', carSort = null, carMark = null, sorting = () => false; // 車輛頁正在看的那一輛（#cars/<編號>）、車輛清單的拖拉

  /* ---------- 存檔 ---------- */
  const why = e => {
    const c = e && e.code || '';
    if (c === 'permission-denied') return '這個帳號不能修改這份紀錄，可能已經被停用，請找網站擁有者。';
    if (c === 'resource-exhausted') return '今天的免費額度用完了，台灣時間下午 4 點（夏季下午 3 點）以後再試。';
    if (c === 'unauthenticated') return '登入已經過期，請重新整理後再登入。';
    if (c === 'quota') return '這台裝置的瀏覽器空間不夠，存不進去。請先匯出 Excel 備份，再刪掉一些舊紀錄。';
    if (c === 'invalid-argument') return '這筆資料的格式存不進去，請把備註縮短一點再試。';
    return '沒有存成功，請檢查網路後再試一次。';
  };
  const write = (col, id, data) => Store.write(col, id, data);
  const strip = o => { const { id, ...rest } = o; return JSON.parse(JSON.stringify(rest)); };
  const save = (col, o) => write(col, o.id, strip(o));
  const saveMany = (list, tick) => Store.writeMany(list.map(([col, id, o]) => [col, id, o && strip(o)]), tick); // [類別, 編號, 內容或 null]

  /* ---------- 小工具 ---------- */
  let toastTimer;
  function toast(msg, act, fn) {
    clearTimeout(toastTimer);
    const t = $('toast'), host = [...document.querySelectorAll('dialog[open]')].pop() || document.body; // 表單開著時放進表單裡，才不會被蓋住
    if (t.parentNode !== host) host.append(t);
    t.textContent = msg; t.hidden = false;
    if (act) { const b = document.createElement('button'); b.textContent = act; b.onclick = () => { t.hidden = true; fn(); }; t.append(b); }
    toastTimer = setTimeout(() => { t.hidden = true; }, act ? 8000 : 3500);
  }
  const banner = m => { $('msg').hidden = !m; $('msg').firstElementChild.textContent = m || ''; };
  function ask(title, text, yes, no = '取消', calm = false) {
    return new Promise(res => {
      $('ask-t').textContent = title; $('ask-p').textContent = text; $('ask-yes').textContent = yes; $('ask-no').textContent = no; $('ask-yes').className = calm ? 'btn main' : 'btn bad';
      const d = $('ask'); let ok = false;
      $('ask-yes').onclick = () => { ok = true; d.close(); }; $('ask-no').onclick = () => d.close();
      d.onclose = () => res(ok); d.showModal();
    });
  }
  const every = p => [+p.km && money(+p.km) + ' 公里', +p.months && p.months + ' 個月'].filter(Boolean).join('或 ');
  const carOf = id => cars.find(c => c.id === id);
  const active = () => cars.filter(c => !c.archived);
  /* 車輛順序（v3.5）：存在每輛車的 ord，車輛頁拖拉排；停用的車固定排在最後，只在停用的車之間排 */
  const byOrd = (a, b) => !!a.archived - !!b.archived || ((a.ord ?? Infinity) - (b.ord ?? Infinity)) || (a.created || 0) - (b.created || 0);
  const nextOrd = () => cars.reduce((m, c) => c.ord != null && c.ord > m ? c.ord : m, -1) + 1;
  const scope = () => vid ? recs.filter(r => r.vid === vid) : recs.filter(r => carOf(r.vid));
  const loaded = () => ready.vehicles && ready.records;

  /* ---------- 頁首 ---------- */
  function plateHtml(v) {
    const s = v.plate || v.name;
    return `<b class="${/[^\x00-\x7f]/.test(s) ? 'zh' : ''}">${esc(s)}${L.isEv(v) ? '<i>電動車</i>' : ''}</b>`;
  }
  const PEN = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M13.5 3.5l3 3L7 16H4v-3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  function drawTop() {
    const list = active(), sel = carOf(vid);
    if (sel && sel.archived) list.push(sel);
    $('plates').innerHTML = list.length ? (list.length > 1 ? `<button class="plate all" data-car="" aria-pressed="${!vid}"><b class="zh">全部</b><span>${list.length} 輛</span></button>` : '')
      + list.map(v => `<button class="plate ${L.plateStyle(v)}" data-car="${esc(v.id)}" aria-pressed="${v.id === vid}">${plateHtml(v)}<span>${esc(v.name)}</span></button>`).join('') : '';
    $('plates').hidden = !list.length || view === 'cars'; // 車輛頁已經有清單，不再放一排車牌（v3.6）
    $('dash').hidden = loaded() && list.length > 0 && view !== 'home'; // 其他頁把頁首縮小
    if (!loaded()) { $('dash').innerHTML = '<p>讀取紀錄中…</p>'; return; }
    if (!list.length) { $('dash').innerHTML = '<p style="font-size:20px;font-weight:600">先新增第一輛車，就能開始記錄。</p><button class="btn dark" data-do="car-new">新增車輛</button>'; return; }
    let left = ''; // 選「全部」時只放「記一筆」，本月花費在首頁下方（v3.6）
    if (sel) { // v3.7：里程表可以點，直接更新目前里程（停用的車不行）
      const km = L.odoNow(sel, recs), s = String(km).split('.')[0].padStart(6, '0'); let lead = true;
      const meter = `<span class="odo n" aria-hidden="true">${[...s].map((c, i) => { if (c !== '0' || i === s.length - 1) lead = false; return `<i class="${lead ? 'z' : ''}">${c}</i>`; }).join('')}<u>公里</u></span>`;
      left = sel.archived ? `<div><span style="font-weight:600">目前里程</span>${meter.replace('aria-hidden="true"', `aria-label="${money(km)} 公里"`)}</div>`
        : `<button class="odo-go" id="odo-go" data-do="odo" aria-label="目前里程 ${money(km)} 公里，點一下更新"><span class="ol">目前里程${PEN}</span>${meter}</button>`;
    }
    const box = $('dash').querySelector('.hplan ul'), top = box && sel && box.dataset.vid === sel.id ? box.scrollTop : 0; // 重畫時留住滑到的位置（換車就回到最上面）
    $('dash').innerHTML = left + (view === 'home' && sel && !sel.archived ? homePlans(sel) : '') + '<button class="btn dark" data-do="add">記一筆</button>';
    const nb = $('dash').querySelector('.hplan ul'); if (nb && top) nb.scrollTop = top;
  }
  /* 首頁頁首的保養進度（v4.0）：深灰小板子，只放記過而且有週期的項目，已用比例高的在上面；
     板子一次看得到 3 項，其他上下滑動看；點一列跟儀表板一樣打開那一項最近一次的紀錄 */
  const HOME_ROWS = 3;
  function homePlans(v) {
    const list = L.planStatus(v, recs, L.today()).filter(p => p.state).sort((a, b) => b.used - a.used);
    if (!list.length) return '';
    const more = list.length > HOME_ROWS;
    return `<section class="hplan" aria-label="保養進度"><div class="hp-h"><strong>保養進度</strong><span>${more ? `共 ${list.length} 項，上下滑動看其他` : `共 ${list.length} 項`}</span></div>`
      + `<ul class="${more ? 'more' : ''}" data-vid="${esc(v.id)}" ${more ? 'tabindex="0" aria-label="保養進度，共 ' + list.length + ' 項，可上下捲動"' : ''}>${list.map(p => `<li><button class="hrow" data-plast="${esc(p.last.id)}" data-pitem="${esc(p.item)}" aria-label="看${esc(p.item)}最近一次的紀錄，${esc(p.text)}"><span class="hn">${esc(p.item)}</span><span class="ht ${p.state}">${esc(p.text)}</span><span class="meter" aria-hidden="true"><i class="${p.state}" style="width:${Math.max(3, Math.min(100, p.used * 100))}%"></i></span></button></li>`).join('')}</ul></section>`;
  }

  /* ---------- 紀錄列 ---------- */
  function title(r) {
    const v = carOf(r.vid);
    if (r.type === 'fuel' && r.grade === '電池月租') return r.grade;
    if (r.type === 'fuel') return (v ? L.fuelName(v) : '加油') + (r.qty ? ' ' + dec(+r.qty, 2) + ' ' + (v ? L.unit(v) : '公升') : '') + (r.grade ? '（' + r.grade + '）' : '');
    if (r.type === 'tax') return r.year + ' 年' + (L.TAXES[r.item] || '稅規費');
    return X.label(r) || L.TYPES[r.type];
  }
  /* 列表：標題是類別，小字是里程、店家、備註；三個都沒填才寫內容，免得分不出是哪一筆 */
  const recRow = (r, withDate, one) => {
    const v = carOf(r.vid), info = [L.num(r.odo) != null ? money(+r.odo) + ' 公里' : '', r.shop || r.company, L.discOf(r) != null ? '折扣 ' + money(L.discOf(r)) + ' 元' + (r.dnote ? '（' + r.dnote + '）' : '') : '', r.note].filter(Boolean);
    const sub = [withDate ? r.date : '', !vid && !one && v ? v.name : '', ...(info.length ? info : [title(r)])].filter(Boolean);
    return `<li><button class="row" data-rec="${esc(r.id)}"><strong>${r.type === 'fuel' && v ? L.fuelName(v) : L.TYPES[r.type]}</strong><span class="r n">${r.type === 'tax' && r.paid === false ? '未繳 ' : ''}${L.num(r.amount) == null ? '' : money(+r.amount) + ' 元'}</span><span class="sub">${esc(sub.join('，'))}</span></button></li>`;
  };

  /* ---------- 首頁 ---------- */
  /* 訪客匯出提醒（v3.4）：訪客模式有資料時，從上次匯出（沒匯出過就從第一次有資料那天）算起 30 天沒匯出，首頁最上面放一張提醒卡；
     按「之後再說」7 天後再出現，匯出後重新算。日期記在這台裝置的瀏覽器，沒有資料時把起算日拿掉。 */
  const GX = { since: 'vr-gexp:since', last: 'vr-gexp:last', later: 'vr-gexp:later' }, GX_DAYS = 30, GX_LATER = 7;
  function drawGuestExport() {
    const box = $('home-exp'), t = L.today(), day = k => { const v = mem.get(k); return L.isDate(v) ? v : ''; };
    let n = -1;
    if (Store.guest && loaded()) {
      if (!cars.length && !recs.length) mem.del(GX.since);
      else {
        if (!day(GX.since)) mem.set(GX.since, t);
        const last = day(GX.last), later = day(GX.later), d = L.diffDays(last || day(GX.since) || t, t);
        if (d >= GX_DAYS && !(later && later > t)) {
          n = d;
          box.innerHTML = `<h3>${last ? `已經 ${n} 天沒匯出 Excel` : `用訪客模式 ${n} 天了，還沒匯出過 Excel`}</h3><p>訪客模式的紀錄只存在這台裝置。iPhone 太久沒打開這個網站，可能會清掉這些資料，清掉就救不回來。匯出一份 Excel 存起來比較安全。</p><div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn main" href="#excel">去匯出 Excel</a><button class="btn" id="gx-later">之後再說</button></div>`;
          $('gx-later').onclick = () => { mem.set(GX.later, L.addDays(t, GX_LATER)); drawHome(); toast(`好，${GX_LATER} 天後再提醒你匯出。`); };
        }
      }
    }
    box.hidden = n < 0;
  }
  /* 首頁和儀表板共用（v3.6）：花費都放本月、今年、全部，最近紀錄都放 5 筆 */
  const RECENT = 5;
  function spentHtml(list, t) {
    const one = (n, what) => `<div><div class="big">${money(n)} <small>元</small></div><span class="mute">${what}</span></div>`;
    list = list.filter(r => !L.isOdo(r)); // 「里程」不算花費，也不算筆數（v3.7）
    return `<div class="fit"><div class="pair trio">${one(L.sum(list.filter(r => r.date.startsWith(t.slice(0, 7))), L.cost), '本月')}${one(L.sum(list.filter(r => r.date.startsWith(t.slice(0, 4))), L.cost), '今年')}${one(L.sum(list, L.cost), '全部 ' + money(list.length) + ' 筆')}</div></div>`;
  }
  function drawHome() {
    drawGuestExport();
    const many = recs.length >= L.REC_WARN, gx = !$('home-exp').hidden;
    if (many && gx) $('home-exp').querySelector('p').insertAdjacentHTML('afterend', `<p>紀錄也已經有 ${money(recs.length)} 筆，匯出後可以把不需要的舊紀錄刪掉，網站打開會比較快。</p>`); // 兩個原因併成一張卡
    $('home-note').hidden = !many || gx;
    if (many && !gx) $('home-note').innerHTML = `<h3>紀錄已經有 ${money(recs.length)} 筆</h3><p>${Store.guest ? '訪客模式的紀錄只存在這台裝置，建議到設定頁匯出一份備份，再把不需要的舊紀錄刪掉，網站打開會比較快。' : '建議到設定頁匯出一份備份，再把不需要的舊紀錄刪掉，網站打開會比較快，也比較不會用完每天的免費額度。'}</p><a class="btn" href="#excel">去匯出 Excel</a>`;
    /* 選一輛車時，保養已經在頁首的「保養進度」板子上，這裡只列稅規費、驗車、保險、排氣（v4.6）；選「全部」照舊全部列 */
    const t = L.today(), one = carOf(vid), all = (one ? [one] : active()).flatMap(v => L.reminders(v, recs, t)), list = one ? all.filter(m => m.kind !== 'service') : all;
    const except = one && all.some(m => m.kind === 'service' && m.state !== 'later') ? '除了保養，' : ''; // 板子上有快到或超過的，就不能只說「沒有要處理的事」
    const rank = { over: 0, now: 1, later: 2 }; list.sort((a, b) => rank[a.state] - rank[b.state] || (a.sort < b.sort ? -1 : 1));
    drawHome.list = list;
    const urgent = list.filter(m => m.state !== 'later'), show = allDue ? list : list.slice(0, Math.max(urgent.length, 5));
    const none = !urgent.length && list.length ? '<p style="margin-bottom:12px">' + except + '目前沒有要馬上處理的事，接下來是這些：</p>' : '';
    $('due').innerHTML = !cars.length ? '<div class="empty"><h3>這裡會列出快到期的事</h3><p>新增車輛並填出廠年月、發照日期後，網站會算出牌照稅、公路養管費、排氣定檢和驗車的時間。</p></div>'
      : one && one.archived ? '<p class="mute">這輛車已停用，不再提醒。</p>'
      : !list.length && all.length ? `<p class="mute">${except}目前沒有要提醒的事。</p>`
      : !list.length ? '<div class="empty"><h3>還沒有可以提醒的項目</h3><p>到「車輛」補上出廠年月、發照日期和保養週期，並記一次保養，就會開始計算。</p></div>'
        : none + `<ul class="list">${show.map((m, i) => `<li><button class="row" data-due="${i}"><strong>${esc(m.title)}</strong><span class="tag ${m.state}">${esc(m.text)}</span><span class="sub">${esc([vid ? '' : carOf(m.vid).name, m.sub].filter(Boolean).join('，'))}</span></button></li>`).join('')}</ul>` + (list.length > show.length ? `<button class="btn" data-do="all-due" style="margin-top:14px">再看 ${list.length - show.length} 項</button>` : '');
    const s = scope(), y = t.slice(0, 4), m = t.slice(0, 7);
    $('spent').innerHTML = spentHtml(s, t);
    const last = [...s].filter(r => !L.isOdo(r)).sort(L.byDate).reverse().slice(0, RECENT); // 最近 5 筆不放「里程」，免得擠掉加油保養（v3.7）
    $('recent').innerHTML = last.length ? `<ul class="list">${last.map(r => recRow(r, true)).join('')}</ul>` : '<p class="mute">還沒有紀錄。</p>';
  }

  /* ---------- 紀錄 ---------- */
  function drawLog() {
    const ys = [...new Set(scope().map(r => r.date.slice(0, 4)))].sort().reverse(), cur = $('f-year').value;
    const html = '<option value="">全部年份</option>' + ys.map(y => `<option>${esc(y)}</option>`).join('');
    if ($('f-year').dataset.h !== html) { $('f-year').innerHTML = html; $('f-year').dataset.h = html; $('f-year').value = ys.includes(cur) ? cur : ''; }
    const q = $('q').value.trim().toLowerCase(), ty = $('f-type').value, y = $('f-year').value;
    const list = scope().filter(r => (!ty || r.type === ty) && (!y || r.date.startsWith(y)) && (!q || [title(r), r.shop, r.note, r.dnote, r.company, ...(r.lines || []).map(l => l.item + ' ' + l.note), L.TYPES[r.type]].join(' ').toLowerCase().includes(q))).sort(L.byDate).reverse();
    $('log-sum').textContent = list.length ? `共 ${list.length} 筆，花費 ${money(L.sum(list, L.cost))} 元` : '';
    if (!list.length) { $('log-list').innerHTML = `<div class="empty"><h3>${scope().length ? '找不到符合的紀錄' : '還沒有紀錄'}</h3><p>${scope().length ? '換個關鍵字，或把類別、年份改回全部。' : '按「記一筆」，從下一次加油開始記。'}</p></div>`; return; }
    let day = '', out = '';
    for (const r of list.slice(0, shown)) {
      const k = r.date;
      if (k !== day) { out += (day ? '</ul>' : '') + `<div class="day n">${k.replace(/-/g, '/')}</div><ul class="list">`; day = k; }
      out += recRow(r);
    }
    $('log-list').innerHTML = out + '</ul>' + (list.length > shown ? `<button class="btn" data-do="more" style="margin-top:16px">再顯示 ${Math.min(60, list.length - shown)} 筆</button>` : '');
  }

  /* ---------- 統計 ---------- */
  function drawStats() {
    const t = L.today(), y = +t.slice(0, 4), R = $('range').value;
    let s = scope(), months;
    if (R === '12') { months = L.lastMonths(t, 12); s = s.filter(r => r.date.slice(0, 7) >= months[0] && r.date.slice(0, 7) <= months[11]); }
    else if (R !== 'all') { const yy = R === 'y0' ? y : y - 1; months = Array.from({ length: 12 }, (_, i) => yy + '-' + String(i + 1).padStart(2, '0')); s = s.filter(r => +r.date.slice(0, 4) === yy); }
    if (!s.length) { $('stats').innerHTML = '<div class="empty"><h3>這段期間沒有紀錄</h3><p>換一段期間，或先記幾筆再回來看。</p></div>'; return; }
    let keys = months, name = k => +k.slice(5) + '月', full = k => k.replace('-', ' 年 ') + ' 月';
    if (!keys) { const a = [...new Set(s.map(r => r.date.slice(0, 4)))].sort(); keys = Array.from({ length: +a[a.length - 1] - +a[0] + 1 }, (_, i) => String(+a[0] + i)); name = k => k; full = k => k + ' 年'; }
    const val = keys.map(k => L.sum(s.filter(r => r.date.startsWith(k)), L.cost)), max = Math.max(...val, 1), total = L.sum(s, L.cost);
    const cat = L.SPEND.map(k => [L.TYPES[k], L.sum(s.filter(r => r.type === k), L.cost)]).filter(c => c[1] > 0).sort((a, b) => b[1] - a[1]);
    const who = vid ? cars.filter(c => c.id === vid) : cars.filter(c => s.some(r => r.vid === c.id));
    const rows = who.map(v => { const e = L.economy(v, s), p = L.perKm(v, s); return [v.name, money(L.sum(s.filter(r => r.vid === v.id), L.cost)), p ? money(p.km) : '', p ? dec(p.value, 2) : '', e.avg ? dec(e.avg) + ' ' + e.unit : '']; });
    const step = keys.length > 8 && innerWidth < 600 ? 2 : 1;
    $('stats').innerHTML = `
      <div><h3>${R === 'all' ? '每年' : '每月'}花費</h3><div class="pair" style="margin:8px 0 6px"><div class="big">${money(total)} <small>元</small></div></div>
        <p class="read" id="bar-read">點長條看金額</p>
        <div class="bars">${keys.map((k, i) => `<button data-bar="${esc(full(k))}：${money(val[i])} 元" aria-label="${esc(full(k))} ${money(val[i])} 元"><i style="height:${val[i] ? Math.max(1, val[i] / max * 100) : 0}%"></i></button>`).join('')}</div>
        <div class="xs">${keys.map((k, i) => `<span>${i % step ? '' : name(k)}</span>`).join('')}</div>
        <details><summary>看數字表格</summary><div class="scroll"><table class="n"><tr><th>期間</th><th>花費（元）</th></tr>${keys.map((k, i) => `<tr><td>${full(k)}</td><td>${money(val[i])}</td></tr>`).join('')}</table></div></details></div>
      <div><h3 style="margin-bottom:12px">花在哪裡</h3><div class="hb">${cat.map(c => `<span>${c[0]}</span><i style="width:${c[1] / cat[0][1] * 100}%"></i><b class="n">${money(c[1])} 元，${c[1] / total < .01 ? '不到 1' : Math.round(c[1] / total * 100)}%</b>`).join('')}</div></div>
      <div id="eco"></div>
      <div><h3 style="margin-bottom:8px">每輛車的成本</h3><div class="scroll"><table class="n"><tr><th>車輛</th><th>花費（元）</th><th>里程（公里）</th><th>每公里（元）</th><th>平均油耗</th></tr>${rows.map(r => '<tr>' + r.map(c => `<td>${esc(c || '資料不足')}</td>`).join('') + '</tr>').join('')}</table></div>
        <p class="small mute" style="margin-top:8px">里程用這段期間第一筆和最後一筆的差距計算；油耗用兩次加滿之間的里程計算。</p></div>`;
    drawEco(s);
  }
  function drawEco(s) {
    const box = $('eco'), v = carOf(vid) || (active().length === 1 ? active()[0] : null);
    if (!box) return;
    if (!v) { box.innerHTML = '<h3>油耗變化</h3><p class="mute">在上方選一輛車，就會畫出油耗變化。</p>'; return; }
    const e = L.economy(v, s), p = e.list;
    if (p.length < 2) { box.innerHTML = '<h3>油耗變化</h3><p class="mute">至少要有三次加滿並填里程的紀錄，才畫得出變化。</p>'; return; }
    box.innerHTML = `<h3>${L.isEv(v) ? '電耗' : '油耗'}變化</h3><p class="read" id="eco-read">平均 ${dec(e.avg)} ${e.unit}</p><svg role="img" aria-label="油耗折線圖，平均 ${dec(e.avg)} ${e.unit}"></svg><details><summary>看數字表格</summary><div class="scroll"><table class="n"><tr><th>日期</th><th>里程（公里）</th><th>${L.unit(v)}</th><th>${e.unit}</th></tr>${p.map(x => `<tr><td>${x.date}</td><td>${money(x.km)}</td><td>${dec(x.qty, 2)}</td><td>${dec(x.value)}</td></tr>`).join('')}</table></div></details>`;
    const svg = box.querySelector('svg'), W = svg.clientWidth || 600, H = 210, l = 40, r = 14, top = 12, b = 26;
    let lo = Math.min(...p.map(x => x.value)), hi = Math.max(...p.map(x => x.value)); const padd = Math.max((hi - lo) * .15, hi * .03); lo = Math.max(0, lo - padd); hi += padd;
    const t0 = p[0].date, span = Math.max(1, L.diffDays(t0, p[p.length - 1].date)), X_ = x => l + L.diffDays(t0, x.date) / span * (W - l - r), Y = n => top + (hi - n) / (hi - lo) * (H - top - b);
    svg.innerHTML = [0, .5, 1].map(k => { const n = lo + (hi - lo) * k; return `<line x1="${l}" x2="${W - r}" y1="${Y(n)}" y2="${Y(n)}" stroke="var(--line)"/><text x="${l - 6}" y="${Y(n) + 4}" text-anchor="end">${dec(n)}</text>`; }).join('')
      + `<path d="M${p.map(x => X_(x).toFixed(1) + ' ' + Y(x.value).toFixed(1)).join('L')}" fill="none" stroke="var(--line-chart)" stroke-width="2"/>`
      + (p.length < 40 ? p.map(x => `<circle cx="${X_(x)}" cy="${Y(x.value)}" r="4" fill="var(--line-chart)" stroke="var(--bg)" stroke-width="2"/>`).join('') : '')
      + `<text x="${l}" y="${H - 6}">${t0.replace(/-/g, '/')}</text><text x="${W - r}" y="${H - 6}" text-anchor="end">${p[p.length - 1].date.replace(/-/g, '/')}</text><circle id="eco-dot" r="6" fill="var(--ink)" stroke="var(--bg)" stroke-width="2" visibility="hidden"/>`;
    svg.onpointermove = svg.onpointerdown = ev => {
      const px = ev.clientX - svg.getBoundingClientRect().left, x = p.reduce((a, c) => Math.abs(X_(c) - px) < Math.abs(X_(a) - px) ? c : a), d = $('eco-dot');
      d.setAttribute('cx', X_(x)); d.setAttribute('cy', Y(x.value)); d.setAttribute('visibility', 'visible');
      $('eco-read').textContent = `${x.date}：${dec(x.value)} ${e.unit}（${money(x.km)} 公里，${dec(x.qty, 2)} ${L.unit(v)}）`;
    };
  }

  /* ---------- 車輛 ---------- */
  /* 儀表板的保養進度條（v3.6）：照車輛設定的順序；綠＝還早、橘＝快到、紅＝超過，旁邊寫還剩多少；
     公里和月數都有時只畫一條（用比較快到的）；沒設週期不畫條、只寫用了多久；
     點一列打開這一項最近一次更換的那筆紀錄（v3.8，停用的車也能點），視窗裡標出這一項、可以「記一筆新的」 */
  function planHtml(v, t) {
    const all = L.planStatus(v, recs, t), on = all.filter(p => p.last), off = all.filter(p => !p.last);
    const used = p => [p.run != null ? money(p.run) + ' 公里' : '', p.days >= 0 ? p.days + ' 天' : ''].filter(Boolean).join('、');
    const one = p => {
      const head = `<span class="ph"><strong>${esc(p.item)}</strong>${p.state ? `<span class="tag ${p.state}">${esc(p.text)}</span>` : '<span class="small mute">沒設週期</span>'}</span>`;
      const bar = p.state ? `<span class="meter big" role="img" aria-label="${esc(p.item)}已用 ${Math.round(Math.min(1, p.used) * 100)}%，${esc(p.text)}"><i class="${p.state}" style="width:${Math.max(3, Math.min(100, p.used * 100))}%"></i></span>` : '';
      const sub = `<span class="small mute">已用 ${used(p) || '0 天'}（${p.last.date} 更換）${p.state ? '，每 ' + every(p) + (p.both ? '，先到為準' : '') : ''}</span>`;
      return `<li><button class="prow" data-plast="${esc(p.last.id)}" data-pitem="${esc(p.item)}" aria-label="看${esc(p.item)}最近一次的紀錄（${p.last.date}），${esc(p.state ? p.text : '沒設週期')}">${head}${bar}${sub}</button></li>`;
    };
    return (on.length ? `<p class="small mute" style="margin:0 0 4px">點一列看最近一次的紀錄</p><ul class="plans">${on.map(one).join('')}</ul>` : '')
      + (off.length ? `<p class="small mute">還沒記過，記一次後開始追蹤：${esc(off.map(p => p.item).join('、'))}</p>` : '')
      + (L.listOf(v).some(p => !p.on) ? `<p class="small mute">不追蹤、只做紀錄：${esc(L.listOf(v).filter(p => !p.on).map(p => p.item).join('、'))}</p>` : '');
  }
  /* 車輛頁（v3.5）：清單只放車名和車牌，右邊「修改」和 ≡（拖拉排順序）；點車名進到那一輛的儀表板（#cars/<編號>） */
  const GRIP = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function drawCars() {
    const one = carPage && carOf(carPage);
    if (carPage && !one) { carPage = ''; history.replaceState(null, '', '#cars'); }
    const over = cars.length >= L.CAR_MAX;
    $('cars-head').hidden = !!one;
    document.querySelector('#cars-head [data-do=car-new]').disabled = over;
    $('cars-full').hidden = !over || !!one; $('cars-full').textContent = over ? full() : '';
    if (one) { $('cars').innerHTML = carDash(one); return; }
    const on = active(), off = cars.filter(c => c.archived), ae = document.activeElement;
    const fg = ae && $('cars').contains(ae) && ae.closest('[data-grip]'), keep = carMark && Date.now() < carMark.t ? carMark : fg && { key: fg.closest('[data-sort]').dataset.sort, j: fg.dataset.grip, t: 0 }; // 重畫後焦點和「剛移過」的亮光留在原處
    const grp = (list, key) => `<ul class="cars" data-sort="${key}">${list.map((v, i) => `<li data-crow="${i}"><a class="go" href="#cars/${encodeURIComponent(v.id)}"><strong>${esc(v.name)}</strong>${v.plate ? `<span class="n">${esc(v.plate)}</span>` : ''}</a><button class="btn" data-edit="${esc(v.id)}" aria-label="修改${esc(v.name)}">修改</button>${list.length > 1 ? `<button type="button" class="grip ds-handle" data-grip="${i}" title="按住拖拉排順序" aria-label="移動「${esc(v.name)}」，現在第 ${i + 1} 輛，共 ${list.length} 輛。按住拖拉，或用上下鍵移動">${GRIP}</button>` : ''}</li>`).join('')}</ul>`;
    $('cars').innerHTML = cars.length ? `<p class="hint">點車名看那一輛的提醒、保養進度和花費。${cars.length > 1 ? '按住右邊的 ≡ 拖拉排順序，頁首選車和選單也照這個順序。' : ''}</p>`
      + (on.length ? grp(on, 'on') : '') + (off.length ? `<h3 class="cars-off">已停用</h3>${grp(off, 'off')}` : '')
      : '<div class="empty"><h3>還沒有車輛</h3><p>每輛車分開記錄，提醒也會照車種和車齡計算。</p><button class="btn main" data-do="car-new">新增車輛</button></div>';
    const g = keep && document.querySelector(`#cars [data-sort="${keep.key}"] [data-grip="${keep.j}"]`);
    if (g) { if (fg || keep.t) g.focus({ preventScroll: true }); if (keep.t) g.closest('[data-crow]').classList.add('moved'); }
  }
  /* 目前里程和是哪天記的（v3.7）：「12,345 公里（12/27 更新）」，今年以外的寫年份；只有起始里程就不寫日期 */
  const md = d => (d.slice(0, 4) === L.today().slice(0, 4) ? '' : d.slice(0, 4) + '/') + +d.slice(5, 7) + '/' + +d.slice(8);
  const odoFact = v => { const o = L.odoInfo(v, recs); return money(o.km) + ' 公里' + (o.rec ? '（' + md(o.rec.date) + ' 更新）' : ''); };
  /* 一輛車的儀表板：基本資料、提醒、保養進度、花費、最近紀錄 */
  function carDash(v) {
    const t = L.today(), mine = recs.filter(r => r.vid === v.id), y = t.slice(0, 4);
    const facts = [L.KIND[v.kind] + '，' + L.POWER[v.power] + (v.cc ? '，' + v.cc + 'cc' : ''), v.made ? '出廠 ' + v.made : '', v.reg ? '發照 ' + v.reg : '', odoFact(v)].filter(Boolean);
    const rank = { over: 0, now: 1, later: 2 }, due = v.archived ? [] : L.reminders(v, recs, t).filter(m => m.kind !== 'service').sort((a, b) => rank[a.state] - rank[b.state] || (a.sort < b.sort ? -1 : 1));
    drawCars.due = due;
    const last = [...mine].filter(r => !L.isOdo(r)).sort(L.byDate).reverse().slice(0, RECENT), plans = planHtml(v, t);
    return `<p style="margin:0 0 6px"><a class="link" href="#cars">‹ 全部車輛</a></p>
      <div class="dash1">
      <div class="head" style="margin:0"><div><h2 style="margin:0">${esc(v.name)}${v.plate ? '　<span class="n">' + esc(v.plate) + '</span>' : ''}</h2><div class="facts mute">${facts.map(f => `<span>${esc(f)}</span>`).join('')}</div></div>
        <div class="acts">${v.archived ? '' : '<button class="btn main" data-do="add-here">記一筆</button><button class="btn" data-do="odo-here">更新里程</button>'}<button class="btn" data-edit="${esc(v.id)}">修改</button></div></div>
      ${v.archived ? '<p class="hint warn">這輛車已停用：紀錄都留著，但不再提醒。要再用的話按「修改」，取消勾選「已賣掉或報廢」。</p>' : !v.made || !v.reg ? '<p class="hint warn">還沒填出廠年月或發照日期，驗車和排氣定檢不會提醒。</p>' : ''}
      ${v.archived ? '' : `<section><h3>提醒</h3>${due.length ? `<ul class="list">${due.map((m, i) => `<li><button class="row" data-cdue="${i}"><strong>${esc(m.title)}</strong><span class="tag ${m.state}">${esc(m.text)}</span><span class="sub">${esc(m.sub || '')}</span></button></li>`).join('')}</ul>` : '<p class="mute">目前沒有要提醒的事。</p>'}</section>`}
      <section><h3>保養進度</h3>${plans || '<p class="mute">還沒有保養項目，按「修改」新增。</p>'}</section>
      <section><h3>花費</h3>${spentHtml(mine, t)}</section>
      <section><h3>最近紀錄</h3>${last.length ? `<ul class="list">${last.map(r => recRow(r, true, true)).join('')}</ul>` + (mine.length > last.length ? `<button class="btn" data-do="log-here" style="margin-top:14px">看這輛的全部 ${money(mine.length)} 筆紀錄</button>` : '') : '<p class="mute">還沒有紀錄。</p>'}</section>
      </div>`;
  }
  /* 拖拉放開：照新的順序把每輛車的 ord 重新編號，只存有變的（最多 20 輛），8 秒內可以復原 */
  async function moveCar(box, i, j) {
    const key = box.dataset.sort, on = active(), off = cars.filter(c => c.archived), grp = key === 'off' ? off : on;
    if (i === j || !grp[i] || j < 0 || j >= grp.length) return;
    const [m] = grp.splice(i, 1); grp.splice(j, 0, m);
    const now = Date.now(), changed = [...on, ...off].map((c, k) => c.ord === k ? null : { ...c, ord: k, updated: now }).filter(Boolean);
    const before = changed.map(c => carOf(c.id));
    cars = [...on, ...off].map(c => changed.find(x => x.id === c.id) || c);
    carMark = { key, j, t: Date.now() + 1200 }; draw();
    const g = document.querySelector(`#cars [data-sort="${key}"] [data-grip="${j}"]`);
    if (g) g.closest('[data-crow]').scrollIntoView({ block: 'nearest' });
    setTimeout(() => { const r = document.querySelector(`#cars [data-sort="${key}"] [data-crow="${j}"]`); if (r) r.classList.remove('moved'); }, 1250);
    try {
      await saveMany(changed.map(c => ['vehicles', c.id, c]));
      toast('已調整順序', '復原', async () => {
        try { await saveMany(before.map(c => ['vehicles', c.id, c])); cars = cars.map(c => before.find(x => x.id === c.id) || c).sort(byOrd); draw(); toast('已復原順序'); } catch (e) { toast(why(e)); }
      });
    } catch (e) { toast(why(e)); }
  }

  /* ---------- 匯出頁 ---------- */
  function drawExcel() {
    const h = '<option value="">全部車輛</option>' + cars.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('');
    if ($('x-car').dataset.h !== h) { const c = $('x-car').value; $('x-car').innerHTML = h; $('x-car').dataset.h = h; $('x-car').value = carOf(c) ? c : ''; }
    $('x-go').disabled = !loaded() || !cars.length;
  }

  const DRAW = { home: drawHome, log: drawLog, stats: drawStats, cars: drawCars, excel: drawExcel };
  function draw() {
    if (sorting()) { needDraw = true; return; } // 拖拉排序中：放完再畫（v5.4）
    if (loaded() && vid && !carOf(vid)) vid = '';
    if (loaded() && !vid && active().length === 1) vid = active()[0].id;
    drawTop();
    for (const v of VIEWS) $('v-' + v).hidden = v !== view || !loaded();
    document.querySelectorAll('nav a').forEach(a => a.hash === '#' + view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    if (loaded()) {
      drawnDay = L.today(); DRAW[view]();
      if (wantAdd) {
        wantAdd = false;
        history.replaceState(null, '', location.pathname + location.search + '#home');
        if (!$('rec').open && !$('car').open) (active().length ? openRec({}) : openCar());
      }
    }
  }
  function route() {
    const [h, id = ''] = location.hash.slice(1).split('/');
    if (h === 'add') { view = 'home'; wantAdd = true; }
    else view = VIEWS.includes(h) ? h : 'home';
    try { carPage = view === 'cars' ? decodeURIComponent(id) : ''; } catch (e) { carPage = ''; }
    shown = 60; draw();
  }

  /* ---------- 記一筆 ---------- */
  const inp = (id, label, val, attr = '', hint = '') => `<label>${label}<input id="${id}" value="${esc(val ?? '')}" ${attr}>${hint}</label>`;
  const NUM = 'type="number" inputmode="decimal" min="0" step="any"';
  const chips = (key, list, on, multi) => `<div class="chips" data-chips="${key}" ${multi ? 'data-multi' : ''}>${list.map(o => { const [k, n] = Array.isArray(o) ? o : [o, o]; return `<button type="button" data-v="${esc(k)}" aria-pressed="${multi ? (on || []).includes(k) : on === k}">${esc(n)}</button>`; }).join('')}</div>`;

  function openRec(r) {
    form = { date: L.today(), full: true, gap: false, paid: true, ...r, isNew: !r.id };
    if (!form.vid) form.vid = vid || (carOf(mem.get('lastCar')) && !carOf(mem.get('lastCar')).archived ? mem.get('lastCar') : active()[0].id);
    if (!form.type) form.type = 'fuel';
    if (L.hasDisc(form)) { form.amount = form.gross; form.dopen = true; } // v5.6 有折扣的舊紀錄：金額欄放原價、折扣欄打開
    if (form.isNew) recall();
    drawForm(); if (!$('rec').open) $('rec').showModal(); else $('rec-b').scrollTop = 0;
    if (form.focus) form.was = snap();
    const hit = form.focus && $('rec-b').querySelector('.line.hit'); if (hit) hit.scrollIntoView({ block: 'nearest' });
  }
  /* 從保養進度打開的那筆，上面的「記一筆新的○○」：改過還沒儲存就先問一次再離開（v4.6） */
  async function recAgain() {
    const me = form, fo = me && me.focus, v = fo && carOf(fo.vid); if (!v || v.archived) return;
    if (snap() !== me.was && !await ask('剛才改的還沒儲存', `現在記一筆新的「${fo.item}」，這筆剛才改的內容不會存下來。`, '不存，記新的', '繼續改')) return;
    if (form === me) openRec({ type: 'service', items: [fo.item], vid: v.id });
  }
  /* 表單現在的內容，跟剛打開時的比就知道有沒有改過（從保養進度打開的都是保養維修，只比這一類會存的欄位）。
     正在填的那一項也算；只按了「修改」或「新增一項」、什麼都沒填不算 */
  function snap() {
    const f = readForm(), d = f.draft, idle = d && d.at == null && !d.pick && d.amount === '' && !d.note.trim();
    return JSON.stringify([f.type, f.vid, f.date, f.odo, f.amount, f.shop, f.note, idle ? f.lines : linesNow(), f.dopen ? [f.disc, f.dval, f.dnote] : null]);
  }
  /* 帶入同一輛車、同一類上次的店家和油品 */
  function recall() {
    const last = recs.filter(r => r.vid === form.vid && r.type === form.type).sort(L.byDate).pop(), v = carOf(form.vid);
    if (form.type !== 'insurance' && form.type !== 'tax' && !form.shop) form.shop = last && form.type !== 'other' ? last.shop || '' : '';
    if (form.type === 'fuel') { const g = L.GRADES[L.isEv(v) ? 'ev' : 'fuel']; form.grade = last && g.includes(last.grade) ? last.grade : v.power === 'diesel' ? '柴油' : g[L.isEv(v) ? 0 : 1]; }
    if (form.type === 'insurance') { form.company = form.company || (last && last.company) || ''; form.start = form.start || form.date; form.end = form.end || L.addMonths(form.start, 12); }
    if (form.type === 'tax') { form.year = form.year || +form.date.slice(0, 4); form.item = L.TAXES[form.item] ? form.item : v.kind === 'moto' && +v.cc <= 150 || +form.date.slice(5, 7) > 5 ? 'road' : 'plate'; }
    if (form.type === 'other' && !L.OTHERS.includes(form.item)) form.item = '停車';
  }
  /* ---------- 保養明細 ----------
     form.lines 已加入的項目；form.draft 正在填的那一項（at＝修改第幾項，null＝新增）；form.auto＝總金額照項目加總 */
  const CUSTOM = '*custom', TRACK = '*track'; // 其他（不在保養項目裡）、新增保養項目
  const tidy = s => String(s || '').trim().replace(/[、,，:：;；]/g, ' '); // 這些符號在 Excel 用來分隔
  const blank = () => ({ at: null, pick: '', name: '', km: '', months: '', amount: '', note: '' });
  const toDraft = (l, at) => ({ at, pick: l.custom ? CUSTOM : l.item, name: l.custom ? l.item : '', amount: l.amount ?? '', note: l.note || '' });
  function initLines() {
    const f = form; if (f.lines && f.draft !== undefined) return;
    f.lines = f.isNew ? [] : L.fixLines(L.linesOf(f), L.serviceItems(carOf(f.vid)));
    const pre = f.isNew && (f.items || []).find(x => L.serviceItems(carOf(f.vid)).includes(x)); // 從提醒或進度條點進來：第一項先選好（v3.6）
    f.draft = f.lines.length ? null : { ...blank(), pick: pre || '' };
    const s = L.lineSum(f.lines); f.auto = L.num(f.amount) == null || s === +f.amount;
    if (f.auto) f.amount = s ?? '';
  }
  const draftLine = d => L.cleanLine({ item: d.pick === CUSTOM ? d.name : d.pick === TRACK ? tidy(d.name) : d.pick, amount: d.amount, note: d.note, custom: d.pick === CUSTOM });
  /* 連同正在填的那一項一起算，畫面上的總金額就是會存進去的數字 */
  function linesNow() {
    const f = form, a = f.lines.map(l => ({ ...l })), d = f.draft;
    if (d) { const l = draftLine(d); if (d.at == null) a.push(l); else a[d.at] = l; }
    return a;
  }
  /* 把正在填的那一項收進清單；回傳錯誤文字，沒問題回傳空字串 */
  function commit(need) {
    const f = form, d = f.draft; if (!d) return '';
    const l = draftLine(d);
    if (!l.item) {
      if (!need && d.at == null && !d.pick && l.amount == null && !l.note) { f.draft = null; return ''; }
      return d.pick ? '請填項目名稱。' : '請先選擇保養項目。';
    }
    if (d.amount !== '' && !(l.amount >= 0)) return '項目金額請填 0 以上的數字。';
    if (d.pick === TRACK) {
      const v = carOf(f.vid);
      if (l.item === L.LABOR || l.item === '其他' || tracks(f, v).some(p => p.item === l.item)) return `「${l.item}」已經在選單裡，直接選它就好。`;
      if (slots(f, v) < 1) return `這輛車的保養項目已經有 ${L.ITEM_MAX} 個。`;
      const p = { item: l.item, km: Math.max(0, L.num(d.km) || 0), months: Math.max(0, Math.round(L.num(d.months) || 0)), on: true };
      f.newPlans = [...(f.newPlans || []), p]; addPlan(v, p);
    }
    if (d.at == null) f.lines.push(l); else f.lines[d.at] = l;
    f.draft = null; return '';
  }
  /* v3.2 記一筆新增的保養項目：按「儲存這一項」就馬上加進車輛清單（不用等儲存整筆），車輛設定看得到、刪得掉；附「復原」 */
  async function addPlan(v, p) {
    const now = carOf(v.id) || v; if (L.listOf(now).some(q => q.item === p.item)) return;
    try { await save('vehicles', { ...L.withList(now, [...L.listOf(now), p]), updated: Date.now() }); }
    catch (e) { toast(why(e) + ' 這一項會在按「儲存整筆」時再存一次。'); return; }
    toast(`已加進「${now.name}」的保養項目：${p.item}`, '復原', () => dropPlan(v.id, p.item));
  }
  async function dropPlan(vid, item) {
    const v = carOf(vid); if (!v) return;
    if (form && form.vid === vid) {
      readForm(); form.newPlans = (form.newPlans || []).filter(p => p.item !== item);
      if (form.lines) form.lines = form.lines.map(l => !l.custom && l.item === item ? { ...l, custom: true } : l);
      if (form.draft && form.draft.pick === item) form.draft = { ...form.draft, pick: CUSTOM, name: item };
    }
    const map = { [item]: null }, changed = recs.map(r => L.retag(r, v, map)).filter(Boolean), now = Date.now();
    try { await saveMany([['vehicles', v.id, { ...L.withList(v, L.listOf(v).filter(p => p.item !== item)), updated: now }], ...changed.map(r => ['records', r.id, { ...r, updated: now }])]); toast(`已從「${v.name}」的保養項目拿掉：${item}`); }
    catch (e) { toast(why(e)); }
    if (form && form.vid === vid && $('rec').open) drawForm();
  }
  const lineErr = m => { const e = $('line-err') || $('rec-err'); e.textContent = m; e.scrollIntoView({ block: 'nearest' }); };
  function lineDo(act, i) {
    readForm(); const f = form;
    if (act === 'save') { const m = commit(true); if (m) return lineErr(m); }
    else if (act === 'cancel') f.draft = null;
    else if (act === 'del') { f.lines.splice(f.draft.at, 1); f.draft = f.lines.length ? null : blank(); }
    else if (act === 'drop') { // v3.2 每一行直接刪除，附「復原」
      const [l] = f.lines.splice(i, 1), me = f;
      if (f.draft && f.draft.at != null) { if (f.draft.at === i) f.draft = null; else if (f.draft.at > i) f.draft.at--; }
      toast('已刪除這一項：' + l.item, '復原', () => { if (form !== me) return; readForm(); me.lines.splice(Math.min(i, me.lines.length), 0, l); if (me.draft && me.draft.at != null && me.draft.at >= i) me.draft.at++; total(); drawForm(); });
    }
    else { const m = commit(false); if (m) return lineErr(m); f.draft = act === 'edit' ? toDraft(f.lines[i], i) : blank(); }
    total(); drawForm();
    const to = f.draft ? $('l-item') : $('rec-b').querySelector('[data-line=add]'); if (to) { to.focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest' }); }
  }
  function total() { const f = form; if (f.type === 'service' && f.auto) { f.amount = L.lineSum(linesNow()) ?? ''; if ($('r-amount')) $('r-amount').value = f.amount; } }
  /* 保養項目＝這輛車的項目（照車輛設定的順序）＋這次剛加、還沒存到車輛的 */
  const tracks = (f, v) => { const a = L.listOf(v); return [...a, ...(f.newPlans || []).filter(p => !a.some(q => q.item === p.item))]; };
  const slots = (f, v) => L.ITEM_MAX - tracks(f, v).length;
  function lineBox(f, v) {
    const d = f.draft, all = tracks(f, v), names = all.filter(p => p.on).map(p => p.item), offs = all.filter(p => !p.on).map(p => p.item), left = slots(f, v);
    if (d && d.pick && ![CUSTOM, TRACK, L.LABOR, ...names, ...offs].includes(d.pick)) names.push(d.pick);
    const opt = (k, t = k) => `<option value="${esc(k)}" ${d.pick === k ? 'selected' : ''}>${esc(t)}</option>`, group = (t, a) => a ? `<optgroup label="${t}">${a}</optgroup>` : '';
    const editor = () => {
      const p = all.find(x => x.item === d.pick), own = d.pick === CUSTOM || d.pick === TRACK;
      const hint = d.pick === CUSTOM ? '只做紀錄，不追蹤里程和期限。' : d.pick === TRACK ? '會加進這輛車的保養項目並追蹤提醒。週期可以先空白，之後到「車輛」補；只想看用了多久也可以都不填。' : p && !p.on ? '這一項沒有追蹤，只做紀錄。要提醒的話到「車輛」勾「追蹤」。' : p ? every(p) ? `每 ${every(p)}提醒一次。` : '沒設週期，會顯示用了多久。' : '';
      return `<li class="draft" data-draft><label>項目<select id="l-item"><option value="">選擇項目</option>${group('保養項目', names.map(k => opt(k)).join('') + (left > 0 || d.pick === TRACK ? opt(TRACK, '＋ 新增保養項目') : ''))}${group('不追蹤', offs.map(k => opt(k)).join('') + opt(L.LABOR) + opt(CUSTOM, '其他'))}</select></label>
        <button type="button" class="link small" data-line="manage">管理保養項目（改名、刪除、追蹤）</button>
        ${own ? inp('l-name', '項目名稱', d.name, 'maxlength="20" autocomplete="off"') : ''}${d.pick === TRACK ? `<div class="g2">${inp('l-km', '每幾公里提醒', d.km, NUM)}${inp('l-months', '每幾個月提醒', d.months, NUM)}</div>` : ''}${hint ? `<p class="hint">${hint}</p>` : ''}
        <div class="g2">${inp('l-amount', '金額（元）', d.amount, NUM)}${inp('l-note', '備註', d.note, 'autocomplete="off"')}</div><p class="hint warn" id="line-err" role="alert"></p>
        <div class="acts">${d.at != null ? '<button type="button" class="btn bad" data-line="del">刪除</button>' : ''}<button type="button" class="btn" data-line="cancel">取消</button><button type="button" class="btn keep" data-line="save">儲存這一項</button></div></li>`;
    };
    const hit = l => f.focus && !f.isNew && !l.custom && l.item === f.focus.item; // 從儀表板保養進度點進來：標出這一項（v3.8）
    const row = (l, i) => d && d.at === i ? editor() : `<li class="line${hit(l) ? ' hit' : ''}"><div><strong>${esc(l.item)}</strong>${l.note ? `<span class="small mute">${esc(l.note)}</span>` : ''}</div><span class="n">${l.amount == null ? '' : money(l.amount) + ' 元'}</span><span class="acts2"><button type="button" class="btn" data-line="edit" data-i="${i}" aria-label="修改${esc(l.item)}">修改</button><button type="button" class="btn bad" data-line="drop" data-i="${i}" aria-label="刪除${esc(l.item)}">刪除</button></span></li>`;
    return `<div class="f">保養維修項目<ol class="list items">${f.lines.map(row).join('')}${d && d.at == null ? editor() : ''}</ol>${d ? '' : '<button type="button" class="btn" data-line="add">＋ 新增一項</button>'}</div>`;
  }

  /* ---------- 折扣（v5.6）：整筆一個，扣金額或打折二選一，下面即時算實付 ---------- */
  function discBox(f) {
    const k = f.disc === 'rate' ? 'rate' : 'off';
    return `<div class="f disc" data-disc><div class="disc-h"><span>折扣</span><button type="button" class="link small" data-do="disc-none">不用折扣</button></div>${chips('disc', Object.entries(L.DISC_KIND), k)}
      <div class="g2">${inp('r-dval', k === 'rate' ? '幾折' : '扣多少（元）', f.dval, NUM)}${inp('r-dnote', '折扣備註', f.dnote, `maxlength="${L.DNOTE_MAX}" autocomplete="off"`)}</div>
      <p class="hint" id="disc-hint" aria-live="polite"></p></div>`;
  }
  /* 現在填的折扣算出來的結果：null＝沒開折扣或還沒填折扣；{ pay, off, rate } 或 { error } */
  function discNow(f) {
    if (!f.dopen || !L.DISC.includes(f.type) || String(f.dval ?? '').trim() === '') return null;
    return L.discApply(f.amount, f.disc === 'rate' ? 'rate' : 'off', f.dval);
  }
  function drawForm() {
    if (form.type === 'service') { initLines(); total(); }
    const f = form, v = carOf(f.vid), shops = [...new Set(recs.filter(r => r.type === f.type).map(r => r.shop).filter(Boolean))].slice(0, 30);
    const odo = f.type === 'insurance' || f.type === 'tax' ? '' : inp('r-odo', '里程（公里）', f.odo, NUM, `<span class="hint" id="odo-hint"></span>`);
    const dOn = f.dopen && L.DISC.includes(f.type);
    const amount = inp('r-amount', dOn ? '原價（元）' : '金額（元）', f.amount, NUM, '<span class="hint" id="amt-hint"></span>');
    const disc = !L.DISC.includes(f.type) ? '' : !dOn ? '<button type="button" class="link small disc-add" data-do="disc-open">＋ 折扣</button>' : discBox(f);
    const shop = n => `<label>${n}<input id="r-shop" list="shops" value="${esc(f.shop)}" autocomplete="off"><datalist id="shops">${shops.map(s => `<option value="${esc(s)}">`).join('')}</datalist></label>`;
    const monthly = f.type === 'fuel' && f.grade === '電池月租';
    const body = {
      fuel: () => `<div class="f">${L.isEv(v) ? '充電方式' : '油品'}${chips('grade', L.GRADES[L.isEv(v) ? 'ev' : 'fuel'], f.grade)}</div><div class="g2">${amount}${monthly ? '' : inp('r-qty', L.isEv(v) ? '充電量（度）' : '公升數', f.qty, NUM)}</div>${disc}${odo}
        ${monthly ? '' : `<div><label class="c"><input type="checkbox" id="r-full" ${f.full ? 'checked' : ''}>${L.isEv(v) ? '這次充滿' : '這次加滿'}</label><label class="c"><input type="checkbox" id="r-gap" ${f.gap ? 'checked' : ''}>上一次忘了記，油耗從這次重新算</label></div>`}${shop(L.isEv(v) ? '充電站' : '加油站')}`,
      service: () => `${lineBox(f, v)}<div>${inp('r-amount', dOn ? '原價合計（元）' : '總金額（元）', f.amount, NUM)}<p class="hint" id="sum-hint" style="margin-top:5px"></p></div>${disc}${odo}${shop('店家')}`,
      insurance: () => `<div class="f">險種（可複選）${chips('items', [...new Set([...L.INS, ...(f.items || [])])], f.items, true)}</div>${inp('r-company', '保險公司', f.company)}<div class="g2">${inp('r-start', '保險起日', f.start, 'type="date"')}${inp('r-end', '保險迄日', f.end, 'type="date"')}</div>${amount}${disc}`,
      tax: () => `<div class="f">項目${chips('item', Object.entries(L.TAXES), f.item)}</div><div class="g2">${inp('r-year', '年度（西元）', f.year, 'type="number" inputmode="numeric" min="1990" max="2100"')}${amount}</div><label class="c"><input type="checkbox" id="r-paid" ${f.paid !== false ? 'checked' : ''}>已經繳了</label>`,
      other: () => `<div class="f">項目${chips('item', L.OTHERS, f.item)}</div>${amount}${disc}${odo}${shop('地點或店家')}`
    }[f.type]();
    $('rec-t').textContent = f.isNew ? '記一筆' : '修改紀錄';
    $('rec-del').hidden = f.isNew;
    $('rec-save').textContent = f.isNew ? f.type === 'service' ? '儲存整筆' : '儲存' : '儲存修改';
    const fo = !f.isNew && f.focus, fv = fo && carOf(fo.vid);
    const lead = fo ? `<div class="hint focus"><span>這是最近一次更換「${esc(fo.item)}」的紀錄。</span>${fv && !fv.archived ? `<button type="button" class="btn" data-do="again">記一筆新的${esc(fo.item)}</button>` : ''}</div>` : '';
    $('rec-b').innerHTML = `${lead}<div class="seg" data-seg>${L.SPEND.map(k => [k, L.TYPES[k]]).map(([k, n]) => `<button type="button" data-type="${k}" aria-pressed="${k === f.type}">${k === 'fuel' ? L.fuelName(v) : n}</button>`).join('')}</div>
      <div class="g2"><label>車輛<select id="r-vid">${cars.filter(c => !c.archived || c.id === f.vid).map(c => `<option value="${esc(c.id)}" ${c.id === f.vid ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>${inp('r-date', f.type === 'insurance' || f.type === 'tax' ? '繳費日期' : '日期', f.date, 'type="date"')}</div>
      ${body}<label>備註<textarea id="r-note">${esc(f.note)}</textarea></label><p class="hint warn" id="rec-err" role="alert"></p>`;
    hints();
  }
  function readForm() {
    if (!form) return null;
    for (const k of ['vid', 'date', 'odo', 'amount', 'qty', 'shop', 'company', 'start', 'end', 'year', 'note', 'dval', 'dnote']) { const e = $('r-' + k); if (e && $('rec-b').contains(e)) form[k] = e.value; }
    for (const k of ['full', 'gap', 'paid']) { const e = $('r-' + k); if (e) form[k] = e.checked; }
    if (form.draft && $('l-item')) { form.draft.pick = $('l-item').value; for (const k of ['name', 'km', 'months']) if ($('l-' + k)) form.draft[k] = $('l-' + k).value; form.draft.amount = $('l-amount').value; form.draft.note = $('l-note').value; }
    return form;
  }
  function hints() {
    readForm(); const f = form, v = carOf(f.vid);
    if ($('odo-hint')) {
      const bad = L.odoCheck({ ...f, id: f.id || '' }, recs), now = L.odoNow(v, recs.filter(r => r.id !== f.id));
      $('odo-hint').textContent = bad ? bad + '，請再確認' : f.odo ? '' : now ? '目前記到 ' + money(now) : '';
      $('odo-hint').classList.toggle('warn', !!bad);
    }
    if ($('sum-hint')) {
      const s = L.lineSum(linesNow()), gap = !f.auto && s != null && L.num(f.amount) !== s;
      $('sum-hint').innerHTML = f.auto ? '自動加總上面的項目。有折扣請用下面的折扣欄。' : gap ? `項目合計 ${money(s)} 元，和總金額不同。 <button type="button" class="link" data-line="auto">改用項目合計</button>` : '';
    }
    const dn = discNow(f), paid = dn && !dn.error ? dn.pay : L.num(f.amount); // 每公升價格用實付算
    if ($('amt-hint')) $('amt-hint').textContent = f.type === 'fuel' && paid > 0 && f.qty > 0 ? `每${L.unit(v)} ${dec(paid / f.qty, 2)} 元` : '';
    if ($('disc-hint')) {
      const g = L.num(f.amount);
      $('disc-hint').textContent = !dn ? (f.disc === 'rate' ? '填幾折，例如 9 是 9 折（付原價的 90%）。' : '填這次少付了多少元。') : dn.error ? dn.error
        : (dn.rate != null ? `付原價的 ${dn.rate}%，` : '') + `原價 ${money(g)} − 折扣 ${money(dn.off)} ＝ 實付 ${money(dn.pay)} 元`;
      $('disc-hint').classList.toggle('warn', !!(dn && dn.error));
    }
  }
  async function saveRec() {
    if (readForm().type === 'service') {
      const m = commit(false); if (m) return lineErr(m);
      if (!form.lines.length) { form.draft = blank(); drawForm(); return lineErr('請至少新增一個保養項目。'); }
      total(); drawForm();
    }
    const f = form, n = k => { const x = L.num(f[k]); return x != null && x >= 0 ? x : null; };
    const r = { id: f.id || X.newId('r'), vid: f.vid, type: f.type, date: f.date, amount: n('amount'), note: (f.note || '').trim(), created: f.created || Date.now(), updated: Date.now() };
    const err = m => { $('rec-err').textContent = m; $('rec-err').scrollIntoView({ block: 'nearest' }); };
    if (!L.isDate(r.date)) return err('請填日期。');
    if (!['insurance', 'tax'].includes(r.type)) { r.odo = n('odo'); r.shop = (f.shop || '').trim(); }
    if (r.type === 'fuel') { r.grade = f.grade; const m = f.grade === '電池月租'; r.qty = m ? null : n('qty'); r.full = !m && f.full; r.gap = !m && f.gap; if (r.amount == null && r.qty == null) return err('請填金額或' + (L.isEv(carOf(f.vid)) ? '充電量' : '公升數') + '。'); }
    if (r.type === 'service') { r.lines = f.lines.map(L.cleanLine); r.items = L.itemsOf(r.lines); }
    if (r.type === 'insurance') { Object.assign(r, { items: f.items || [], company: (f.company || '').trim(), start: f.start || '', end: f.end || '' }); if (!r.items.length) return err('請至少選一個險種。'); if (!L.isDate(r.end)) return err('請填保險迄日，才能提醒續保。'); if (r.start && r.start > r.end) return err('保險迄日比起日早，請再確認。'); }
    if (r.type === 'tax') { r.item = f.item; r.year = n('year'); r.paid = f.paid !== false; if (!(r.year >= 1990 && r.year <= 2100)) return err('年度請填西元年，例如 2026。'); }
    if (r.type === 'other') r.item = f.item;
    if (f.dopen && L.DISC.includes(r.type)) { // v5.6 折扣：amount 存實付，原價另存 gross
      const dn = discNow(f), note = String(f.dnote || '').trim().slice(0, L.DNOTE_MAX);
      if (!dn && note) return err('折扣備註有寫，請填折扣，或按「不用折扣」。');
      if (dn && dn.error) return err(dn.error);
      if (dn) Object.assign(r, { gross: r.amount, amount: dn.pay, disc: f.disc === 'rate' ? 'rate' : 'off', dval: dn.rate ?? dn.off, dnote: note });
    }
    $('rec-save').disabled = true;
    try {
      const v = carOf(r.vid), add = r.lines ? tracks(f, v).slice(L.listOf(v).length).filter(p => r.lines.some(l => !l.custom && l.item === p.item)) : [];
      if (add.length && L.listOf(v).length + add.length > L.ITEM_MAX) throw { full: true };
      if (add.length) await save('vehicles', { ...L.withList(v, [...L.listOf(v), ...add]), updated: Date.now() });
      await save('records', r); form = null; $('rec').close(); mem.set('lastCar', r.vid); toast('已儲存：' + title(r));
    } catch (e) { err(e && e.full ? `這輛車的保養項目超過 ${L.ITEM_MAX} 個，請把多的改成「其他」。` : why(e)); }
    $('rec-save').disabled = false;
  }
  async function delRec() {
    const r = recs.find(x => x.id === form.id); if (!r) return;
    try { await write('records', r.id, null); form = null; $('rec').close(); toast('已刪除：' + title(r), '復原', () => save('records', r).catch(e => toast(why(e)))); }
    catch (e) { $('rec-err').textContent = why(e); }
  }

  /* ---------- 更新里程（v3.7） ----------
     不用等加油或保養：頁首里程表、儀表板「更新里程」打開。存成類別「里程」的紀錄（日期、里程、備註），同一輛車同一天再更新就蓋掉當天那筆。
     比前面的紀錄小（或比後面的大）擋下來並給「打開那筆」；比目前多 5,000 公里以上先問一次。 */
  let odoForm = null;
  function openOdo(id, r) {
    const v = carOf(id); if (!v || v.archived) return;
    const km = L.odoNow(v, recs);
    odoForm = r ? { vid: v.id, id: r.id, created: r.created, date: r.date, km: r.odo ?? '', note: r.note || '' } : { vid: v.id, date: L.today(), km: km || '', note: '' };
    drawOdo(); $('odo').showModal(); $('o-km').focus();
  }
  function drawOdo() {
    const f = odoForm, v = carOf(f.vid), o = L.odoInfo(v, recs.filter(r => r.id !== f.id));
    const from = o.rec ? `（${o.rec.date} ${L.isOdo(o.rec) ? '更新' : o.rec.type === 'fuel' ? L.fuelName(v) : L.TYPES[o.rec.type]}）` : o.km ? '（車輛設定的起始里程）' : '';
    $('odo-t').textContent = (f.id ? '修改里程：' : '更新里程：') + v.name;
    $('odo-del').hidden = !f.id;
    $('odo-b').innerHTML = `${inp('o-km', '目前里程（公里）', f.km, 'type="number" inputmode="numeric" min="0" step="1" autocomplete="off"', `<span class="hint">${o.km ? `${f.id ? '其他紀錄' : '上次'}記到 ${money(o.km)} 公里${from}` : '還沒有里程紀錄。'}</span>`)}
      ${inp('o-date', '日期', f.date, 'type="date"')}<label>備註<textarea id="o-note">${esc(f.note)}</textarea></label>
      <p class="hint">更新後保養進度和提醒會馬上照新里程計算。同一天再更新會蓋掉當天那筆。</p><p class="hint warn" id="o-err" role="alert"></p>`;
  }
  const readOdo = () => { for (const k of ['km', 'date', 'note']) odoForm[k] = $('o-' + k).value; return odoForm; };
  const odoErr = (m, rec) => { $('o-err').innerHTML = esc(m) + (rec ? ` <button type="button" class="link" data-orec="${esc(rec.id)}">打開那筆</button>` : ''); };
  async function saveOdo() {
    const f = readOdo(), v = carOf(f.vid); if (!v) return;
    if (!L.isDate(f.date)) return odoErr('請填日期。');
    if (f.date > L.today()) return odoErr('日期不能比今天晚。');
    if (L.num(f.km) == null || +f.km < 0) return odoErr('請填里程（公里），只寫數字。');
    const same = f.id ? null : L.odoSameDay(v, recs, f.date), was = f.id ? recs.find(r => r.id === f.id) : same;
    const c = L.odoUpdate(v, recs, f.km, f.date, was && was.id);
    if (c.block) return odoErr(c.block + '。' + (c.rec ? '如果是那一筆打錯了，先去改那一筆。' : ''), c.rec);
    if (c.same && !was) { $('odo').close(); toast('和目前里程一樣，不用更新。'); return; }
    if (c.jump && !await ask('確定是這個里程嗎？', `比目前的 ${money(+f.km - c.jump)} 公里多了 ${money(c.jump)} 公里，請確認沒有多打一個 0。`, '確定，儲存', '回去改', true)) { $('o-km').focus(); return; }
    const r = { id: was ? was.id : X.newId('r'), vid: v.id, type: 'odo', date: f.date, odo: Math.round(+f.km), amount: null, note: f.note.trim() || (same && same.note) || '', created: was && was.created || Date.now(), updated: Date.now() };
    $('odo-save').disabled = true;
    try { await save('records', r); $('odo').close(); toast((same ? '已更新當天的里程：' : f.id ? '已修改里程：' : '已更新里程：') + money(r.odo) + ' 公里'); }
    catch (e) { odoErr(why(e)); }
    $('odo-save').disabled = false;
  }
  async function delOdo() {
    const r = recs.find(x => x.id === odoForm.id); if (!r) return;
    try { await write('records', r.id, null); $('odo').close(); toast('已刪除這筆里程：' + money(+r.odo) + ' 公里', '復原', () => save('records', r).catch(e => toast(why(e)))); }
    catch (e) { odoErr(why(e)); }
  }

  /* ---------- 車輛表單 ---------- */
  const full = () => `每個人最多 ${L.CAR_MAX} 輛車，停用的車也算在內。刪除不要的車才會空出名額。`;
  function openCar(v, toMine) {
    if (!v && cars.length >= L.CAR_MAX) { toast(full()); return; }
    carForm = v ? JSON.parse(JSON.stringify(v)) : { name: '', plate: '', kind: 'moto', power: 'gas', cc: '', made: '', reg: '', insp: '', odo0: '', mute: [], isNew: true };
    initRows(carForm);
    drawCarForm(); $('car').showModal();
    if (toMine) $('c-mine').scrollIntoView({ block: 'start' });
  }
  /* v3.0 保養項目：rows＝畫面上的清單（照順序），was＝存在車輛裡的名稱，gone＝按了刪除、還沒存。
     新車在還沒動過清單（auto）時，換車種會換成新車種的預設項目；已有的車不自動換（v3.2 起不再提供「補上預設項目」） */
  const preset = f => L.presetPlans(f).map(p => ({ ...p, on: true }));
  const sameRows = (a, b) => JSON.stringify(a.map(p => [p.item, +p.km || 0, +p.months || 0, !!p.on])) === JSON.stringify(b.map(p => [p.item, +p.km || 0, +p.months || 0, !!p.on]));
  function initRows(f) {
    f.rows = f.isNew ? preset(f) : L.listOf(f).map(p => ({ ...p, was: p.item }));
    f.gone = []; f.auto = !!f.isNew; f.copy = '';
  }
  function drawCarForm() {
    const f = carForm;
    if (f.isNew && f.auto) f.rows = preset(f);
    const K = { tax: '牌照稅、公路養管費', emission: '機車排氣定檢', inspect: '定期驗車', insurance: '保險到期', service: '保養週期' };
    const inspects = f.kind === 'car' || L.isHeavy(f), emits = f.kind === 'moto' && f.power !== 'ev';
    const named = f.rows.filter(p => p.item || p.was).length, room = L.ITEM_MAX - f.rows.length;
    const others = cars.filter(c => c.id !== f.id);
    const row = (p, i) => {
      const name = !p.was || p.edit ? `<input aria-label="${p.was ? '「' + esc(p.was) + '」的新名稱' : '新項目名稱'}" id="pl-n${i}" maxlength="20" placeholder="${p.was ? esc(p.was) : '項目名稱'}" value="${esc(p.item)}" autocomplete="off">` : `<strong>${esc(p.item)}</strong>`;
      const acts = [p.was && (p.edit ? `<button type="button" class="link" data-row-do="back" data-i="${i}">不改名</button>` : `<button type="button" class="link" data-row-do="rename" data-i="${i}" aria-label="改名${esc(p.item)}">改名</button>`),
        `<button type="button" class="link" data-row-do="del" data-i="${i}" aria-label="刪除${esc(p.was || p.item || '這一項')}">刪除</button>`].filter(Boolean).join('　');
      return `<div class="plan items4" data-row="${i}"><div class="mine">${name}<span class="small">${acts}</span></div><input aria-label="${esc(p.item || '這一項')}，公里" id="pl-k${i}" ${NUM} value="${esc(p.km)}"><input aria-label="${esc(p.item || '這一項')}，月" id="pl-m${i}" ${NUM} value="${esc(p.months)}"><input type="checkbox" aria-label="追蹤${esc(p.item || '這一項')}" id="pl-o${i}" ${p.on ? 'checked' : ''}><button type="button" class="grip ds-handle" id="pl-g${i}" data-grip="${i}" title="按住拖拉排順序" aria-label="移動「${esc(p.item || p.was || '這一項')}」，現在第 ${i + 1} 項，共 ${f.rows.length} 項。按住拖拉，或用上下鍵移動"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>`;
    };
    $('car-t').textContent = f.isNew ? '新增車輛' : '修改車輛'; $('car-del').hidden = !!f.isNew;
    $('car-b').innerHTML = `<div class="g2">${inp('c-name', '名稱', f.name, 'placeholder="例如：通勤機車" maxlength="20"')}${inp('c-plate', '車牌', f.plate, 'maxlength="10" autocapitalize="characters" autocomplete="off"')}</div>
      <div class="g2"><div class="f">車種${chips('kind', Object.entries(L.KIND), f.kind)}</div>${f.power === 'ev' ? '<div></div>' : inp('c-cc', '排氣量（cc）', f.cc, 'type="number" inputmode="numeric" min="0"')}</div>
      <div class="f">動力${chips('power', Object.entries(L.POWER), f.power)}</div>
      <div class="g2">${inp('c-made', '出廠年月', f.made, 'type="month" placeholder="2020-05"')}${inp('c-reg', '發照日期', f.reg, 'type="date"')}</div><p class="hint">兩個日期都在行照上，用來計算${inspects ? '驗車' : ''}${inspects && emits ? '和' : ''}${emits ? '排氣定檢' : ''}${inspects || emits ? '時間' : '領牌年度'}。</p>
      ${inspects ? inp('c-insp', '下次指定檢驗日（選填）', f.insp, 'type="date"', '<span class="hint">行照上的日期和網站算的不同時才填。</span>') : ''}
      ${inp('c-odo0', '開始記錄時的里程（公里）', f.odo0, NUM)}
      <div class="f" id="c-mine">保養項目<span class="hint">按住右邊的 ≡ 拖拉排順序，保養維修的選單也照這個順序。勾「追蹤」才會提醒，公里和月數先到的先提醒，週期請照車主手冊修改。</span>
        ${f.isNew && others.length ? `<label>清單從哪裡來（選填）<select id="c-copy"><option value="">照車種的預設項目</option>${others.map(c => `<option value="${esc(c.id)}" ${f.copy === c.id ? 'selected' : ''}>複製「${esc(c.name)}」的清單</option>`).join('')}</select></label>` : ''}
        <div class="plan items4 small mute"><span>項目</span><span>公里</span><span>月</span><span>追蹤</span><span>排序</span></div>
        <div id="c-rows">${f.rows.map(row).join('')}</div>
        <p class="small mute" id="c-count">共 ${named} 項，每輛車最多 ${L.ITEM_MAX} 項（不追蹤的也算）。</p>
        <div class="acts" style="justify-content:flex-start">${room > 0 ? '<button type="button" class="btn" data-row-do="add">＋ 新增項目</button>' : ''}</div>
        ${f.gone.length ? `<p class="hint warn">按「儲存車輛」後刪除：${f.gone.map((g, i) => `${esc(g.was)} <button type="button" class="link" data-row-do="undo" data-i="${i}" aria-label="不刪除${esc(g.was)}">不刪除</button>`).join('　')}</p>` : ''}</div>
      <div class="f">要顯示的提醒${Object.entries(K).filter(([k]) => (k !== 'emission' || emits) && (k !== 'inspect' || inspects)).map(([k, n]) => `<label class="c"><input type="checkbox" data-mute="${k}" ${(f.mute || []).includes(k) ? '' : 'checked'}>${n}</label>`).join('')}</div>
      ${f.isNew ? '' : `<label class="c"><input type="checkbox" id="c-arch" ${f.archived ? 'checked' : ''}>已賣掉或報廢，保留紀錄但不再提醒</label>`}<p class="hint warn" id="car-err" role="alert"></p>`;
  }
  function readCar() {
    const f = carForm; if (!f) return null;
    for (const k of ['name', 'plate', 'cc', 'made', 'reg', 'insp', 'odo0']) { const e = $('c-' + k); if (e) f[k] = e.value; }
    if ($('c-arch')) f.archived = $('c-arch').checked;
    const seen = [...document.querySelectorAll('[data-mute]')];
    f.mute = [...(f.mute || []).filter(k => !seen.some(e => e.dataset.mute === k)), ...seen.filter(e => !e.checked).map(e => e.dataset.mute)];
    const nn = x => Math.max(0, L.num(x) || 0);
    const before = f.rows.map(p => ({ ...p }));
    f.rows = f.rows.map((p, i) => {
      const a = $('pl-n' + i), b = $('pl-k' + i), c = $('pl-m' + i), o = $('pl-o' + i);
      if (!b) return p;
      return { ...p, item: a ? tidy(a.value) : p.item, km: b.value === '' ? '' : nn(b.value), months: c.value === '' ? '' : Math.round(nn(c.value)), on: o.checked };
    });
    if (f.auto && !sameRows(before, f.rows)) f.auto = false;
    return f;
  }
  /* 保養項目的按鈕：改名、不改名、刪除、不刪除、新增（v3.2 拿掉「補上預設項目」；排順序用最右邊的把手，見下面「拖拉排序」） */
  function rowDo(act, i) {
    const f = readCar(), p = f.rows[i];
    if (act === 'rename') p.edit = true;
    else if (act === 'back') { p.item = p.was; p.edit = false; }
    else if (act === 'del') { f.rows.splice(i, 1); if (p.was) f.gone.push({ ...p, item: p.was, edit: false, at: i }); f.auto = false; }
    else if (act === 'undo') { const g = f.gone.splice(i, 1)[0]; f.rows.splice(Math.min(g.at, f.rows.length), 0, g); }
    else if (act === 'add') { f.rows.push({ item: '', km: '', months: '', on: true }); f.auto = false; }
    drawCarForm();
    const at = act === 'add' ? f.rows.length - 1 : i;
    const to = act === 'rename' || act === 'add' ? $('pl-n' + at) : act === 'undo' ? $('c-count') : null;
    if (to) { to.focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest' }); }
  }
  /* 保養項目（車輛設定裡）：放開後改表單的順序，按「儲存車輛」才存 */
  function moveRow(i, j) {
    const f = readCar(); if (!f || i === j || j < 0 || j >= f.rows.length) return;
    const [p] = f.rows.splice(i, 1); f.rows.splice(j, 0, p); f.auto = false;
    drawCarForm();
    const r = document.querySelector(`#car-b [data-row="${j}"]`); if (!r) return;
    $('pl-g' + j).focus({ preventScroll: true }); r.scrollIntoView({ block: 'nearest' });
    r.classList.add('moved'); setTimeout(() => r.classList.remove('moved'), 1200);
  }
  /* 拖拉排序（v5.4 起用 smooth-drag-sort，drag-sort.js／drag-sort.css 原封不動從 ai-skills 複製）：只有每列最右邊的 ≡ 能拖；
     手指按住半秒才浮起來（沒滿半秒就移動＝照常捲動），滑鼠按下就能拖；浮起來的列跟著走、其他列滑開讓位，放開滑進空位才換順序；
     拖到捲動區邊緣自動捲（車輛頁避開分頁列）；被系統手勢打斷放回原位；≡ 也能用上下鍵、Home、End 排。
     兩個清單：車輛頁的 ul.cars（使用中、已停用各一組，各排各的）、修改車輛裡的 #c-rows（只放保養項目的列）。
     拖或按住的時候雲端同步來的重畫先記著（needDraw），放完再畫，不然拖到一半那列會消失。拖的時候按 Esc 不關車輛視窗。 */
  let needDraw = false;
  const idle = () => { if (needDraw && !sorting()) { needDraw = false; draw(); } };
  const rowSort = makeSortable('#c-rows', { handle: '.ds-handle', vibrate: true, onIdle: idle, onSort(rows, { from, to }) { moveRow(from, to); } });
  carSort = makeSortable('#cars ul.cars', { handle: '.ds-handle', avoid: 'nav', vibrate: true, onIdle: idle, onSort(rows, { item, from, to }) { moveCar(item.parentElement, from, to); } });
  sorting = () => rowSort.busy() || carSort.busy();
  $('car').addEventListener('cancel', e => { if (rowSort.busy()) e.preventDefault(); });

  async function saveCar() {
    const f = readCar(), err = m => { $('car-err').textContent = m; $('car-err').scrollIntoView({ block: 'nearest' }); };
    const name = f.name.trim() || f.plate.trim();
    if (!name) return err('請填名稱或車牌。');
    if (cars.some(c => c.name === name && c.id !== f.id)) return err('已經有同名的車輛，請換個名稱。');
    if (f.made && !/^\d{4}-(0[1-9]|1[0-2])$/.test(f.made)) return err('出廠年月請用 2020-05 這種格式。');
    if (f.made && f.reg && f.reg.slice(0, 7) < f.made) return err('發照日期比出廠年月早，請再確認。');
    /* 清掉名稱也算刪除；新加的空白列不存 */
    const rows = f.rows.filter(p => p.item), gone = [...f.gone, ...f.rows.filter(p => !p.item && p.was).map(p => ({ ...p, item: p.was }))];
    const twice = rows.find((p, i) => p.item === L.LABOR || p.item === '其他' || rows.findIndex(q => q.item === p.item) !== i);
    if (twice) return err(twice.item === L.LABOR || twice.item === '其他' ? `「${twice.item}」是選單固定有的，請換個名稱。` : `已經有「${twice.item}」這一項，請換個名稱。`);
    if (rows.length > L.ITEM_MAX) return err(`每輛車最多 ${L.ITEM_MAX} 個保養項目，請刪掉一些。`);
    const now = Date.now();
    const v = L.withList({ id: f.id || X.newId('v'), name, plate: f.plate.trim().toUpperCase(), kind: f.kind, power: f.power, cc: f.power === 'ev' ? null : L.num(f.cc), made: f.made || '', reg: f.reg || '', insp: (f.kind === 'car' || L.isHeavy(f)) && f.insp || '', odo0: L.num(f.odo0) || 0, mute: f.mute, archived: !!f.archived,
      ord: f.isNew || !!f.archived !== !!(carOf(f.id) || {}).archived ? nextOrd() : (carOf(f.id) || {}).ord, // 新車、剛停用或剛恢復的車排到那一組最後
      createdOn: f.createdOn || L.today(), created: f.created || now, updated: now }, rows);
    if (v.power !== 'ev' && v.kind === 'moto' && !v.cc) return err('請填排氣量，才知道要不要繳牌照稅。');
    if (f.isNew && cars.length >= L.CAR_MAX) return err(full());
    /* 改名和刪除：舊紀錄跟著改 */
    const map = {}, old = f.isNew ? null : carOf(f.id);
    for (const p of rows) if (p.was && p.item !== p.was) map[p.was] = p.item;
    for (const g of gone) map[g.was] = null;
    const mine = old ? recs.filter(r => r.vid === old.id && r.type === 'service') : [];
    const used = k => mine.filter(r => L.linesOf(r).some(l => !l.custom && l.item === k)).length;
    const dels = Object.keys(map).filter(k => map[k] == null), rens = Object.keys(map).filter(k => map[k] != null);
    if (dels.length) {
      const text = [...dels.map(k => `刪除「${k}」：${used(k) ? used(k) + ' 筆紀錄的這一項改成「其他」，名稱和金額都留著，只是不再追蹤。' : '還沒有紀錄用到。'}`), ...rens.map(k => `「${k}」改名成「${map[k]}」：${used(k)} 筆紀錄一起改。`)].join('\n');
      if (!await ask(`刪除保養項目${dels.map(k => '「' + k + '」').join('')}？`, text + '\n儲存後可以按畫面下方的「復原」改回來。', '刪除並儲存')) return;
    }
    let changed = old ? mine.map(r => L.retag(r, old, map) || r) : [];
    /* 刪掉後又加回同名的（或改成以前刪掉的名稱）：問一次要不要把舊紀錄接回來 */
    const fresh = rows.filter(p => !p.was || p.item !== p.was).map(p => p.item);
    const back = old ? fresh.map(k => [k, changed.filter(r => L.linesOf(r).some(l => l.custom && l.item === k)).length]).filter(x => x[1]) : [];
    let linked = 0;
    if (back.length && await ask('把舊紀錄接回來？', back.map(([k, n]) => `「${k}」：有 ${n} 筆紀錄的這一項目前是「其他」（以前刪掉的同名項目），接回來就會一起追蹤。`).join('\n') + '\n選「不要接回」的話，舊紀錄維持「其他」。', '接回舊紀錄', '不要接回', true)) {
      changed = changed.map(r => back.reduce((x, [k]) => L.relink(x, old, k) || x, r)); linked = back.length;
    }
    changed = changed.filter(r => JSON.stringify(r) !== JSON.stringify(recs.find(x => x.id === r.id)));
    const before = changed.map(r => recs.find(x => x.id === r.id));
    $('car-save').disabled = true;
    try {
      await saveMany([['vehicles', v.id, v], ...changed.map(r => ['records', r.id, { ...r, updated: now }])]);
      cars = (cars.some(c => c.id === v.id) ? cars.map(c => c.id === v.id ? v : c) : cars).sort(byOrd);
      carForm = null; $('car').close(); if (f.isNew) { vid = v.id; mem.set('vid', vid); draw(); }
      if (form && $('rec').open && form.vid === v.id && Object.keys(map).length) {
        readForm(); const same = form.was && snap() === form.was; retagForm(map); drawForm();
        if (same) form.was = snap(); // 改名已經存進這筆了，不算「還沒儲存」（v4.6）
      }
      const what = [rens.length && '改名 ' + rens.length + ' 項', dels.length && '刪除 ' + dels.length + ' 項', linked && '接回 ' + linked + ' 項'].filter(Boolean).join('、');
      if (what) toast(`已儲存車輛：${v.name}（${what}${changed.length ? '，' + changed.length + ' 筆紀錄已更新' : ''}）`, '復原', async () => {
        try { await saveMany([['vehicles', old.id, old], ...before.map(r => ['records', r.id, r])]); toast('已復原：' + old.name); } catch (e) { toast(why(e)); }
      });
      else toast('已儲存車輛：' + v.name);
    }
    catch (e) { err(why(e)); }
    $('car-save').disabled = false;
  }
  /* 從記帳畫面去改名或刪除時，正在填的這筆也跟著改 */
  function retagForm(map) {
    const f = form, own = k => Object.prototype.hasOwnProperty.call(map, k);
    if (f.lines) f.lines = f.lines.map(l => l.custom || l.item === L.LABOR || !own(l.item) ? l : map[l.item] == null ? { ...l, custom: true } : { ...l, item: map[l.item] });
    const d = f.draft; if (d && own(d.pick)) { if (map[d.pick] == null) { d.name = d.pick; d.pick = CUSTOM; } else d.pick = map[d.pick]; }
    if (f.focus && own(f.focus.item)) f.focus = map[f.focus.item] == null ? null : { ...f.focus, item: map[f.focus.item] }; // 上面的提示和「記一筆新的」跟著換名稱，刪掉就不放（v4.6）
  }
  async function delCar() {
    const v = carOf(carForm.id), mine = recs.filter(r => r.vid === v.id);
    if (!await ask('刪除「' + v.name + '」？', `會一起刪除這輛車的 ${mine.length} 筆紀錄，刪了就找不回來。只是賣掉或報廢的話，勾選「已賣掉或報廢」就能保留紀錄。`, `刪除車輛和 ${mine.length} 筆紀錄`)) return;
    $('car-del').disabled = true;
    try { await saveMany([...mine.map(r => ['records', r.id, null]), ['vehicles', v.id, null]]); carForm = null; $('car').close(); if (form && form.vid === v.id) $('rec').close(); toast('已刪除車輛：' + v.name); }
    catch (e) { $('car-err').textContent = why(e); }
    $('car-del').disabled = false;
  }

  /* ---------- Excel ---------- */
  let lib;
  const excelLib = () => lib = lib || new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
    s.onload = () => ok(window.ExcelJS); s.onerror = () => { lib = null; no(new Error('Excel 元件載入失敗，請檢查網路後再試一次。')); }; document.head.append(s);
  });
  async function exportXlsx() {
    const m = $('x-msg'), from = $('x-from').value, to = $('x-to').value, t = L.today();
    if (from && to && from > to) { m.textContent = '開始日期比結束日期晚，請再確認。'; return; }
    $('x-go').disabled = true; m.textContent = '製作檔案中…';
    try {
      const buf = await X.build(await excelLib(), cars, recs, { from, to, vid: $('x-car').value, today: t });
      const name = `汽機車保養紀錄_${t.replace(/-/g, '')}.xlsx`, type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      let shared = false;
      if (mobile() && navigator.share && navigator.canShare && typeof File === 'function') {
        const file = new File([buf], name, { type });
        if (navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: name }); shared = true; }
          catch (e) { if (e && e.name === 'AbortError') { m.textContent = '已取消。'; $('x-go').disabled = false; return; } }
        }
      }
      if (!shared) Store.download(name, new Blob([buf], { type }));
      m.textContent = '已匯出。';
      if (Store.guest) { mem.set(GX.last, t); mem.del(GX.later); }
    } catch (e) { m.textContent = e.message || '檔案沒有做成功，請再按一次。'; }
    $('x-go').disabled = false;
  }
  let plan = null;
  async function readXlsx(file) {
    const out = $('i-out'); plan = null; out.textContent = '讀取檔案中…';
    try { plan = await X.parse(await excelLib(), await file.arrayBuffer(), cars, recs, L.today()); }
    catch (e) { out.textContent = /工作表|元件/.test(e.message) ? e.message : '讀不到這個檔案，請確認是 .xlsx 格式。'; return; }
    const { cars: c, recs: r, bad } = plan; let n = c.add.length + c.change.length + r.add.length + r.change.length;
    if (cars.length + c.add.length > L.CAR_MAX) { out.innerHTML = `<div class="empty"><h3>車輛太多，沒有匯入</h3><p>這個檔案要新增 ${c.add.length} 輛車，加上網站上的 ${cars.length} 輛會超過 ${L.CAR_MAX} 輛。${esc(full())}</p></div>`; plan = null; return; }
    const ul = (list, more) => `<ul class="small" style="margin:4px 0;padding-left:20px">${list.slice(0, 20).map(x => `<li>${esc(x)}</li>`).join('')}${list.length > 20 ? `<li>還有 ${list.length - 20} ${more}</li>` : ''}</ul>`;
    const nameOf = id => (cars.find(x => x.id === id) || c.add.find(x => x.id === id) || {}).name || '';
    const recName = o => [o.date, nameOf(o.vid), o.type === 'fuel' ? '加油' : L.TYPES[o.type], L.num(o.amount) == null ? '' : money(+o.amount) + ' 元'].filter(Boolean).join(' ');
    const changes = [...c.info.map(x => `車輛「${x.o.name}」：${x.fields.join('、')}`), ...r.info.map(x => `${recName(x.o)}：${x.fields.join('、')}`)];
    // 帳號還沒有任何資料（剛換 Firebase 專案、新裝置第一次匯入）時，每筆都會「網站上沒有」，不列這段（v4.1）
    const ghosts = cars.length || recs.length ? [...plan.ghost.cars.map(x => `車輛「${x}」`), ...plan.ghost.recs.map(recName)] : [];
    const nAdd = c.add.length + r.add.length, nAll = n;
    out.innerHTML = `<div class="empty"><h3>匯入前確認</h3><p>車輛：新增 ${c.add.length}、更新 ${c.change.length}、相同 ${c.same}<br>紀錄：新增 ${r.add.length}、更新 ${r.change.length}、相同 ${r.same}</p>`
      + (plan.dup ? `<p class="small">有 ${plan.dup} 列和網站上（或檔案裡）的紀錄一樣，當成同一筆，不會重複新增。</p>` : '')
      + (changes.length ? `<div><p class="hint warn">這些網站上已有的會被改成檔案裡的內容：</p>${ul(changes, '筆')}</div>` : '')
      + (ghosts.length ? `<div><p class="hint warn">這 ${ghosts.length} 筆在檔案裡有編號，網站上卻沒有，可能是網站上刪掉的，或是別人匯出的檔案。不想加回來的話，先在 Excel 刪掉那幾列再匯入：</p>${ul(ghosts, '筆')}</div>` : '')
      + (bad.length ? `<div><p class="hint warn">有 ${bad.length} 列不會匯入：</p>${ul(bad, '列')}</div>` : '')
      + (c.change.length + r.change.length && nAdd ? `<label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" id="i-only" style="width:auto;min-height:0"> 只新增，不改網站上已有的</label>` : '')
      + (n ? `<button class="btn main" id="i-go">匯入 ${n} 筆</button>` : '<p>沒有需要匯入的內容。</p>') + '</div>';
    if ($('i-only')) $('i-only').onchange = () => { n = $('i-only').checked ? nAdd : nAll; $('i-go').textContent = `匯入 ${n} 筆`; };
    if (n) $('i-go').onclick = async () => {
      const only = $('i-only') && $('i-only').checked;
      let o = nextOrd(); for (const x of c.add) x.ord = o++; // 匯入的新車排在最後，已經有的車順序不動
      const at = Date.now(), jobs = [...[...c.add, ...(only ? [] : c.change)].map(o => ['vehicles', o]), ...[...r.add, ...(only ? [] : r.change)].map(o => ['records', o])].map(([col, o]) => [col, o.id, { created: at, ...o, updated: at }]); let i = 0;
      $('i-file').disabled = true; $('i-go').disabled = true;
      try { await saveMany(jobs, k => { i = k; out.textContent = `匯入中 ${k} / ${jobs.length}，請不要關掉頁面`; }); out.textContent = `已匯入 ${i} 筆。`; }
      catch (e) { out.textContent = `匯入到第 ${i} 筆時停住：${why(e)} 再選一次同一個檔案就會接著匯入。`; }
      $('i-file').disabled = false; $('i-file').value = '';
    };
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.car != null) { vid = d.car; mem.set('vid', vid); shown = 60; draw(); }
    else if (d.rec || d.orec) { const r = recs.find(x => x.id === (d.rec || d.orec)); if (r && d.orec) $('odo').close(); if (r) (L.isOdo(r) ? openOdo(r.vid, r) : openRec(JSON.parse(JSON.stringify(r)))); }
    else if (d.due || d.cdue) { const m = d.due ? drawHome.list[+d.due] : drawCars.due[+d.cdue]; const r = m && recs.find(x => x.id === m.rec); if (r) openRec(JSON.parse(JSON.stringify(r))); else if (m && m.fill) openRec({ ...m.fill, vid: m.vid }); }
    else if (d.plast) { const r = recs.find(x => x.id === d.plast); if (r) openRec({ ...JSON.parse(JSON.stringify(r)), focus: { item: d.pitem, vid: r.vid } }); }
    else if (d.edit) openCar(carOf(d.edit));
    else if (d.bar) $('bar-read').textContent = d.bar;
    else if (d.line === 'auto') { readForm(); form.auto = true; total(); hints(); }
    else if (d.line === 'manage') { readForm(); openCar(carOf(form.vid), true); }
    else if (d.rowDo) rowDo(d.rowDo, +d.i);
    else if (d.line) lineDo(d.line, +d.i);
    else if (d.type) { readForm(); if (form.type === 'service' && d.type !== 'service' && form.auto) form.amount = ''; form.type = d.type; if (form.isNew) { form.shop = ''; form.items = null; form.item = null; } recall(); drawForm(); }
    else if (d.v != null) pick(b);
    else ({ add: () => active().length ? openRec({}) : openCar(), 'car-new': () => openCar(), close: () => b.closest('dialog').close(), more: () => { shown += 60; drawLog(); }, 'all-due': () => { allDue = true; drawHome(); }, 'add-here': () => openRec({ vid: carPage }), again: recAgain, 'disc-open': () => { readForm(); form.dopen = true; if (!form.disc) form.disc = 'off'; drawForm(); if ($('r-dval')) $('r-dval').focus({ preventScroll: true }); }, 'disc-none': () => { readForm(); Object.assign(form, { dopen: false, dval: '', dnote: '' }); drawForm(); }, odo: () => openOdo(vid), 'odo-here': () => openOdo(carPage), 'log-here': () => { vid = carPage; mem.set('vid', vid); location.hash = '#log'; } }[d.do] || (() => { }))();
  });
  function pick(b) {
    const box = b.parentElement, key = box.dataset.chips, inCar = $('car').contains(b);
    if ('multi' in box.dataset) {
      const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on);
      form.items = on ? [...(form.items || []), b.dataset.v] : form.items.filter(x => x !== b.dataset.v); return;
    }
    if (inCar) { readCar(); carForm[key] = b.dataset.v; drawCarForm(); return; }
    readForm(); if (key === 'disc' && form.disc !== b.dataset.v) form.dval = ''; // 換扣金額／打折，數字意思不同，清掉重填
    form[key] = b.dataset.v; drawForm();
  }
  $('rec-b').addEventListener('input', e => {
    const id = e.target.id; if (id === 'r-vid' || id === 'l-item') return;
    if (id === 'r-amount' && form.type === 'service') form.auto = false;
    for (const k of ['line-err', 'rec-err']) if ($(k)) $(k).textContent = '';
    readForm(); if (id === 'l-amount') total(); hints();
  });
  $('rec-b').addEventListener('change', e => {
    if (e.target.id === 'l-item') { readForm(); drawForm(); ($('l-name') || $('l-item')).focus({ preventScroll: true }); }
    if (e.target.id === 'r-amount' && form.type === 'service' && e.target.value === '') { form.auto = true; total(); hints(); }
  });
  /* 填項目時按 Enter 是存這一項，不是存整筆；中文選字的 Enter 不算 */
  $('rec-b').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && e.target.matches('[data-draft] input')) { e.preventDefault(); lineDo('save'); } });
  $('rec-b').addEventListener('change', e => { if (e.target.id === 'r-vid') { readForm(); if (form.isNew) form.shop = ''; if (form.isNew || form.type === 'fuel') recall(); drawForm(); } });
  $('rec-b').addEventListener('change', e => { if (e.target.id === 'r-start' && L.isDate(e.target.value)) $('r-end').value = L.addMonths(e.target.value, 12); });
  $('car-b').addEventListener('input', () => { $('car-err').textContent = ''; });
  $('car-b').addEventListener('change', e => {
    if (e.target.id !== 'c-copy') return;
    const f = readCar(), from = carOf(e.target.value); f.copy = from ? from.id : '';
    f.rows = from ? L.listOf(from).map(p => ({ ...p })) : []; f.auto = !from; drawCarForm(); $('c-copy').focus();
  });
  $('car-b').addEventListener('change', e => {
    if (e.target.id === 'c-cc') setTimeout(() => { // 等這次點擊處理完再重畫，並把游標放回原處
      if (!carForm) return; const at = document.activeElement && document.activeElement.id, msg = $('car-err') ? $('car-err').textContent : ''; readCar(); drawCarForm(); if ($('car-err')) $('car-err').textContent = msg; if (at && $(at)) $(at).focus();
    }, 200);
  });
  $('rec').querySelector('form').addEventListener('submit', e => { e.preventDefault(); saveRec(); });
  $('car').querySelector('form').addEventListener('submit', e => { e.preventDefault(); saveCar(); });
  $('rec').addEventListener('close', () => { form = null; }); $('car').addEventListener('close', () => { carForm = null; });
  $('rec-del').onclick = delRec; $('car-del').onclick = delCar;
  $('odo').querySelector('form').addEventListener('submit', e => { e.preventDefault(); saveOdo(); });
  $('odo').addEventListener('close', () => { odoForm = null; }); $('odo-del').onclick = delOdo;
  $('odo-b').addEventListener('input', () => { $('o-err').textContent = ''; });
  for (const id of ['q', 'f-type', 'f-year']) $(id).addEventListener('input', () => { shown = 60; drawLog(); });
  $('range').onchange = drawStats; $('x-go').onclick = exportXlsx;
  $('i-file').onclick = e => { e.target.value = ''; }; // 改完同一個檔案再選一次也要重讀
  $('i-file').onchange = e => { if (e.target.files[0]) readXlsx(e.target.files[0]); };
  document.addEventListener('pointerover', e => { const b = e.target.closest('[data-bar]'); if (b) $('bar-read').textContent = b.dataset.bar; });
  document.addEventListener('focusin', e => { if (e.target.dataset && e.target.dataset.bar) $('bar-read').textContent = e.target.dataset.bar; });
  $('f-type').innerHTML += Object.entries(L.TYPES).map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
  addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
  let rw = innerWidth; addEventListener('resize', () => { if (innerWidth !== rw) { rw = innerWidth; if (view === 'stats' && loaded()) drawStats(); } });

  let pending = null; // 留著給以後「重新載入時放回填到一半的表單」用
  function restore() {
    if (!pending || !loaded()) return; const p = pending; pending = null;
    if (p.form && carOf(p.form.vid)) { form = p.form; drawForm(); $('rec').showModal(); }
    else if (p.car) { carForm = p.car; drawCarForm(); $('car').showModal(); }
  }

  /* ---------- 登入畫面 ---------- */
  const OWNER = '紀錄存在網站擁有者的 Firebase 專案。每個人在網站上只看得到自己的車和紀錄，但擁有者可以在 Firebase 主控台看到所有人的資料。';
  /* 在 LINE 裡打開（v4.8）：Google 不讓 LINE 內建的瀏覽器登入（會看到 403 disallowed_useragent），登入鈕換成「用瀏覽器打開」。
     網址加 openExternalBrowser=1 是 LINE 官方的寫法，LINE 看到就改用手機預設的瀏覽器開；# 後面那一頁照帶過去。 */
  const inLine = /\bLine\//i.test(navigator.userAgent);
  if (!inLine && location.search) {
    const sp = new URLSearchParams(location.search);
    if (sp.has('openExternalBrowser')) {
      sp.delete('openExternalBrowser');
      const q = sp.toString();
      history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
    }
  }
  function gate(state, o = {}) {
    const on = state !== 'in';
    document.body.classList.toggle('locked', on); $('gate').hidden = !on;
    if (state === 'in') { inAs(o); return; }
    ready = { vehicles: false, records: false };
    const btn = (id, t, c = 'main') => `<button class="btn ${c}" id="${id}">${t}</button>`;
    const GUEST = `<div class="guest"><h3>沒有帳號也可以先用</h3>${inLine ? '<p id="g-line-guest">訪客也請先用瀏覽器打開再開始記。在 LINE 裡記的紀錄只留在 LINE 裡，之後用瀏覽器打開會看不到。</p>' : ''}${btn('g-guest', '先用訪客模式', '')}<p class="small">${GUEST_NOTE}</p></div>`;
    const box = {
      noconfig: `<h2>網站還沒設定好</h2><p>擁有者還沒填入 Firebase 設定，暫時不能登入。</p>${GUEST}`,
      loading: '<h2>載入中…</h2>',
      out: inLine ? `<h2>請用瀏覽器打開再登入</h2><p>你現在是在 LINE 裡打開這個網站，Google 不讓 LINE 裡的網頁登入。按下面的按鈕改用瀏覽器打開，就可以登入了。</p><a class="btn main" id="g-ext" href="${esc('?openExternalBrowser=1' + location.hash)}">用瀏覽器打開</a><p class="small">沒有跳出去的話，點 LINE 畫面上的選單圖示，選「使用預設瀏覽器開啟」。</p><p class="small mute">${OWNER}</p>${GUEST}`
        : `<h2>登入後開始記錄</h2><p>任何 Google 帳號都能用，紀錄只有自己看得到。</p>${btn('g-in', '用 Google 帳號登入')}<p class="small" id="g-msg" role="status">${esc(o.msg || '')}</p><p class="small mute">${OWNER}</p>${GUEST}`,
      denied: `<h2>這個帳號已停用</h2><p>網站擁有者停用了下面這個帳號，不能讀取或修改紀錄。有問題請找網站擁有者。</p><p class="n" style="font-size:20px;font-weight:600;overflow-wrap:anywhere">${esc(o.email || '')}</p><div style="display:flex;gap:10px;flex-wrap:wrap">${btn('g-again', '重新整理')}${btn('g-out', '換一個帳號', '')}</div><p class="small mute">${OWNER}</p>${GUEST}`,
      error: `<h2>暫時不能使用</h2><p>${esc(o.msg || '')}</p>${btn('g-again', '重新整理')}${o.email ? btn('g-out', '登出', '') : ''}${GUEST}`
    }[state];
    $('gate').firstElementChild.innerHTML = box;
    if ($('g-in')) $('g-in').onclick = async () => { $('g-in').disabled = true; $('g-msg').textContent = await Store.signIn(); if ($('g-in')) $('g-in').disabled = false; };
    if ($('g-again')) $('g-again').onclick = () => location.reload();
    if ($('g-out')) $('g-out').onclick = () => Store.signOut();
    if ($('g-guest')) $('g-guest').onclick = () => Store.enterGuest();
  }
  const GUEST_NOTE = '訪客模式下資料無法同步，只存在這台裝置的這個瀏覽器。清除瀏覽器資料或太久沒打開，紀錄可能會不見，請定期匯出 Excel。';
  const ACCT_NOTE = $('acct-note').textContent;
  /* 進到網站：登入帳號或訪客 */
  function inAs(o) {
    const g = !!o.guest;
    document.body.classList.toggle('guest', g); $('guest-tag').hidden = !g;
    $('who-l').textContent = g ? '目前是：' : '目前登入：';
    $('who').textContent = g ? '訪客（沒有登入）' : o.email || '';
    $('sync').textContent = g ? '訪客模式下資料無法同步，只存在這台裝置的這個瀏覽器。' : Store.pending ? `有 ${Store.pending} 筆還沒上傳，連上網路後會自動上傳。` : '全部紀錄都已經存進雲端。';
    $('acct-note').textContent = g ? '清除瀏覽器資料、用無痕模式、換瀏覽器，或太久沒打開這個網站（iPhone 大約 7 天），紀錄可能會不見，請定期匯出 Excel。加到主畫面再打開比較不會被清掉。之後改用 Google 帳號登入，可以把這些紀錄搬進帳號。' : ACCT_NOTE;
    $('out').textContent = g ? '改用 Google 帳號登入' : '登出';
    $('g-clear').hidden = !g; $('sync-go').hidden = g; guestButtons(); installUI();
  }
  const guestCount = () => { const l = Store.guestList(); return { cars: l.filter(x => x[0] === 'vehicles').length, recs: l.filter(x => x[0] === 'records').length, list: l }; };
  const guestButtons = () => { $('g-move').hidden = Store.guest || !Store.email || !Store.guestList().length; };
  const seenKey = () => 'vr-guest-seen:' + (Store.email || '').toLowerCase();
  let offered = false;
  /* 登入後，這台裝置有訪客紀錄就問要不要搬進帳號（同一份只問一次，帳號區有按鈕可以再搬） */
  async function offerMove(always) {
    if (Store.guest || !Store.email) return;
    const g = guestCount(); if (!g.list.length) return guestButtons();
    const sig = Store.guestSig();
    if (!always && mem.get(seenKey()) === sig) return;
    if (!await ask('這台裝置有訪客紀錄', `有 ${g.cars} 輛車、${g.recs} 筆紀錄是用訪客模式記的，要搬進 ${Store.email} 嗎？搬進帳號後就能在其他裝置同步。`, '搬進帳號')) { mem.set(seenKey(), sig); return; }
    const ids = new Set(cars.map(c => c.id)), more = g.list.filter(([c, id]) => c === 'vehicles' && !ids.has(id)).length;
    if (cars.length + more > L.CAR_MAX) { toast(`帳號裡的車加上訪客的車會超過 ${L.CAR_MAX} 輛，先刪掉幾輛再搬。`); return; }
    banner('正在搬訪客紀錄…');
    try { await Store.writeMany(g.list, (i, n) => banner(`正在搬訪客紀錄… ${i} / ${n}`)); }
    catch (e) { banner(''); toast('搬到一半停住：' + why(e) + ' 再按一次「把這台裝置的訪客紀錄搬進帳號」會接著搬。'); guestButtons(); return; }
    banner('');
    if (await ask('搬好了', `已經把 ${g.cars} 輛車、${g.recs} 筆紀錄搬進帳號。要清掉這台裝置上的訪客資料嗎？帳號裡的紀錄不受影響。`, '清掉訪客資料')) { Store.clearGuest(); toast('已清掉這台裝置的訪客資料。'); }
    else mem.set(seenKey(), Store.guestSig());
    guestButtons();
  }
  $('g-move').onclick = () => offerMove(true);
  $('g-clear').onclick = async () => {
    if (!await ask('清除訪客資料', '這台裝置上用訪客模式記的車和紀錄都會刪掉，沒辦法復原。建議先到設定頁匯出一份備份。', '清除並回到登入畫面')) return;
    Store.clearGuest(); Store.leaveGuest();
  };
  $('out').onclick = async () => {
    if (Store.guest) return Store.leaveGuest();
    if (Store.pending && !await ask('還有紀錄沒上傳', `有 ${Store.pending} 筆還沒存進雲端，現在登出會不見。建議連上網路，等上傳完再登出。`, '還是要登出')) return;
    Store.signOut();
  };
  /* 設定頁最上面的兩個按鈕和最下面的版本（v4.9） */
  const READ_WHY = { 'permission-denied': '這個帳號不能讀取紀錄，可能已經被停用，請找網站擁有者。', 'resource-exhausted': '今天的免費額度用完了，台灣時間下午 4 點（夏季下午 3 點）以後會恢復。' };
  $('sync-go').onclick = async () => {
    const b = $('sync-go'), t0 = b.textContent; let t;
    b.disabled = true; b.textContent = '同步中…';
    try { await Store.syncNow(); t = new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) + ' 同步好了，這台和雲端的紀錄一樣。'; }
    catch (e) {
      const c = e && e.code, n = Store.pending, off = c === 'offline', far = off || c === 'timeout' || c === 'unavailable';
      if (!far) console.error(c || e);
      t = READ_WHY[c] || (far ? `${off ? '現在沒有網路' : '連不到雲端'}，這次沒有同步到${n ? `，還有 ${n} 筆沒上傳` : ''}。已經記的都還在，連上網路後會自動同步。` : '同步沒有成功，請重新整理頁面再試一次。');
    }
    $('sync').textContent = t; b.disabled = false; b.textContent = t0;
  };
  /* 分享網址：手機、平板跳出系統的分享選單，電腦直接複製。帶 openExternalBrowser=1，在 LINE 裡點開會直接用手機的瀏覽器打開 */
  const SHARE = location.origin + location.pathname.replace(/index\.html$/, '') + '?openExternalBrowser=1';
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) { }
    const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.append(a); a.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { }
    a.remove(); return ok;
  }
  $('share').onclick = async () => {
    if (mobile() && navigator.share) try { return await navigator.share({ title: document.title, url: SHARE }); } catch (e) { if (e && e.name === 'AbortError') return; } // 按取消就不用再做什麼
    toast(await copyText(SHARE) ? '已複製網址，可以貼給別人。' : '這個瀏覽器不能複製，請自己複製網址列的網址。');
  };
  const meta = n => document.querySelector(`meta[name=${n}]`).content, ymd = d => d.slice(0, 10).split('-').map(Number).join('/') + d.slice(10); // 後面的幾點幾分照寫（v5.0，台灣時間）
  /* ---------- 版本與更新（v5.5，照分帳工具的「版本與更新」卡） ----------
     檢查更新：直接讀網站上的 version.txt（第一行版本、第二行上架時間，tools/release.py 寫），sw.js 不攔，一定問網站。
     查到新版就讓手機在背景先下載，下載好頂端出現「有新版，點這裡更新」；還是按了才換（2026-12-27 決定）。
     手動更新：有新版就馬上換；沒有新版（或 30 秒沒下載好）就清掉手機存的網站檔案、取消離線功能再重新整理，打開後會重新下載。
     Firebase 存的紀錄（還沒上傳的也是）和訪客資料都不在清的範圍。 */
  const VER = meta('version'), CHK = 'vr-check', FILES = ['./', 'index.html', 'firebase-config.js', 'logic.js', 'excel.js', 'store.js', 'app.js', 'drag-sort.js', 'drag-sort.css', 'manifest.webmanifest']; // 要和 sw.js 的 OWN 一樣（圖示除外），計算測試會比
  let swReg = null, asked = false;
  const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return x[0] !== y[0] ? x[0] > y[0] : x[1] > y[1]; }; // a 比 b 新
  const lastChk = () => { try { const c = JSON.parse(mem.get(CHK) || 'null'); return c && c.at ? c : null; } catch { return null; } };
  const hm = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return (d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '/') + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  const chkText = c => !c ? '還沒檢查過' : hm(c.at) + '・' + (c.fail ? '連不上網站，沒查到' : newer(c.v, VER) ? '有新版 v' + c.v + (c.b ? '（' + ymd(c.b) + ' 上架）' : '') : '已經是最新');
  $('vu-ver').textContent = 'v' + VER; $('vu-rel').textContent = ymd(meta('released')); $('vu-chk').textContent = chkText(lastChk());
  async function checkUpdate() {
    let c; const ac = new AbortController(), t = setTimeout(() => ac.abort(), 15000); // 15 秒沒回算連不上
    try {
      const r = await fetch('version.txt?t=' + Date.now(), { cache: 'no-store', signal: ac.signal });
      if (!r.ok) throw new Error(r.status);
      const [v, b] = (await r.text()).trim().split(/\r?\n/).map(x => x.trim());
      if (!/^\d+\.\d+$/.test(v || '')) throw new Error('看不懂');
      c = { at: Date.now(), v, b: /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(b || '') ? b : '' };
    } catch { c = { at: Date.now(), fail: true }; }
    clearTimeout(t); mem.set(CHK, JSON.stringify(c)); $('vu-chk').textContent = chkText(c);
    c.new = !c.fail && newer(c.v, VER);
    if (c.new && swReg) swReg.update().catch(() => { }); // 先在背景下載，好了頂端會出現更新提示
    return c;
  }
  const busy = (b, t) => { b.disabled = !!t; b.textContent = t || b.dataset.label; };
  $('vu-check').dataset.label = '檢查更新'; $('vu-force').dataset.label = '手動更新';
  $('vu-check').onclick = async e => {
    if (navigator.onLine === false) return toast('沒有網路，連上網路再檢查。');
    const b = e.currentTarget; busy(b, '檢查中…'); const c = await checkUpdate(); busy(b);
    toast(c.fail ? '連不上網站，等一下再試。' : c.new ? `有新版 v${c.v}，按「手動更新」就能換。` : '已經是最新版。');
  };
  const swReady = (reg, ms) => new Promise(res => { // 等新版下載好，ms 毫秒沒好就算了
    if (reg.waiting) return res(reg.waiting);
    const t = setTimeout(() => res(null), ms), done = w => { clearTimeout(t); res(w); };
    const watch = i => { const f = () => { if (i.state === 'installed') done(i); else if (i.state === 'redundant') done(null); }; i.addEventListener('statechange', f); f(); };
    if (reg.installing) watch(reg.installing); else reg.addEventListener('updatefound', () => reg.installing && watch(reg.installing), { once: true });
  });
  $('vu-force').onclick = async e => {
    if (navigator.onLine === false) return toast('沒有網路，連上網路再更新。');
    const b = e.currentTarget; busy(b, '更新中…'); $('vu-check').disabled = true;
    const c = await checkUpdate();
    if (c.fail) { busy(b); $('vu-check').disabled = false; return toast('連不上網站，現在更新不了，等一下再試。'); }
    const sw = navigator.serviceWorker;
    try {
      if (c.new && swReg && sw && sw.controller) {
        await swReg.update().catch(() => { });
        const w = await swReady(swReg, 30000);
        if (w) { asked = true; w.postMessage('skip'); setTimeout(() => location.reload(), 5000); return; } // 換好會自己重新整理；5 秒沒換就直接重新整理
      }
      if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.filter(k => k.startsWith('vr-')).map(k => caches.delete(k))); }
      if (swReg) await swReg.unregister();
      await Promise.all(FILES.map(f => fetch(f, { cache: 'reload' }).catch(() => { }))); // 瀏覽器自己的快取也換新（沒有離線功能的瀏覽器靠這個）
    } catch { }
    location.reload();
  };
  function start() {
    route();
    let slow = null;
    Store.start({
      state(st, o) { gate(st, o); clearTimeout(slow); if (st === 'in') slow = setTimeout(() => { if (!loaded()) banner('還連不到紀錄資料，網路恢復後會自動更新。'); }, 10000); },
      data(col, list, live) {
        if (col === 'vehicles') cars = list.sort(byOrd);
        else recs = list.filter(r => L.isDate(r.date) && L.TYPES[r.type]);
        ready[col] = true; if (live && loaded()) { clearTimeout(slow); banner(''); }
        draw(); restore();
        if (live && loaded() && !offered && !Store.guest) { offered = true; offerMove(false); }
      },
      pending(n) { $('sync').textContent = n ? `有 ${n} 筆還沒上傳，連上網路後會自動上傳。` : '全部紀錄都已經存進雲端。'; },
      error(e, when) {
        console.error(e && e.code);
        if (when === 'sync') banner(READ_WHY[e && e.code] || '和紀錄資料的連線中斷了，請重新整理頁面。');
        else toast('有紀錄沒有存進雲端：' + why(e) + ' 重新整理可以看到雲端上的樣子。');
      }
    });
  }
  /* ---------- 裝到手機（PWA）、有新版提示（v2.3） ---------- */
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIos = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let installer = null, installed = false;
  /* 首頁小卡（v3.4）：手機和平板用瀏覽器打開、還沒裝成 App 才顯示；按「不用了」這台裝置就不再出現，設定頁的「裝到手機」照舊 */
  const mobile = () => /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent) || isIos();
  const INST_NO = 'vr-inst-no';
  const installUI = () => {
    const app = standalone() || installed;
    $('inst-go').hidden = app || !installer;
    $('inst-ios').hidden = app || !!installer || !isIos();
    $('inst-and').hidden = app || !!installer || isIos() || !mobile();
    $('inst').hidden = $('inst-go').hidden && $('inst-ios').hidden && $('inst-and').hidden;
    $('hi-go').hidden = $('inst-go').hidden;
    $('hi-ios').hidden = $('inst-ios').hidden;
    $('hi-guest').hidden = !Store.guest;
    $('home-inst').hidden = ($('inst-go').hidden && $('inst-ios').hidden) || !mobile() || !!mem.get(INST_NO);
  };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; installUI(); });
  addEventListener('appinstalled', () => { installed = true; installer = null; installUI(); toast('已經裝到手機，之後可以從桌面的「保養紀錄」打開。'); });
  $('inst-go').onclick = $('hi-go').onclick = async () => {
    if (!installer) return;
    const e = installer; installer = null; e.prompt();
    try { await e.userChoice; } catch (x) { }
    installUI();
  };
  $('hi-no').onclick = () => { mem.set(INST_NO, '1'); installUI(); toast('之後想裝，可以到設定頁的「裝到手機」。'); };
  installUI();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && loaded() && L.today() !== drawnDay) draw(); });
  /* 新版的 sw.js 裝好後先等著，畫面上方顯示「有新版，點這裡更新」；按了才換新版並重新整理，免得打到一半被刷掉 */
  const sw = 'serviceWorker' in navigator && !window.SW_OFF && window.isSecureContext ? navigator.serviceWorker : null;
  if (sw) {
    sw.register('sw.js').then(reg => {
      swReg = reg;
      /* 先問等著的新版是第幾版、哪天上架（v4.9），一起顯示；1 秒沒回就先只寫「有新版」 */
      const show = () => {
        const w = reg.waiting; if (!w || !sw.controller) return;
        const c = new MessageChannel(), open = () => { if (reg.waiting === w) $('upd').hidden = false; };
        c.port1.onmessage = e => { if (reg.waiting === w) $('upd-ver').textContent = `版本 v${e.data.ver}・上架日期 ${ymd(e.data.date)}${e.data.time ? ' ' + e.data.time : ''}`; open(); };
        w.postMessage('about', [c.port2]); setTimeout(open, 1000);
      };
      show();
      reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') show(); }); });
      const check = () => reg.update().catch(() => { });
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      setInterval(check, 60 * 60 * 1000);
      $('upd-go').onclick = () => { asked = true; $('upd-go').disabled = true; if (reg.waiting) reg.waiting.postMessage('skip'); else location.reload(); };
    }).catch(() => { });
    sw.addEventListener('controllerchange', () => { if (asked) location.reload(); });
  }
  /* 打開時和回到前景（離上次超過 1 小時）記一次「上次檢查」（v5.5） */
  const autoChk = () => { if (navigator.onLine !== false) checkUpdate(); };
  autoChk();
  document.addEventListener('visibilitychange', () => { const c = lastChk(); if (document.visibilityState === 'visible' && (!c || Date.now() - c.at > 36e5)) autoChk(); });
  start();
}
