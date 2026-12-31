/* Firebase 網頁設定碼。在 Firebase 主控台「專案設定 > 你的應用程式」複製 firebaseConfig 整段貼進來。
   這段設定本來就會公開在網頁裡，不是密碼；誰能讀寫資料由 Firestore 規則決定（v4.3 起任何 Google 帳號都能用，封鎖名單擋人）。
   留 null 時網站會顯示「網站還沒設定好」。 */
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyA5F9825JrzFIrL6Q54jaOt9OOXGjFNWRU",
  authDomain: "ymade-vehicle-records.firebaseapp.com",
  projectId: "ymade-vehicle-records",
  storageBucket: "ymade-vehicle-records.firebasestorage.app",
  messagingSenderId: "61309997856",
  appId: "1:61309997856:web:ea40b8cc345be26019fd45"
};

/* Google 登入的「用戶端 ID」（公開的，不是密碼；「用戶端密鑰」不要放）。登入時整頁到 Google 要用（v4.6 起所有裝置都靠它，沒填就不能登入）。
   在 Google Cloud 主控台「憑證 > OAuth 2.0 用戶端 ID > Web client」複製，
   同一頁「已授權的重新導向 URI」要有 https://mayshowgunsmore.github.io/vehicle-site/ 。換 Firebase 專案時要一起換。 */
window.GOOGLE_CLIENT_ID = '61309997856-ht275ron6hk9chd3hp4o6l1c4jedomah.apps.googleusercontent.com';
