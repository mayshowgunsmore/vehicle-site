/* 離線用：把網站檔案和 Firebase、Excel 元件存在手機上，沒網路也打得開。
   網站自己的檔案先試網路（不用瀏覽器暫存，有新版就用新版），連不上才用存著的；外部元件網址帶版號，存著的就直接用。
   第一次安裝馬上生效；之後的新版先等著，畫面按「更新」才換（app.js 送 'skip'）。
   Google 登入和 Firestore 的連線都不經過這裡（不攔、不存）。
   紀錄本身由 Firebase 存在手機上（訪客模式存在瀏覽器），不經過這裡。 */
const VER = '5.1', DATE = '2026-12-31', TIME = '11:00'; // 版本號、上架日期和時間（台灣時間），要和 index.html 的 version、released 一樣，用 tools/release.py 改；日期和時間分開放，v4.9 的畫面只認得日期
const NAME = 'vr-' + VER;
const FB = 'https://www.gstatic.com/firebasejs/13.5.1/';
const OWN = ['./', 'index.html', 'firebase-config.js', 'logic.js', 'excel.js', 'store.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
const LIBS = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js'].map(f => FB + f);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(NAME).then(c => c.addAll([...OWN, ...LIBS])).then(() => { if (!self.registration.active) return self.skipWaiting(); }));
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
  if (r.method !== 'GET') return;
  if (u.origin === location.origin) {
    e.respondWith(fetch(r, { cache: 'no-cache' }).then(res => { if (res.ok) { const copy = res.clone(); caches.open(NAME).then(c => c.put(r, copy)); } return res; })
      .catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match('index.html'))));
  } else if (r.url.startsWith(FB) || u.host === 'cdn.jsdelivr.net' || u.host === 'fonts.googleapis.com' || u.host === 'fonts.gstatic.com') {
    e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(NAME).then(c => c.put(r, copy)); } return res; })));
  }
});
