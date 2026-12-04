/* =========================================================
   СЛОЙ ДАННЫХ
   Сайт и админка не знают, где лежат товары: они вызывают функции из ShopDB.
   - firebase-config.js пустой  → режим «файл»: data.js + черновик в браузере
   - firebase-config.js заполнен → режим «Firebase»: база Cloud Firestore

   Категории — дерево. Хранится плоским списком, каждая категория знает своего родителя:
     { id: 'cats', name: 'Для кошек', parent: null }        ← верхний уровень
     { id: 'cats-dry', name: 'Сухой корм', parent: 'cats' } ← внутри «Для кошек»
   Порядок в списке = порядок показа на сайте.
   У товара хранится id категории: categoryId: 'cats-dry'.
   ========================================================= */
(function () {
  const DRAFT_KEY = 'zoo-admin-draft';
  const SDK_URL = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const FALLBACK_CATEGORY = 'Разное';   // сюда попадают товары без категории

  /* ---------- Шаблон сообщения о заказе в WhatsApp ----------
     Слова в фигурных скобках сайт заменяет данными заказа. Шаблон меняется в админке → «Настройки» */
  const DEFAULT_ORDER_TEMPLATE = [
    'Здравствуйте! Новый заказ № {номер} с сайта {магазин}:',
    '',
    '{товары}',
    '',
    'Товары: {сумма}',
    'Доставка: {доставка}',
    'Итого: {итого}',
    '',
    'Имя: {имя}',
    'Телефон: {телефон}',
    '{получение}',
    '{комментарий}',
  ].join('\n');

  // Прежний стандартный шаблон (до номера заказа). Если в базе лежит он без изменений,
  // сайт сам подставит новый — с {номер}. Изменённые вручную шаблоны не трогаем.
  const OLD_DEFAULT_TEMPLATES = [
    DEFAULT_ORDER_TEMPLATE.replace('Новый заказ № {номер} с сайта', 'Новый заказ с сайта'),
  ];

  /* ---------- Номера и статусы заказов ---------- */
  const ORDER_PREFIX = 'ZG';
  // 42 → 'ZG-00042'
  const orderCode = number => `${ORDER_PREFIX}-${String(number).padStart(5, '0')}`;

  const ORDER_STATUSES = {
    new: 'Новый',
    accepted: 'Принят',
    done: 'Выполнен',
    cancelled: 'Отменён',
  };

  // Какие подстановки бывают — для подсказки в админке
  const ORDER_PLACEHOLDERS = {
    'номер': 'номер заказа по порядку, например ZG-00042',
    'магазин': 'название магазина',
    'товары': 'список товаров с количеством и ценой',
    'сумма': 'сумма за товары',
    'доставка': 'стоимость доставки или «бесплатно»',
    'итого': 'итог к оплате',
    'имя': 'имя покупателя',
    'телефон': 'телефон покупателя',
    'получение': '«Адрес: …» или «Получение: самовывоз»',
    'адрес': 'только адрес (пусто при самовывозе)',
    'комментарий': '«Комментарий: …» или ничего',
  };

  // '{имя}' → 'Айгерим'. Незнакомые слова в скобках остаются как есть,
  // а лишние пустые строки (например, когда комментария нет) убираются
  function renderOrderTemplate(template, values) {
    return String(template || DEFAULT_ORDER_TEMPLATE)
      .replace(/\{([^{}]+)\}/g, (match, key) => values[key.trim().toLowerCase()] ?? match)
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const DEFAULTS = {
    settings: {
      name: 'Зоомагазин', city: '', heroTitle: '', whatsapp: '',
      deliveryFee: 0, freeDeliveryFrom: 0, minOrder: 0,
      // Контакты в шапке сайта (пустое поле на сайте не показывается)
      phone: '', address: '', hours: '', mapUrl: '', instagram: '',
      orderTemplate: DEFAULT_ORDER_TEMPLATE,
    },
    theme: {
      mode: 'auto', headerBg: '#1f5f52', headerText: '#ffffff',
      brand: '#1f5f52', accent: '#e0891c', logo: '',
    },
  };

  /* ---------- Дерево категорий ---------- */

  // Прямые подкатегории (parentId = null → верхний уровень)
  const childrenOf = (categories, parentId) =>
    categories.filter(category => category.parent === (parentId ?? null));

  // Путь от верхнего уровня до категории: [Для кошек, Сухой корм, Для стерилизованных]
  function pathTo(categories, id) {
    const path = [];
    let current = categories.find(category => category.id === id);
    while (current && path.length < 50) {   // 50 — защита от зацикливания в испорченных данных
      path.unshift(current);
      current = categories.find(category => category.id === current.parent);
    }
    return path;
  }

  // id категории и всех её подкатегорий на любой глубине (рекурсия)
  function subtreeIds(categories, id) {
    const ids = new Set([id]);
    for (const child of childrenOf(categories, id)) {
      for (const childId of subtreeIds(categories, child.id)) ids.add(childId);
    }
    return ids;
  }

  // Короткий уникальный id: 'c-lq8z3k1a9f'
  const newCategoryId = () => `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  /* ---------- Скидка ---------- */

  // Сегодняшняя дата строкой '2026-12-04' — такие строки можно сравнивать через < и >
  function todayString() {
    const now = new Date();
    const pad = number => String(number).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  const clampDiscount = value => Math.min(90, Math.max(0, Math.round(Number(value) || 0)));

  // Скидка действует, если процент больше нуля и дата окончания ещё не прошла (пустая дата — бессрочно)
  const hasDiscount = product =>
    product.discount > 0 && (!product.discountUntil || product.discountUntil >= todayString());

  // Цена, которую платит покупатель
  const finalPrice = product =>
    hasDiscount(product) ? Math.round(product.price * (100 - product.discount) / 100) : product.price;

  /* ---------- Плашки на карточке ----------
     Справа сверху — плашка на выбор (или никакой). Чтобы добавить новую:
     положите картинку в папку img и допишите строку в этот список */
  const BADGES = [
    { id: 'skidka',  label: 'Скидка', src: 'img/skidka.svg' },
    { id: 'aktsiya', label: 'Акция',  src: 'img/aktsiya.svg' },
  ];
  // Слева сверху — метка «Хит», включается отдельной галочкой (product.hit)
  const HIT_BADGE = { label: 'Хит', src: 'img/hit-gold.svg' };

  // product.badge: '' — без плашки, иначе id из BADGES
  const badgeFor = product => BADGES.find(badge => badge.id === product.badge) ?? null;

  // Всё, чего нет в списке (в том числе старые значения), превращается в «без плашки»
  const cleanBadge = value => (BADGES.some(badge => badge.id === value) ? value : '');

  /* ---------- Приведение данных к одному виду ---------- */
  // Недостающие поля получают значения по умолчанию, id всегда строка (в Firebase id документов — строки).
  // Старый формат (у товара только название категории: category: 'Для кошек') переводится в новый.
  function normalize(raw) {
    const source = raw ?? {};

    const categories = (source.categories ?? []).map(category => ({
      id: String(category.id),
      name: String(category.name ?? '').trim() || 'Без названия',
      parent: category.parent ? String(category.parent) : null,
    }));
    const knownIds = new Set(categories.map(category => category.id));
    // Если родителя нет в списке, категория поднимается на верхний уровень
    for (const category of categories) {
      if (category.parent && !knownIds.has(category.parent)) category.parent = null;
    }

    let needsMigration = false;
    function topCategoryIdByName(name) {
      let found = categories.find(category => category.parent === null && category.name === name);
      if (!found) {
        found = { id: newCategoryId(), name, parent: null };
        categories.push(found);
        knownIds.add(found.id);
      }
      return found.id;
    }

    const products = (source.products ?? []).map((product, index) => {
      const { category, ...rest } = product;   // старое поле category больше не храним
      let categoryId = rest.categoryId ? String(rest.categoryId) : '';
      if (!knownIds.has(categoryId)) {
        needsMigration = true;
        categoryId = topCategoryIdByName(category || FALLBACK_CATEGORY);
      }
      return {
        brand: '', size: '', description: '', image: '', hit: false, order: index,
        ...rest,
        id: String(product.id),
        categoryId,
        price: Number(product.price) || 0,
        discount: clampDiscount(product.discount),
        discountUntil: String(product.discountUntil ?? ''),
        badge: cleanBadge(product.badge),
      };
    });

    // Порядок важен: значения по умолчанию → data.js → сохранённые (база или черновик).
    // Так новые поля (например, контакты) сразу берутся из data.js, пока их не сохранили в админке.
    const fileSettings = window.SHOP_DATA?.settings ?? {};
    const settings = { ...DEFAULTS.settings, ...fileSettings, ...(source.settings ?? {}) };
    // Без названия шапка выглядит пустой — берём название из data.js
    if (!String(settings.name ?? '').trim()) settings.name = fileSettings.name || DEFAULTS.settings.name;
    // Нетронутый старый стандартный шаблон → новый, с номером заказа
    if (!settings.orderTemplate || OLD_DEFAULT_TEMPLATES.includes(settings.orderTemplate)) {
      settings.orderTemplate = DEFAULT_ORDER_TEMPLATE;
    }

    const result = {
      settings,
      theme: { ...DEFAULTS.theme, ...(source.theme ?? {}) },
      categories,
      products,
    };
    // Невидимый флаг: не попадёт в JSON и в data.js. Админка по нему пересохранит данные в новом формате.
    Object.defineProperty(result, 'needsMigration', { value: needsMigration });
    return result;
  }

  /* ---------- Режим «файл» ---------- */
  function readDraft() {
    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
      return draft?.products ? draft : null;
    } catch (error) {
      return null;
    }
  }

  // Может выбросить ошибку QuotaExceededError, если в браузере не хватит места
  const writeDraft = data => localStorage.setItem(DRAFT_KEY, JSON.stringify(data));

  // Заказы в режиме «файл» живут только в этом браузере — для проверки без базы
  const ORDERS_KEY = 'zoo-orders';
  const orderListeners = new Set();
  function readLocalOrders() {
    try { return JSON.parse(localStorage.getItem(ORDERS_KEY)) ?? []; } catch (error) { return []; }
  }
  function writeLocalOrders(list) {
    localStorage.setItem(ORDERS_KEY, JSON.stringify(list));
    const sorted = [...list].sort((a, b) => b.number - a.number);
    orderListeners.forEach(callback => callback(sorted));
  }
  // Заказ, оформленный в соседней вкладке, тоже появится в админке
  window.addEventListener('storage', event => {
    if (event.key === ORDERS_KEY) writeLocalOrders(readLocalOrders());
  });

  const fileMode = {
    mode: 'file',
    async load({ draft = false } = {}) {
      return normalize((draft && readDraft()) || window.SHOP_DATA);
    },
    hasDraft: () => Boolean(readDraft()),
    clearDraft() {
      try { localStorage.removeItem(DRAFT_KEY); } catch (error) { /* хранилище недоступно */ }
    },
    newId(data) {
      const numbers = data.products.map(product => Number(product.id)).filter(Number.isFinite);
      return String(Math.max(0, ...numbers) + 1);
    },
    // В режиме файла всё сохраняется одним черновиком
    async saveProduct(product, data) { writeDraft(data); },
    async saveProducts(products, data) { writeDraft(data); },
    async deleteProduct(id, data) { writeDraft(data); },
    async saveConfig(data) { writeDraft(data); },
    async replaceAll(data) { writeDraft(data); },
    // Входа нет: админка открывается сразу
    onAuth(callback) { callback({ email: null }); },
    async login() {},
    async logout() {},

    // Заказы
    async createOrder(order, textFor) {
      const list = readLocalOrders();
      const number = Math.max(0, ...list.map(item => item.number)) + 1;
      const code = orderCode(number);
      const text = textFor(code);
      writeLocalOrders([...list, { ...order, number, code, text, status: 'new', createdAt: Date.now() }]);
      return { number, code, text };
    },
    watchOrders(callback) {
      orderListeners.add(callback);
      callback(readLocalOrders().sort((a, b) => b.number - a.number));
      return () => orderListeners.delete(callback);
    },
    async updateOrder(number, changes) {
      writeLocalOrders(readLocalOrders().map(item => (item.number === number ? { ...item, ...changes } : item)));
    },
  };

  /* ---------- Режим «Firebase» ---------- */
  function createFirebaseMode(config) {
    const app = firebase.initializeApp(config);
    const firestore = app.firestore();
    const auth = firebase.auth ? app.auth() : null;

    const configDoc = firestore.collection('shop').doc('config');   // настройки, оформление, категории
    const productsCol = firestore.collection('products');            // по документу на товар
    const ordersCol = firestore.collection('orders');                // заказы: документ «42» = заказ ZG-00042
    const counterDoc = firestore.collection('counters').doc('orders');   // { last: 42 } — последний выданный номер

    // id хранится как имя документа, поэтому в сам документ его не пишем
    const withoutId = ({ id, ...rest }) => rest;
    const configOf = data => ({ settings: data.settings, theme: data.theme, categories: data.categories });

    return {
      mode: 'firebase',
      async load() {
        const [configSnap, productsSnap] = await Promise.all([configDoc.get(), productsCol.get()]);
        const config = configSnap.exists ? configSnap.data() : {};
        const products = productsSnap.docs
          .map(doc => ({ id: doc.id, ...doc.data() }))
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        return normalize({ settings: config.settings, theme: config.theme, categories: config.categories, products });
      },
      hasDraft: () => false,
      clearDraft() {},
      newId: () => productsCol.doc().id,
      saveProduct: product => productsCol.doc(product.id).set(withoutId(product)),
      // Несколько товаров одной пачкой (например, после удаления категории)
      async saveProducts(products) {
        const batch = firestore.batch();
        products.forEach(product => batch.set(productsCol.doc(product.id), withoutId(product)));
        await batch.commit();
      },
      deleteProduct: id => productsCol.doc(id).delete(),
      saveConfig: data => configDoc.set(configOf(data)),
      // Полная замена: удалить старые товары и записать новые одной пачкой
      async replaceAll(data) {
        const old = await productsCol.get();
        const batch = firestore.batch();
        old.docs.forEach(doc => batch.delete(doc.ref));
        data.products.forEach((product, index) =>
          batch.set(productsCol.doc(product.id), { ...withoutId(product), order: index }));
        batch.set(configDoc, configOf(data));
        await batch.commit();
      },
      onAuth: callback => auth.onAuthStateChanged(callback),
      login: (email, password) => auth.signInWithEmailAndPassword(email, password),
      logout: () => auth.signOut(),

      // Новый заказ. Транзакция: прочитать счётчик → +1 → записать счётчик и заказ одновременно.
      // Если двое оформляют в одну секунду, база повторит транзакцию у одного из них — номера не совпадут.
      // Правила firestore.rules проверяют, что номер именно следующий и заказ создаётся вместе со счётчиком.
      createOrder(order, textFor) {
        return firestore.runTransaction(async transaction => {
          const snap = await transaction.get(counterDoc);
          const number = (snap.exists ? snap.data().last : 0) + 1;
          const code = orderCode(number);
          const text = textFor(code);
          transaction.set(counterDoc, { last: number });
          transaction.set(ordersCol.doc(String(number)), {
            ...order, number, code, text, status: 'new',
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),   // время сервера, а не телефона покупателя
          });
          return { number, code, text };
        });
      },
      // Последние 500 заказов; новые приходят сами, без перезагрузки страницы
      watchOrders(callback, onError) {
        return ordersCol.orderBy('number', 'desc').limit(500).onSnapshot(snap => {
          callback(snap.docs.map(doc => {
            const item = doc.data({ serverTimestamps: 'estimate' });
            return { ...item, createdAt: item.createdAt?.toMillis?.() ?? Date.now() };
          }));
        }, onError);
      },
      updateOrder: (number, changes) => ordersCol.doc(String(number)).update(changes),
    };
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Не удалось загрузить ${src}`));
      document.head.append(script);
    });
  }

  // Библиотеки Firebase грузим только если база подключена
  async function connect() {
    const config = window.FIREBASE_CONFIG;
    if (!config?.apiKey) return fileMode;

    await loadScript(`${SDK_URL}firebase-app-compat.js`);
    await loadScript(`${SDK_URL}firebase-firestore-compat.js`);
    if (window.SHOP_NEEDS_AUTH) await loadScript(`${SDK_URL}firebase-auth-compat.js`);
    return createFirebaseMode(config);
  }

  window.ShopDB = {
    ready: connect(),   // Promise: дождаться и получить нужный режим
    file: fileMode,     // запасной вариант, если база недоступна
    normalize,
    // Общие правила для сайта и админки
    FALLBACK_CATEGORY,
    childrenOf,
    pathTo,
    subtreeIds,
    newCategoryId,
    hasDiscount,
    finalPrice,
    BADGES,
    HIT_BADGE,
    badgeFor,
    DEFAULT_ORDER_TEMPLATE,
    ORDER_PLACEHOLDERS,
    renderOrderTemplate,
    orderCode,
    ORDER_STATUSES,
  };
})();
