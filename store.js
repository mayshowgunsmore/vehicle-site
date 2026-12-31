/* 登入與存檔：Firebase（Google 登入＋Firestore）。
   資料放在 users/<登入編號>/vehicles/<編號>、users/<登入編號>/records/<編號>，每個人只讀寫自己的。
   只讀有變動的：每份文件都有 updatedAt（伺服器時間）。打開時先拿這台裝置存著的，再只向伺服器要上次之後有改的。
   刪除不真的刪，改成 { deleted: true } 留著，其他裝置才同步得到。
   任何信箱驗證過的 Google 帳號都能用（v4.3 起拿掉 allowedUsers 名單）。
   封鎖：blockedUsers/<小寫 Gmail> 有這份文件的帳號讀寫不了（在 Firebase 主控台加），畫面顯示「這個帳號已停用」。
   訪客模式（v2.1）：不登入、不碰 Firebase，資料只存在這台裝置的瀏覽器（localStorage 的 vr-guest:vehicles、vr-guest:records），不會同步。 */
window.Store = (() => {
  const COLS = ['vehicles', 'records'];
  const mem = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { } }, del(k) { try { localStorage.removeItem(k); } catch { } } };
  const MODE = 'vr-mode', GKEY = c => 'vr-guest:' + c;
  let guest = false;
  let H = {}, auth = null, fs = null, user = null, offs = [], data = {}, ok = {}, dirty = {}, persist = Promise.resolve(false), waiting = 0, run = 0, broken = false;
  const dirtyCount = () => COLS.reduce((n, c) => n + (dirty[c] ? dirty[c].size : 0), 0);
  const pendingCount = () => Math.max(waiting, dirtyCount());
  const tell = () => H.pending && H.pending(pendingCount());
  const served = {}; // 每個類別第一次從伺服器拿到幾份（就是打開網站時讀了幾次），測試用
  /* 直接到 Google 登入（v4.5 iPhone、iPad 開始，v4.6 起所有裝置都用這個，不再開小視窗）：整頁到 Google，選好帳號直接回到這個網站，
     不經過 Firebase 的中間頁（<專案>.firebaseapp.com 那頁要靠瀏覽器暫存接續，iPhone 會擋住或清掉，畫面就停在 missing initial state）。
     回來時網址的 # 後面帶著這次的登入憑證，程式一載入就拿走並從網址清掉；state 對不上的不收。 */
  const DKEY = 'vr-oauth', DIRECT_MAX = 30 * 60000;
  const home = () => location.origin + location.pathname.replace(/index\.html$/, '');
  let back = (() => {
    const q = new URLSearchParams(location.hash.slice(1));
    if (!q.has('state') || !(q.has('access_token') || q.has('error'))) return null;
    let was = {}; try { was = JSON.parse(mem.get(DKEY)) || {}; } catch { }
    mem.del(DKEY);
    history.replaceState(null, '', location.pathname + location.search + (was.hash || ''));
    if (!was.state || was.state !== q.get('state') || !(Date.now() - was.at < DIRECT_MAX)) return { code: 'state' };
    if (q.has('error')) return { code: q.get('error') === 'access_denied' ? 'user-cancelled' : q.get('error') };
    return { token: q.get('access_token') };
  })();
  /* 登入按鈕：回傳要寫在按鈕下面的字，正常離開到 Google 時是空的 */
  function signIn() {
    if (!window.GOOGLE_CLIENT_ID) return '網站還沒設定好 Google 登入，請找網站擁有者。';
    if (navigator.onLine === false) return signInWhy({ code: 'network' });
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    mem.set(DKEY, JSON.stringify({ state, at: Date.now(), hash: location.hash }));
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: window.GOOGLE_CLIENT_ID, redirect_uri: home(), response_type: 'token', scope: 'openid email profile', state, prompt: 'select_account' }));
    return '';
  }
  const say = (state, extra) => H.state && H.state(state, { email: user && user.email, ...extra });
  const clean = d => { const { updatedAt, deleted, ...rest } = d; return rest; };
  const col = c => fs.collection('users/' + user.uid + '/' + c);
  const key = c => 'vr-sync:' + user.uid + ':' + c;
  const emit = (c, live) => H.data && H.data(c, [...data[c].values()], live);
  const msOf = t => t && typeof t.toMillis === 'function' ? t.toMillis() : 0;

  function start(hooks) {
    H = hooks || {};
    if (mem.get(MODE) === 'guest') return guestStart();
    const cfg = window.FIREBASE_CONFIG;
    if (!cfg || !cfg.projectId) return say('noconfig');
    if (!window.firebase || !firebase.firestore || !firebase.auth) return say('error', { msg: '連不到登入服務，請檢查網路後重新整理。' });
    firebase.initializeApp(cfg);
    auth = firebase.auth(); fs = firebase.firestore();
    const emu = window.FIREBASE_EMULATOR;
    if (emu) { fs.useEmulator(emu.firestore[0], emu.firestore[1]); auth.useEmulator(emu.auth, { disableWarnings: true }); }
    fs.settings({ cacheSizeBytes: firebase.firestore.CACHE_SIZE_UNLIMITED, merge: true });
    persist = fs.enablePersistence({ synchronizeTabs: true }).then(() => true, () => false);
    // 剛從 Google 回來：先用憑證登入，這段時間顯示載入中，失敗才回登入畫面說明
    const got = back; back = null;
    let busy = !!(got && got.token), msg = got && got.code ? signInWhy(got) : '';
    if (busy) auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(null, got.token))
      .catch(e => { busy = false; msg = signInWhy(e); if (!user) say('out', { msg }); });
    auth.onAuthStateChanged(u => {
      stop(); user = u;
      if (u) { busy = false; msg = ''; begin(++run); } else say(busy ? 'loading' : 'out', { msg });
    });
  }

  async function begin(me) {
    say('loading'); broken = false;
    await persist;
    if (me !== run) return;
    const email = (user.email || '').toLowerCase();
    // 查封鎖名單：沒網路或逾 1.5 秒沒回應就先開本機快取，背景查到被封鎖再立刻鎖起來
    const check = fs.doc('blockedUsers/' + email).get().then(d => {
      if (me !== run) return false;
      if (d.exists) { run++; stop(); say('denied'); return true; }
      return false;
    }, e => {
      if (me !== run) return false;
      if (e && e.code === 'permission-denied') { run++; stop(); say('denied'); return true; }
      return false;
    });
    const blocked = navigator.onLine === false ? false
      : await Promise.race([check, new Promise(r => setTimeout(() => r(false), 1500))]);
    if (me !== run || blocked) return;
    say('in');
    for (const c of COLS) sync(c, me);
  }

  async function sync(c, me) {
    data[c] = new Map(); ok[c] = false; dirty[c] = new Set();
    let cached = null;
    try { cached = await col(c).get({ source: 'cache' }); } catch { }
    if (me !== run) return;
    if (cached) cached.forEach(d => {
      put(c, d);
      if (d.metadata && d.metadata.hasPendingWrites) dirty[c].add(d.id);
    });
    if (dirty[c].size) tell();
    // 這台裝置沒有存著東西（新裝置、清過資料）就從頭讀
    const since = cached && cached.size ? +mem.get(key(c)) || 0 : 0;
    if (cached && cached.size) emit(c, false);
    const q = col(c).where('updatedAt', '>=', firebase.firestore.Timestamp.fromMillis(since));
    offs.push(q.onSnapshot({ includeMetadataChanges: true }, s => {
      if (me !== run) return;
      s.docChanges().forEach(ch => {
        if (ch.type === 'removed') { dirty[c].delete(ch.doc.id); }
        else {
          put(c, ch.doc);
          if (ch.doc.metadata && ch.doc.metadata.hasPendingWrites) dirty[c].add(ch.doc.id);
          else dirty[c].delete(ch.doc.id);
        }
      });
      tell();
      if (!s.metadata.fromCache) {
        let top = +mem.get(key(c)) || 0;
        s.docs.forEach(d => { if (!d.metadata.hasPendingWrites) top = Math.max(top, msOf(d.get('updatedAt'))); });
        if (!ok[c]) served[c] = s.size;
        mem.set(key(c), String(top)); ok[c] = true;
      }
      emit(c, !s.metadata.fromCache);
    }, e => { if (me !== run) return; broken = true; if (H.error) H.error(e, 'sync'); }));
  }

  /* 手動同步（v4.9）：平常有變動會自動同步，這是給想馬上確認、或手機睡很久連線卡住時按的。
     關掉連線再打開（卡住的會重連、沒上傳的再送一次）→ 等沒上傳的都送完 → 直接向伺服器要上次之後有改的。
     全部做完才算好；沒網路、15 秒沒做完、被拒絕就丟出錯誤，已經記的不受影響。
     「關掉再打開」要一次做完才能做下一次：連續打開兩次，Firebase 會同時開兩條寫入的連線，整個壞掉（INTERNAL ASSERTION FAILED）。 */
  let link = Promise.resolve();
  const relink = () => link = link.catch(() => { }).then(async () => { try { await fs.disableNetwork(); } finally { await fs.enableNetwork(); } });
  function syncNow() {
    if (guest || !user) return Promise.reject({ code: 'unauthenticated' });
    if (navigator.onLine === false) return Promise.reject({ code: 'offline' });
    if (broken) { location.reload(); return new Promise(() => { }); } // 自動同步已經被雲端中斷，重新整理才會再接上
    const me = run, work = (async () => {
      await relink();
      await fs.waitForPendingWrites();
      for (const c of COLS) {
        const saved = +mem.get(key(c)) || 0;
        const since = data[c].size || ok[c] ? saved : 0;
        const s = await col(c).where('updatedAt', '>=', firebase.firestore.Timestamp.fromMillis(since)).get({ source: 'server' });
        if (me !== run) return;
        let top = saved;
        s.docs.forEach(d => {
          put(c, d);
          if (!d.metadata || !d.metadata.hasPendingWrites) {
            top = Math.max(top, msOf(d.get('updatedAt')));
            if (dirty[c]) dirty[c].delete(d.id);
          }
        });
        if (top > saved) mem.set(key(c), String(top));
        ok[c] = true;
        tell();
        emit(c, true);
      }
    })();
    work.catch(() => { });
    return Promise.race([work, new Promise((_, no) => setTimeout(() => no({ code: 'timeout' }), 15000))]);
  }

  function put(c, d) {
    const v = d.data({ serverTimestamps: 'estimate' });
    if (!v || v.deleted) data[c].delete(d.id); else data[c].set(d.id, { ...clean(v), id: d.id });
  }

  /* ---------- 訪客模式 ---------- */
  const gread = c => { try { const o = JSON.parse(localStorage.getItem(GKEY(c)) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
  function guestStart() {
    guest = true;
    say('in', { guest: true });
    for (const c of COLS) gload(c);
    // 同一台裝置開了兩個分頁時，另一頁改了就跟著更新
    window.addEventListener('storage', e => {
      if (e.key === MODE) return location.reload();
      const c = COLS.find(x => e.key === GKEY(x)); if (c) gload(c);
    });
  }
  function gload(c) { data[c] = new Map(Object.entries(gread(c)).map(([id, v]) => [id, { ...v, id }])); ok[c] = true; emit(c, true); }
  /* 一次寫進瀏覽器；空間不夠就整包不存，丟出 quota */
  function gsave(list) {
    const by = {}, old = {};
    for (const c of COLS) { by[c] = gread(c); old[c] = localStorage.getItem(GKEY(c)); }
    for (const [c, id, o] of list) { if (o) by[c][id] = o; else delete by[c][id]; }
    try { for (const c of COLS) localStorage.setItem(GKEY(c), JSON.stringify(by[c])); }
    catch (e) {
      for (const c of COLS) try { old[c] == null ? localStorage.removeItem(GKEY(c)) : localStorage.setItem(GKEY(c), old[c]); } catch { }
      throw { code: 'quota' };
    }
  }
  function enterGuest() { mem.set(MODE, 'guest'); location.reload(); }
  function leaveGuest() { mem.del(MODE); location.reload(); }
  /* 這台裝置存著的訪客資料（登入時用來搬進帳號） */
  function guestList() { return COLS.flatMap(c => Object.entries(gread(c)).map(([id, o]) => [c, id, o])); }
  /* 訪客資料的指紋（內容有變就不同），用來記住「這份已經問過要不要搬」 */
  function guestSig() { const t = COLS.map(c => localStorage.getItem(GKEY(c)) || '').join('|'); let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return t.length + '.' + h; }
  function clearGuest() { for (const c of COLS) mem.del(GKEY(c)); if (guest) for (const c of COLS) gload(c); }

  function stop() { offs.forEach(f => f()); offs = []; data = {}; ok = {}; dirty = {}; }

  /* 存檔：畫面先改，再等伺服器最多 1.5 秒。被拒絕就丟出錯誤；沒網路或比較慢就先算存好，連上網路後自動上傳。 */
  const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
  const body = o => o ? { ...o, updatedAt: stamp() } : { deleted: true, updatedAt: stamp() };
  function local(c, id, o) { if (!data[c]) return; if (o) data[c].set(id, { ...o, id }); else data[c].delete(id); emit(c, ok[c]); }
  function settle(p, n) {
    waiting += n; tell();
    const done = p.finally(() => { waiting -= n; tell(); });
    return new Promise((res, rej) => {
      let fast = true;
      const t = setTimeout(() => { fast = false; res(); }, navigator.onLine === false ? 0 : 1500);
      done.then(() => { clearTimeout(t); res(); }, e => { clearTimeout(t); if (fast) rej(e); else if (H.error) H.error(e, 'late'); });
    });
  }
  function write(c, id, o) {
    if (guest) { try { gsave([[c, id, o]]); } catch (e) { return Promise.reject(e); } local(c, id, o); return Promise.resolve(); }
    if (!user) return Promise.reject({ code: 'unauthenticated' });
    const before = data[c] && data[c].get(id);
    local(c, id, o);
    return settle(col(c).doc(id).set(body(o)), 1).catch(e => { local(c, id, before ? clean(before) : null); throw e; });
  }
  /* 一次存很多筆（匯入、刪車）：每 400 筆一包 */
  async function writeMany(list, tick) {
    if (guest) { gsave(list); for (const [c, id, o] of list) local(c, id, o); if (tick) tick(list.length, list.length); return; }
    if (!user) throw { code: 'unauthenticated' };
    for (let i = 0; i < list.length; i += 400) {
      const part = list.slice(i, i + 400), b = fs.batch();
      for (const [c, id, o] of part) { b.set(col(c).doc(id), body(o)); local(c, id, o); }
      await settle(b.commit(), part.length);
      if (tick) tick(Math.min(i + 400, list.length), list.length);
    }
  }

  function signInWhy(e) {
    const c = e && e.code || '';
    if (c === 'user-cancelled') return '';
    if (/network/.test(c)) return '連不到 Google，請檢查網路後再試一次。';
    return '登入沒有成功，請再試一次。';
  }
  /* 登出時把這台裝置存著的紀錄清掉，別人用同一台才看不到；雲端的紀錄還在 */
  async function signOut() {
    const uid = user && user.uid; run++; stop();
    await auth.signOut();
    if (uid) for (const c of COLS) mem.del('vr-sync:' + uid + ':' + c);
    try { await fs.terminate(); await fs.clearPersistence(); } catch { }
    location.reload();
  }

  /* 一般瀏覽器下載 */
  function download(name, blob) {
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  return { start, write, writeMany, syncNow, signIn, signOut, download, enterGuest, leaveGuest, guestList, guestSig, clearGuest,
    get guest() { return guest; }, get email() { return user && user.email; }, get pending() { return pendingCount(); }, served };
})();
