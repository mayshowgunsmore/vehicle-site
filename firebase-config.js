/* Firebase 網頁設定碼。在 Firebase 主控台「專案設定 > 你的應用程式」複製 firebaseConfig 整段貼進來。
   這段設定本來就會公開在網頁裡，不是密碼；誰能讀寫資料由 Firestore 規則決定（v4.3 起任何 Google 帳號都能用，封鎖名單擋人）。
   留 null 時網站會顯示「網站還沒設定好」。 */
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyAbBOuNcco-Rl0tBSEyVp3d4MpN0AZtzcw",
  authDomain: "ymade-app.firebaseapp.com",
  projectId: "ymade-app",
  storageBucket: "ymade-app.firebasestorage.app",
  messagingSenderId: "798491109167",
  appId: "1:798491109167:web:d1f513fb8e45e3e35ee3da"
};
