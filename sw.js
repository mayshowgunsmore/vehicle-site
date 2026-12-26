/* 離線用：把網站檔案和 Firebase、Excel 元件存在手機上，沒網路也打得開。
   網站自己的檔案先試網路（有新版就用新版），連不上才用存著的；外部元件網址帶版號，存著的就直接用。
   紀錄本身由 Firebase 存在手機上（訪客模式存在瀏覽器），不經過這裡。 */
const NAME = 'vr-2.1';
const FB = 'https://www.gstatic.com/firebasejs/13.5.1/';
const OWN = ['./', 'index.html', 'firebase-config.js', 'logic.js', 'excel.js', 'store.js', 'app.js'];
const LIBS = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js'].map(f => FB + f);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(NAME).then(c => c.addAll([...OWN, ...LIBS])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('vr-') && k !== NAME).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  if (u.origin === location.origin) {
    e.respondWith(fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open(NAME).then(c => c.put(r, copy)); } return res; })
      .catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match('index.html'))));
  } else if (r.url.startsWith(FB) || u.host === 'cdn.jsdelivr.net' || u.host === 'fonts.googleapis.com' || u.host === 'fonts.gstatic.com') {
    e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(NAME).then(c => c.put(r, copy)); } return res; })));
  }
});
