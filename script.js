/* =========================================================
   1. ДАННЫЕ МАГАЗИНА
   Товары, категории, настройки и оформление приходят из ShopDB (db.js):
   из базы Firebase или из файла data.js. Здесь их только показываем.
   ========================================================= */
const isPreview = new URLSearchParams(location.search).has('preview');

// Общие функции из db.js: дерево категорий и скидки работают одинаково на сайте и в админке
// Плашки на карточке (badgeFor) настраиваются в db.js, список BADGES
const { childrenOf, pathTo, subtreeIds, hasDiscount, finalPrice, badgeFor, HIT_BADGE } = ShopDB;

let SHOP = {};        // настройки: название, номер WhatsApp, доставка
let THEME = {};       // оформление: цвета, логотип, тема
let categories = [];  // дерево категорий (плоский список с parent)
let products = [];    // массив товаров

/* Рисунки-заглушки для товаров без фото (SVG) */
const ICONS = {
  paw:  '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="currentColor"><ellipse cx="22" cy="20" rx="6" ry="8"/><ellipse cx="42" cy="20" rx="6" ry="8"/><ellipse cx="11" cy="34" rx="5.5" ry="7"/><ellipse cx="53" cy="34" rx="5.5" ry="7"/><path d="M32 30c-9 0-17 10-17 17 0 5 4 7 8 7 4 0 6-2 9-2s5 2 9 2c4 0 8-2 8-7 0-7-8-17-17-17z"/></g></svg>',
  bone: '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="currentColor" transform="rotate(-30 32 32)"><rect x="16" y="27" width="32" height="10" rx="3"/><circle cx="15" cy="26" r="6.5"/><circle cx="15" cy="38" r="6.5"/><circle cx="49" cy="26" r="6.5"/><circle cx="49" cy="38" r="6.5"/></g></svg>',
  fish: '<svg viewBox="0 0 64 64" aria-hidden="true"><path fill="currentColor" d="M8 32c8-11 23-13 35-4l12-9v26l-12-9C31 45 16 43 8 32z"/></svg>',
  ball: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="20" fill="currentColor"/><path d="M14 25c9 5 27 5 36 0M14 39c9-5 27-5 36 0" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="3"/></svg>',
  ring: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="28" r="16" fill="none" stroke="currentColor" stroke-width="7"/><circle cx="32" cy="52" r="5.5" fill="currentColor"/></svg>',
  drop: '<svg viewBox="0 0 64 64" aria-hidden="true"><path fill="currentColor" d="M32 8C23 21 17 30 17 39a15 15 0 0 0 30 0c0-9-6-18-15-31z"/></svg>',
};

// Какую заглушку и цвет показать для категории верхнего уровня: [цвет плитки, рисунок]
const PLACEHOLDERS = {
  'Лакомства': ['treat', 'bone'],
  'Игрушки': ['toy', 'ball'],
  'Амуниция': ['gear', 'ring'],
  'Гигиена': ['gear', 'drop'],
};

/* =========================================================
   2. СОСТОЯНИЕ ПРИЛОЖЕНИЯ
   cart — Map: ключ = id товара (строка), значение = количество
   ========================================================= */
const cart = new Map();
let currentCategoryId = null;   // открытая категория (null — весь каталог)
let activeBrand = '';           // выбранный бренд внутри категории ('' — все)
let searchQuery = '';
let step = 'cart';         // какой экран корзины открыт: 'cart' | 'checkout' | 'done'
let lastOrderLink = '';    // готовая ссылка на WhatsApp
let lastOrderText = '';    // текст заказа для предпросмотра
let lastClient = null;     // данные клиента из формы
let orderCode = null;          // номер текущего заказа для покупателя, например 'ZG-00042'
let savedOrderNumber = null;   // тот же номер числом (42), если заказ сохранился в базе
let shopDb = ShopDB.file;      // слой данных: файл или Firebase (выбирается при запуске)

/* =========================================================
   3. ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
   ========================================================= */
const $ = selector => document.querySelector(selector);

// 6900 → "6 900 ₸"
const formatPrice = number => `${Number(number).toLocaleString('ru-RU')} ₸`;

// Текст из базы или от клиента показываем как текст, а не как HTML-код
const escapeHtml = text => String(text ?? '').replace(/[&<>"]/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

const getProduct = id => products.find(product => product.id === id);

// Товары внутри категории, включая все её подкатегории (null — все товары)
function productsIn(categoryId) {
  if (!categoryId) return products;
  const ids = subtreeIds(categories, categoryId);
  return products.filter(product => ids.has(product.categoryId));
}

function getSubtotal() {
  let sum = 0;
  for (const [id, qty] of cart) sum += finalPrice(getProduct(id)) * qty;
  return sum;
}

function getItemsCount() {
  let count = 0;
  for (const qty of cart.values()) count += qty;
  return count;
}

// Доставка: 0 при самовывозе или если сумма выше порога
function getDeliveryCost(subtotal, method) {
  if (method === 'pickup') return 0;
  return subtotal >= SHOP.freeDeliveryFrom ? 0 : SHOP.deliveryFee;
}

// Какой цвет текста читается на фоне: белый или тёмный
function readableTextOn(hex) {
  const n = parseInt(hex.slice(1), 16);
  const brightness = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return brightness > 0.6 ? '#17302a' : '#ffffff';
}

/* ---------- Оформление из админки → CSS-переменные ---------- */
function applyTheme(theme) {
  const root = document.documentElement;

  if (theme.mode === 'light' || theme.mode === 'dark') root.dataset.theme = theme.mode;
  else delete root.dataset.theme;   // 'auto' — как в системе пользователя

  const colors = {
    '--header-bg': theme.headerBg,
    '--header-ink': theme.headerText,
    '--brand': theme.brand,
    '--on-brand': readableTextOn(theme.brand),
    '--accent': theme.accent,
    '--on-accent': readableTextOn(theme.accent),
  };
  for (const [name, value] of Object.entries(colors)) root.style.setProperty(name, value);
}

/* ---------- Сохранение корзины в браузере ----------
   Map нельзя сохранить напрямую, поэтому превращаем его в массив пар [[id, qty], ...] */
function saveCart() {
  try {
    localStorage.setItem('zoo-cart', JSON.stringify([...cart]));
  } catch (error) { /* хранилище недоступно — корзина просто не сохранится */ }
}

function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem('zoo-cart') ?? '[]');
    for (const [id, qty] of saved) {
      if (getProduct(String(id)) && qty > 0) cart.set(String(id), qty);   // товаров, которых нет, пропускаем
    }
  } catch (error) { /* ничего не сохранено или данные испорчены */ }
}

function changeQty(id, delta) {
  const newQty = (cart.get(id) ?? 0) + delta;
  if (newQty <= 0) cart.delete(id);
  else cart.set(id, newQty);
  saveCart();
  renderAll();
}

/* =========================================================
   4. НАВИГАЦИЯ ПО КАТАЛОГУ
   Где находится покупатель, хранится в адресе страницы после #:
     index.html#c=cats-dry-steril&b=Sirius
   Поэтому работают кнопка «Назад» в браузере и ссылки на раздел.
   ========================================================= */
function routeHash(categoryId, brand = '') {
  const params = new URLSearchParams();
  if (categoryId) params.set('c', categoryId);
  if (brand) params.set('b', brand);
  return `#${params}`;   // URLSearchParams сам кодирует кириллицу и пробелы
}

function readRoute() {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = params.get('c');
  currentCategoryId = categories.some(category => category.id === id) ? id : null;
  activeBrand = params.get('b') ?? '';
}

// Хлебные крошки: Все товары › Для кошек › Сухой корм › Для стерилизованных › Sirius
function renderBreadcrumbs() {
  const crumbs = [{ name: 'Все товары', href: routeHash(null) }];
  for (const category of pathTo(categories, currentCategoryId)) {
    crumbs.push({ name: category.name, href: routeHash(category.id) });
  }
  if (activeBrand) crumbs.push({ name: activeBrand, href: routeHash(currentCategoryId, activeBrand) });

  // Последнее звено — текущая страница: не ссылка, а просто текст
  $('#breadcrumbs').innerHTML = `<ol>${crumbs.map((crumb, index) => index === crumbs.length - 1
    ? `<li aria-current="page">${escapeHtml(crumb.name)}</li>`
    : `<li><a href="${escapeHtml(crumb.href)}">${escapeHtml(crumb.name)}</a></li>`).join('')}</ol>`;
}

// Кнопки под крошками: подкатегории, а на последнем уровне — бренды
function renderChips() {
  // Покупателю показываем только категории, в которых есть товары
  const subcategories = childrenOf(categories, currentCategoryId)
    .filter(category => productsIn(category.id).length > 0);

  let chips = [];
  if (subcategories.length) {
    chips = subcategories.map(category =>
      `<a class="chip" href="${escapeHtml(routeHash(category.id))}">${escapeHtml(category.name)}</a>`);
  } else if (currentCategoryId) {
    const brands = [...new Set(productsIn(currentCategoryId).map(product => product.brand).filter(Boolean))].sort();
    if (brands.length > 1 || activeBrand) {
      chips = ['', ...brands].map(brand => `
        <a class="chip" href="${escapeHtml(routeHash(currentCategoryId, brand))}" aria-current="${brand === activeBrand}">
          ${escapeHtml(brand || 'Все бренды')}</a>`);
    }
  }
  $('#categoryChips').innerHTML = chips.join('');
  $('#categoryChips').hidden = chips.length === 0;
}

/* =========================================================
   5. ОТРИСОВКА — превращаем данные в HTML
   ========================================================= */
function renderHeader() {
  document.title = SHOP.name;
  $('#shopName').textContent = SHOP.name;
  $('#shopCity').textContent = SHOP.city;
  $('#heroTitle').textContent = SHOP.heroTitle;

  const logo = $('#logoMark');
  logo.classList.toggle('has-img', Boolean(THEME.logo));
  logo.innerHTML = THEME.logo ? `<img src="${escapeHtml(THEME.logo)}" alt="">` : ICONS.paw;

  $('#facts').innerHTML = `
    <li>Доставка <b>${formatPrice(SHOP.deliveryFee)}</b></li>
    <li>Бесплатно от <b>${formatPrice(SHOP.freeDeliveryFrom)}</b></li>
    <li>Заказ через <b>WhatsApp</b></li>`;

  renderContacts();
}

/* ---------- Контакты: кнопка Instagram в шапке и окно «Контакты» ---------- */

// В ссылки пускаем только адреса, начинающиеся с http:// или https://
const safeUrl = url => (/^https?:\/\//i.test(String(url ?? '').trim()) ? String(url).trim() : '');

// 'https://www.instagram.com/zoogarden_pvl/' → '@zoogarden_pvl'
function instagramHandle(url) {
  const name = safeUrl(url).replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').split(/[/?#]/)[0];
  return name ? `@${name}` : 'Instagram';
}

// '+7 707 163 97 14' → 'tel:+77071639714' (8 в начале казахстанского номера меняем на +7)
function phoneHref(phone) {
  let digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('8')) digits = `7${digits.slice(1)}`;
  return digits ? `tel:+${digits}` : '';
}

const ICON = {
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 20.5l1.6-5.4A8.4 8.4 0 1 1 21 11.5z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  insta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.6" fill="currentColor"/></svg>',
};

function renderContacts() {
  const instagram = safeUrl(SHOP.instagram);
  const mapUrl = safeUrl(SHOP.mapUrl);
  const tel = phoneHref(SHOP.phone);

  // Кнопка Instagram в шапке
  $('#instagramLink').hidden = !instagram;
  if (instagram) $('#instagramLink').href = instagram;

  // Строки окна «Контакты»: показываем только заполненные
  const rows = [];
  if (tel) {
    rows.push(`<a class="contact-row" href="${escapeHtml(tel)}">${ICON.phone}
      <span><small>Телефон</small>${escapeHtml(SHOP.phone)}</span></a>`);
  }
  if (/^7\d{10}$/.test(SHOP.whatsapp)) {
    rows.push(`<a class="contact-row" href="https://wa.me/${escapeHtml(SHOP.whatsapp)}" target="_blank" rel="noopener">${ICON.chat}
      <span><small>WhatsApp</small>Написать нам</span></a>`);
  }
  if (SHOP.address) {
    rows.push(`<div class="contact-row">${ICON.pin}
      <span><small>Адрес</small>${escapeHtml([SHOP.city, SHOP.address].filter(Boolean).join(', '))}</span></div>`);
  }
  if (SHOP.hours) {
    rows.push(`<div class="contact-row">${ICON.clock}
      <span><small>Часы работы</small>${escapeHtml(SHOP.hours)}</span></div>`);
  }
  if (instagram) {
    rows.push(`<a class="contact-row" href="${escapeHtml(instagram)}" target="_blank" rel="noopener">${ICON.insta}
      <span><small>Instagram</small>${escapeHtml(instagramHandle(instagram))}</span></a>`);
  }
  const mapButton = mapUrl
    ? `<a class="primary map-btn" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener">Открыть на карте 2ГИС</a>`
    : '';

  $('#contactsBody').innerHTML = rows.join('') + mapButton;
  $('#openContacts').hidden = rows.length === 0 && !mapButton;
}

// Картинка товара: фото, если есть, иначе цветная плитка с рисунком
function productTile(product) {
  // Слева сверху — «Хит» (галочка в админке), справа сверху — плашка «Скидка»/«Акция», если выбрана.
  // Включаются отдельно и могут стоять одновременно.
  const hit = product.hit ? `<img class="hit-badge" src="${HIT_BADGE.src}" alt="${HIT_BADGE.label}">` : '';
  const badge = badgeFor(product);
  const sale = badge ? `<img class="corner-badge" src="${escapeHtml(badge.src)}" alt="${escapeHtml(badge.label)}">` : '';
  if (product.image) {
    return `<div class="tile has-photo">${hit}${sale}<img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy"></div>`;
  }
  const topCategory = pathTo(categories, product.categoryId)[0]?.name;
  const [kind, icon] = PLACEHOLDERS[topCategory] ?? ['food', 'paw'];
  return `<div class="tile ${kind}">${hit}${sale}${ICONS[icon]}</div>`;
}

// Цена на карточке: со скидкой — старая зачёркнута, рядом процент
function priceHtml(product) {
  if (!hasDiscount(product)) return `<span class="price">${formatPrice(product.price)}</span>`;
  return `
    <span class="price-box">
      <span class="old-line"><s>${formatPrice(product.price)}</s> <b class="discount-pct">−${product.discount}%</b></span>
      <span class="price sale">${formatPrice(finalPrice(product))}</span>
    </span>`;
}

// Кнопка под карточкой: «В корзину» или счётчик −/+
function cardControls(id) {
  const qty = cart.get(id);
  const safeId = escapeHtml(id);
  if (!qty) return `<button class="add-btn" type="button" data-action="add" data-id="${safeId}">В корзину</button>`;
  return `
    <div class="stepper">
      <button type="button" data-action="minus" data-id="${safeId}" aria-label="Убрать одну">−</button>
      <span>${qty}</span>
      <button type="button" data-action="plus" data-id="${safeId}" aria-label="Добавить ещё">+</button>
    </div>`;
}

function renderProducts() {
  const query = searchQuery.trim().toLowerCase();

  // Фильтр: в открытой категории (с подкатегориями) И по бренду И по поиску
  const visible = productsIn(currentCategoryId).filter(product => {
    const brandOk = !activeBrand || product.brand === activeBrand;
    const text = `${product.brand} ${product.name}`.toLowerCase();
    return brandOk && text.includes(query);
  });

  $('#resultLine').textContent = `Товаров: ${visible.length}`;

  if (visible.length === 0) {
    $('#productGrid').innerHTML = `<p class="empty">Ничего не нашлось. Попробуйте другое слово или раздел.</p>`;
    return;
  }

  $('#productGrid').innerHTML = visible
    .map(product => `
      <article class="card">
        ${productTile(product)}
        <div class="card-body">
          <span class="brand-name">${escapeHtml(product.brand)}</span>
          <h3 class="card-title">${escapeHtml(product.name)}</h3>
          <span class="card-size">${escapeHtml(product.size)}</span>
          ${product.description ? `<p class="card-desc">${escapeHtml(product.description)}</p>` : ''}
          <div class="card-foot">
            ${priceHtml(product)}
            ${cardControls(product.id)}
          </div>
        </div>
      </article>`)
    .join('');
}

function renderCatalog() {
  renderBreadcrumbs();
  renderChips();
  renderProducts();
}

function renderCartButton() {
  $('#cartCount').textContent = getItemsCount();
}

/* ---------- Панель корзины: три экрана ---------- */
function renderDrawer() {
  if (step === 'cart') renderCartStep();
  if (step === 'checkout') renderCheckoutStep();
  if (step === 'done') renderDoneStep();
}

// Цена за штуку в корзине: со скидкой показываем и старую
function unitPriceHtml(product) {
  return hasDiscount(product)
    ? `<s>${formatPrice(product.price)}</s> ${formatPrice(finalPrice(product))}`
    : formatPrice(product.price);
}

// Экран 1: список товаров
function renderCartStep() {
  $('#drawerTitle').textContent = 'Корзина';

  if (cart.size === 0) {
    $('#drawerBody').innerHTML = `<p class="hint">Корзина пуста. Добавьте товары из каталога.</p>`;
    $('#drawerFoot').innerHTML = `<button class="secondary" type="button" data-action="close">Вернуться к покупкам</button>`;
    return;
  }

  let itemsHtml = '';
  for (const [id, qty] of cart) {
    const product = getProduct(id);
    itemsHtml += `
      <div class="line-item">
        <div>
          <h3 class="card-title">${escapeHtml(product.brand)} · ${escapeHtml(product.name)}</h3>
          <span class="card-size">${escapeHtml(product.size)} · ${unitPriceHtml(product)}</span>
        </div>
        <span class="line-sum">${formatPrice(finalPrice(product) * qty)}</span>
        <div class="line-actions">
          ${cardControls(id)}
          <button class="remove-btn" type="button" data-action="remove" data-id="${escapeHtml(id)}">Удалить</button>
        </div>
      </div>`;
  }
  $('#drawerBody').innerHTML = itemsHtml;

  const subtotal = getSubtotal();
  const enough = subtotal >= SHOP.minOrder;
  const toFree = SHOP.freeDeliveryFrom - subtotal;

  $('#drawerFoot').innerHTML = `
    <div class="totals">
      <div class="grand"><span>Товары</span><span>${formatPrice(subtotal)}</span></div>
    </div>
    ${toFree > 0
      ? `<p class="hint">До бесплатной доставки: ${formatPrice(toFree)}</p>`
      : `<p class="hint">Доставка будет бесплатной</p>`}
    ${enough ? '' : `<p class="hint warn">Минимальная сумма заказа — ${formatPrice(SHOP.minOrder)}</p>`}
    <button class="primary" type="button" data-action="checkout" ${enough ? '' : 'disabled'}>Оформить заказ</button>`;
}

// Экран 2: форма с данными клиента
function renderCheckoutStep() {
  $('#drawerTitle').textContent = 'Оформление';

  $('#drawerBody').innerHTML = `
    <form class="form" id="orderForm" novalidate>
      <div class="field">
        <label for="clientName">Имя</label>
        <input id="clientName" name="name" autocomplete="name" placeholder="Как к вам обращаться">
        <span class="error" id="nameError"></span>
      </div>
      <div class="field">
        <label for="clientPhone">Телефон</label>
        <input id="clientPhone" name="phone" type="tel" autocomplete="tel" placeholder="+7 700 000 00 00">
        <span class="error" id="phoneError"></span>
      </div>
      <div class="field">
        <span class="legend">Способ получения</span>
        <div class="segmented">
          <label><input type="radio" name="method" value="delivery" id="methodDelivery" checked><span>Доставка</span></label>
          <label><input type="radio" name="method" value="pickup" id="methodPickup"><span>Самовывоз</span></label>
        </div>
      </div>
      <div class="field" id="addressField">
        <label for="clientAddress">Адрес доставки</label>
        <input id="clientAddress" name="address" autocomplete="street-address" placeholder="Улица, дом, квартира">
        <span class="error" id="addressError"></span>
      </div>
      <div class="field">
        <label for="clientComment">Комментарий</label>
        <textarea id="clientComment" name="comment" placeholder="Удобное время, подъезд, домофон…"></textarea>
      </div>
      <div class="field">
        <label class="consent">
          <input type="checkbox" id="clientConsent" name="consent">
          <span>Согласен(на) на обработку моего имени, телефона и адреса магазином для оформления и доставки заказа</span>
        </label>
        <span class="error" id="consentError"></span>
      </div>
    </form>`;

  // Если клиент вернулся с шага 3, подставляем то, что он уже ввёл
  if (lastClient) {
    $('#clientName').value = lastClient.name;
    $('#clientPhone').value = lastClient.phone;
    $('#clientAddress').value = lastClient.address;
    $('#clientComment').value = lastClient.comment;
    $('#clientConsent').checked = lastClient.consent;
    $(lastClient.method === 'pickup' ? '#methodPickup' : '#methodDelivery').checked = true;
  }

  renderCheckoutTotals();
}

// Итоги внизу формы (пересчитываются при смене способа получения)
function renderCheckoutTotals() {
  const method = document.querySelector('input[name="method"]:checked')?.value ?? 'delivery';
  const subtotal = getSubtotal();
  const delivery = getDeliveryCost(subtotal, method);

  $('#addressField').hidden = method === 'pickup';

  $('#drawerFoot').innerHTML = `
    <div class="totals">
      <div><span>Товары</span><span>${formatPrice(subtotal)}</span></div>
      <div><span>Доставка</span><span>${delivery === 0 ? 'бесплатно' : formatPrice(delivery)}</span></div>
      <div class="grand"><span>Итого</span><span>${formatPrice(subtotal + delivery)}</span></div>
    </div>
    <button class="primary" type="submit" form="orderForm">Продолжить</button>
    <button class="secondary" type="button" data-action="back">Назад к корзине</button>`;
}

// Экран 3: готовое сообщение и кнопка WhatsApp
function renderDoneStep() {
  $('#drawerTitle').textContent = 'Почти готово';
  $('#drawerBody').innerHTML = `
    <div class="done">
      <h3>Проверьте заказ</h3>
      <p class="order-number">Номер заказа: <b>${escapeHtml(orderCode)}</b></p>
      <p class="hint">Кнопка откроет WhatsApp в чате с магазином. Сообщение уже будет набрано, останется нажать «Отправить».</p>
      <pre class="preview">${escapeHtml(lastOrderText)}</pre>
      <p class="hint">Если WhatsApp не открылся, напишите нам на номер <span class="phone-copy">+${escapeHtml(SHOP.whatsapp)}</span></p>
    </div>`;
  $('#drawerFoot').innerHTML = `
    <a class="primary wa" href="${lastOrderLink}" target="_blank" rel="noopener">Открыть WhatsApp</a>
    <button class="secondary" type="button" data-action="back-to-form">Изменить данные</button>
    <button class="secondary" type="button" data-action="new-order">Начать новый заказ</button>`;
}

function renderAll() {
  renderProducts();
  renderCartButton();
  if (!$('#drawer').hidden) renderDrawer();
}

/* =========================================================
   6. ЗАКАЗ — собираем текст и ссылку на WhatsApp
   ========================================================= */
// Основной номер заказа — по порядку из базы (ZG-00042), его выдаёт db.createOrder().
// Этот запасной номер нужен, только если база не ответила: день и месяц + 5 случайных символов,
// например '0412-K7RMX'. Без похожих символов (0/O, 1/I/L), чтобы номер было легко продиктовать.
function makeOrderNumber() {
  const now = new Date();
  const pad = number => String(number).padStart(2, '0');
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(5));   // надёжные случайные числа браузера
  const random = Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('');
  return `${pad(now.getDate())}${pad(now.getMonth() + 1)}-${random}`;
}

// Состав заказа для сохранения в базе: цены на момент заказа
function orderItems() {
  return [...cart].map(([id, qty]) => {
    const product = getProduct(id);
    return {
      id: product.id,
      brand: product.brand,
      name: product.name,
      size: product.size,
      qty,
      price: finalPrice(product),                          // цена за штуку с учётом скидки
      basePrice: product.price,                            // цена без скидки
      discount: hasDiscount(product) ? product.discount : 0,
    };
  });
}

// Текст заказа собирается по шаблону из админки («Настройки» → «Сообщение о заказе»)
function buildOrderText(client, code) {
  const subtotal = getSubtotal();
  const delivery = getDeliveryCost(subtotal, client.method);
  const isPickup = client.method === 'pickup';

  const items = orderItems().map((item, index) => {
    const note = item.discount ? ` (скидка ${item.discount}%)` : '';
    return `${index + 1}. ${item.brand} ${item.name}, ${item.size} — ${item.qty} шт × ${formatPrice(item.price)}${note} = ${formatPrice(item.price * item.qty)}`;
  });

  return ShopDB.renderOrderTemplate(SHOP.orderTemplate, {
    'номер': code,
    'магазин': SHOP.name,
    'товары': items.join('\n'),
    'сумма': formatPrice(subtotal),
    'доставка': delivery === 0 ? 'бесплатно' : formatPrice(delivery),
    'итого': formatPrice(subtotal + delivery),
    'имя': client.name,
    'телефон': client.phone,
    'получение': isPickup ? 'Получение: самовывоз' : `Адрес: ${client.address}`,
    'адрес': isPickup ? '' : client.address,
    'комментарий': client.comment ? `Комментарий: ${client.comment}` : '',
  });
}

async function handleOrderSubmit(event) {
  event.preventDefault();   // форма никуда не отправляется, всё делает JS

  const client = {
    name: $('#clientName').value.trim(),
    phone: $('#clientPhone').value.trim(),
    method: $('input[name="method"]:checked').value,
    address: $('#clientAddress').value.trim(),
    comment: $('#clientComment').value.trim(),
    consent: $('#clientConsent').checked,
  };
  lastClient = client;

  const errors = {
    name: client.name.length < 2 ? 'Введите имя' : '',
    phone: client.phone.replace(/\D/g, '').length < 10 ? 'Введите номер телефона полностью' : '',
    address: client.method === 'delivery' && client.address.length < 5 ? 'Укажите адрес доставки' : '',
    consent: client.consent ? '' : 'Без согласия мы не сможем принять заказ',
  };
  $('#nameError').textContent = errors.name;
  $('#phoneError').textContent = errors.phone;
  $('#addressError').textContent = errors.address;
  $('#consentError').textContent = errors.consent;

  if (Object.values(errors).some(Boolean)) return;

  // Пока база записывает заказ, кнопку нельзя нажать второй раз — иначе получится два заказа
  const submitButton = document.querySelector('button[form="orderForm"]');
  submitButton.disabled = true;
  submitButton.textContent = 'Оформляем…';

  const subtotal = getSubtotal();
  const delivery = getDeliveryCost(subtotal, client.method);
  const order = {
    customer: {
      name: client.name,
      phone: client.phone,
      method: client.method,
      address: client.method === 'pickup' ? '' : client.address,
      comment: client.comment,
    },
    items: orderItems(),
    subtotal,
    delivery,
    total: subtotal + delivery,
  };
  // Покупатель вернулся и поправил данные — новый заказ помечаем как замену прежнего
  if (savedOrderNumber) order.replaces = savedOrderNumber;

  try {
    const saved = await shopDb.createOrder(order, code => buildOrderText(client, code));
    savedOrderNumber = saved.number;
    orderCode = saved.code;
    lastOrderText = saved.text;
  } catch (error) {
    // База не ответила — заказ не теряем: запасной номер, сообщение уйдёт в WhatsApp как обычно
    console.error('Заказ не сохранился в базе', error);
    orderCode = makeOrderNumber();
    lastOrderText = buildOrderText(client, orderCode);
  }

  // encodeURIComponent превращает пробелы, переносы строк и кириллицу в безопасный для ссылки вид
  lastOrderLink = `https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(lastOrderText)}`;

  step = 'done';
  renderDrawer();
}

/* =========================================================
   7. ОТКРЫТИЕ И ЗАКРЫТИЕ КОРЗИНЫ
   ========================================================= */
function openDrawer() {
  step = 'cart';
  $('#drawer').hidden = false;
  $('#overlay').hidden = false;
  renderDrawer();
  $('#closeCart').focus();
}

function closeDrawer() {
  $('#drawer').hidden = true;
  $('#overlay').hidden = true;
  $('#openCart').focus();
}

/* =========================================================
   8. ОБРАБОТЧИКИ СОБЫТИЙ
   Один обработчик на весь блок (делегирование событий):
   смотрим, на какую кнопку с data-action нажали
   ========================================================= */
function handleAction(event) {
  const button = event.target.closest('[data-action]');
  if (!button) return;

  const id = button.dataset.id;
  const action = button.dataset.action;

  if (action === 'add' || action === 'plus') changeQty(id, 1);
  if (action === 'minus') changeQty(id, -1);
  if (action === 'remove') { cart.delete(id); saveCart(); renderAll(); }
  if (action === 'close') closeDrawer();
  if (action === 'checkout') { step = 'checkout'; renderDrawer(); }
  if (action === 'back') { step = 'cart'; renderDrawer(); }
  if (action === 'back-to-form') { step = 'checkout'; renderDrawer(); }
  if (action === 'new-order') { cart.clear(); saveCart(); lastClient = null; orderCode = null; savedOrderNumber = null; step = 'cart'; renderAll(); closeDrawer(); }
}

$('#productGrid').addEventListener('click', handleAction);
$('#drawer').addEventListener('click', handleAction);

// Крошки и кнопки разделов — обычные ссылки на #c=...; когда адрес меняется, перерисовываем каталог
window.addEventListener('hashchange', () => {
  readRoute();
  renderCatalog();
});

$('#searchInput').addEventListener('input', event => {
  searchQuery = event.target.value;
  renderProducts();
});

$('#drawer').addEventListener('change', event => {
  if (event.target.name === 'method') renderCheckoutTotals();
});

$('#drawer').addEventListener('submit', handleOrderSubmit);

// Окно «Контакты» — встроенный <dialog>: showModal() сам затемняет фон и закрывается по Esc
$('#openContacts').addEventListener('click', () => $('#contactsDialog').showModal());
$('#closeContacts').addEventListener('click', () => $('#contactsDialog').close());
$('#contactsDialog').addEventListener('click', event => {
  if (event.target === event.currentTarget) event.currentTarget.close();   // клик по затемнённому фону
});

$('#openCart').addEventListener('click', openDrawer);
$('#closeCart').addEventListener('click', closeDrawer);
$('#overlay').addEventListener('click', closeDrawer);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('#drawer').hidden) closeDrawer();
});

/* =========================================================
   9. ЗАПУСК — ждём данные (база может отвечать не сразу)
   ========================================================= */
async function start() {
  let data;
  let db = ShopDB.file;
  try {
    db = await ShopDB.ready;
    data = await db.load({ draft: isPreview });
  } catch (error) {
    console.error('База недоступна, показываем товары из data.js', error);
    db = ShopDB.file;
    data = await db.load();
  }

  SHOP = data.settings;
  THEME = data.theme;
  categories = data.categories;
  products = data.products;

  shopDb = db;   // через него же сохраняются заказы
  $('#previewBanner').hidden = !(isPreview && db.mode === 'file' && db.hasDraft());

  applyTheme(THEME);
  loadCart();
  readRoute();
  renderHeader();
  renderCatalog();
  renderAll();
}

start();
