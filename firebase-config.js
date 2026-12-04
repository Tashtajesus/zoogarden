// Подключение к базе данных Firebase (проект zoogarden-5a02e).
//
// Если заменить объект на null, сайт снова будет брать товары из data.js,
// а админка — сохранять черновик в браузере.
//
// Эти ключи не секретные: их видит любой посетитель сайта.
// Защиту даёт файл правил firestore.rules (писать может только администратор).

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyAg3J1xMcnwJReyFmgyZZS6IYZLyhev-f8",
  authDomain: "zoogarden-5a02e.firebaseapp.com",
  projectId: "zoogarden-5a02e",
  storageBucket: "zoogarden-5a02e.firebasestorage.app",
  messagingSenderId: "674856571383",
  appId: "1:674856571383:web:3c9f1628d65a1d78735ef2"
};
