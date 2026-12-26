/* 登入與存檔：Firebase（Google 登入＋Firestore）。
   資料放在 users/<登入編號>/vehicles/<編號>、users/<登入編號>/records/<編號>，每個人只讀寫自己的。
   只讀有變動的：每份文件都有 updatedAt（伺服器時間）。打開時先拿這台裝置存著的，再只向伺服器要上次之後有改的。
   刪除不真的刪，改成 { deleted: true } 留著，其他裝置才同步得到。
   名單：allowedUsers/<Gmail 地址> 有這份文件的帳號才能用（在 Firebase 主控台加）。
   訪客模式（v2.1）：不登入、不碰 Firebase，資料只存在這台裝置的瀏覽器（localStorage 的 vr-guest:vehicles、vr-guest:records），不會同步。 */
window.Store = (() => {
  const COLS = ['vehicles', 'records'];
  const mem = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { } }, del(k) { try { localStorage.removeItem(k); } catch { } } };
  const MODE = 'vr-mode', GKEY = c => 'vr-guest:' + c;
  let guest = false;
  let H = {}, auth = null, fs = null, user = null, offs = [], data = {}, ok = {}, persist = Promise.resolve(false), waiting = 0, run = 0;
  const served = {}; // 每個類別第一次從伺服器拿到幾份（就是打開網站時讀了幾次），測試用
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
    auth.getRedirectResult().catch(e => say('out', { msg: signInWhy(e) }));
    auth.onAuthStateChanged(u => { stop(); user = u; u ? begin(++run) : say('out'); });
  }

  async function begin(me) {
    say('loading');
    await persist;
    const email = (user.email || '').toLowerCase(), okKey = 'vr-ok:' + user.uid;
    try {
      const d = await fs.doc('allowedUsers/' + email).get();
      if (me !== run) return;
      if (!d.exists) { mem.del(okKey); return say('denied'); }
      mem.set(okKey, '1');
    } catch (e) {
      if (me !== run) return;
      if (e && e.code === 'permission-denied') { mem.del(okKey); return say('denied'); }
      if (!mem.get(okKey)) return say('error', { msg: '第一次登入需要網路，連上網路後再重新整理。' });
    }
    say('in');
    for (const c of COLS) sync(c, me);
  }

  async function sync(c, me) {
    data[c] = new Map(); ok[c] = false;
    let cached = null;
    try { cached = await col(c).get({ source: 'cache' }); } catch { }
    if (me !== run) return;
    if (cached) cached.forEach(d => put(c, d));
    // 這台裝置沒有存著東西（新裝置、清過資料）就從頭讀
    const since = cached && cached.size ? +mem.get(key(c)) || 0 : 0;
    if (cached && cached.size) emit(c, false);
    const q = col(c).where('updatedAt', '>=', firebase.firestore.Timestamp.fromMillis(since));
    offs.push(q.onSnapshot({ includeMetadataChanges: true }, s => {
      if (me !== run) return;
      s.docChanges().forEach(ch => { if (ch.type !== 'removed') put(c, ch.doc); });
      if (!s.metadata.fromCache) {
        let top = +mem.get(key(c)) || 0;
        s.docs.forEach(d => { if (!d.metadata.hasPendingWrites) top = Math.max(top, msOf(d.get('updatedAt'))); });
        if (!ok[c]) served[c] = s.size;
        mem.set(key(c), String(top)); ok[c] = true;
      }
      emit(c, !s.metadata.fromCache);
    }, e => H.error && H.error(e, 'sync')));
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

  function stop() { offs.forEach(f => f()); offs = []; data = {}; ok = {}; }

  /* 存檔：畫面先改，再等伺服器最多 1.5 秒。被拒絕就丟出錯誤；沒網路或比較慢就先算存好，連上網路後自動上傳。 */
  const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
  const body = o => o ? { ...o, updatedAt: stamp() } : { deleted: true, updatedAt: stamp() };
  function local(c, id, o) { if (!data[c]) return; if (o) data[c].set(id, { ...o, id }); else data[c].delete(id); emit(c, ok[c]); }
  const tell = () => H.pending && H.pending(waiting);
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
    if (/popup-closed|cancelled-popup|user-cancelled/.test(c)) return '';
    if (/unauthorized-domain/.test(c)) return '這個網址還沒加進 Firebase 的已授權網域，請找網站擁有者。';
    if (/network/.test(c)) return '連不到 Google，請檢查網路後再試一次。';
    return '登入沒有成功，請再試一次。';
  }
  async function signIn() {
    const p = new firebase.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
    try { await auth.signInWithPopup(p); return ''; }
    catch (e) {
      if (/popup-blocked|operation-not-supported/.test(e && e.code || '')) { await auth.signInWithRedirect(p); return ''; }
      return signInWhy(e);
    }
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

  return { start, write, writeMany, signIn, signOut, download, enterGuest, leaveGuest, guestList, guestSig, clearGuest,
    get guest() { return guest; }, get email() { return user && user.email; }, get pending() { return waiting; }, served };
})();
