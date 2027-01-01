/* 離線用：把網站檔案和 Firebase 元件存在手機上，沒網路也打得開。
   網站自己的檔案先用存著的（Cache-First，秒開且保證同版一致，按「更新」或關掉重開換版才換）；
   version.txt（v5.5）不攔、不存，檢查更新時一定問網站。
   安裝時強制重新抓取網站檔案，避免吃到瀏覽器快取的舊檔。Excel 元件在第一次匯出或匯入時才抓下來存。
   Google 登入和 Firestore 的連線都不經過這裡（不攔、不存）。
   紀錄本身由 Firebase 存在手機上（訪客模式存在瀏覽器），不經過這裡。 */
const VER = '5.5', DATE = '2027-01-01', TIME = '11:23'; // 版本號、上架日期和時間（台灣時間），要和 index.html 的 version、released 一樣，用 tools/release.py 改；日期和時間分開放，v4.9 的畫面只認得日期
const NAME = 'vr-' + VER;
const FB = 'https://www.gstatic.com/firebasejs/13.5.1/';
const OWN = ['./', 'index.html', 'firebase-config.js', 'logic.js', 'excel.js', 'store.js', 'app.js', 'drag-sort.js', 'drag-sort.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
const LIBS = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js'].map(f => FB + f);

self.addEventListener('install', e => {
  const own = OWN.map(u => new Request(u, { cache: 'reload' }));
  e.waitUntil(caches.open(NAME).then(c => c.addAll([...own, ...LIBS])).then(() => { if (!self.registration.active) return self.skipWaiting(); }));
});
self.addEventListener('message', e => {
  if (e.data === 'skip') self.skipWaiting();
  if (e.data === 'about' && e.ports[0]) e.ports[0].postMessage({ ver: VER, date: DATE, time: TIME }); // 畫面問等著的新版是第幾版（v4.9）
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('vr-') && k !== NAME).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || (u.origin === location.origin && /\/(sw\.js|version\.txt)$/.test(u.pathname))) return; // version.txt 給「檢查更新」用（v5.5），一定要問網站，不能拿手機存著的
  if (u.origin === location.origin) {
    e.respondWith(
      caches.open(NAME).then(c => c.match(r, { ignoreSearch: true }).then(m => m || fetch(r).then(res => {
        if (res.ok) { const copy = res.clone(); c.put(r, copy); }
        return res;
      }))).catch(() => r.mode === 'navigate' ? caches.open(NAME).then(c => c.match('index.html')) : Response.error())
    );
  } else if (r.url.startsWith(FB) || u.host === 'cdn.jsdelivr.net' || u.host === 'fonts.googleapis.com' || u.host === 'fonts.gstatic.com') {
    e.respondWith(
      caches.open(NAME).then(c => c.match(r).then(m => m || fetch(r).then(res => {
        if (res.ok || res.type === 'opaque') { const copy = res.clone(); c.put(r, copy); }
        return res;
      })))
    );
  }
});
