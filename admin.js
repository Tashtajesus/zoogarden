/* =========================================================
   АДМИН-ПАНЕЛЬ
   Работает через тот же слой данных ShopDB (db.js), что и сайт.
   ========================================================= */

/* ---------- 1. Вспомогательное ---------- */
const $ = selector => document.querySelector(selector);
const $$ = selector => document.querySelectorAll(selector);

// Общие функции из db.js: дерево категорий и скидки работают одинаково на сайте и в админке
const { childrenOf, pathTo, subtreeIds, newCategoryId, hasDiscount, finalPrice, FALLBACK_CATEGORY, BADGES, HIT_BADGE, badgeFor } = ShopDB;

// Варианты плашки в окне товара: «Без плашки» + все картинки из BADGES
const BADGE_CHOICES = [
  { id: '', label: 'Без плашки' },
  ...BADGES,
];

const escapeHtml = text => String(text ?? '').replace(/[&<>"]/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

const formatPrice = number => `${Number(number).toLocaleString('ru-RU')} ₸`;

// '2026-12-31' → '31.12.2026'
const formatDate = isoDate => new Date(`${isoDate}T00:00`).toLocaleDateString('ru-RU');

function readableTextOn(hex) {
  const n = parseInt(hex.slice(1), 16);
  const brightness = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return brightness > 0.6 ? '#17302a' : '#ffffff';
}

const PAW = '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="currentColor"><ellipse cx="22" cy="20" rx="6" ry="8"/><ellipse cx="42" cy="20" rx="6" ry="8"/><ellipse cx="11" cy="34" rx="5.5" ry="7"/><ellipse cx="53" cy="34" rx="5.5" ry="7"/><path d="M32 30c-9 0-17 10-17 17 0 5 4 7 8 7 4 0 6-2 9-2s5 2 9 2c4 0 8-2 8-7 0-7-8-17-17-17z"/></g></svg>';

// Готовые сочетания цветов
const PRESETS = [
  { name: 'Изумруд', headerBg: '#1f5f52', headerText: '#ffffff', brand: '#1f5f52', accent: '#e0891c' },
  { name: 'Океан', headerBg: '#1d4e89', headerText: '#ffffff', brand: '#1d4e89', accent: '#f2b134' },
  { name: 'Ягода', headerBg: '#8c2f5a', headerText: '#ffffff', brand: '#8c2f5a', accent: '#f0a868' },
  { name: 'Графит', headerBg: '#24292f', headerText: '#ffffff', brand: '#24292f', accent: '#3fb68b' },
  { name: 'Светлая шапка', headerBg: '#ffffff', headerText: '#17302a', brand: '#1f5f52', accent: '#e0891c' },
];

// Уменьшаем картинку через canvas, чтобы не хранить фото по 5 МБ
function compressImage(file, maxSize, type, quality) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Это не картинка'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (type === 'image/jpeg') {               // у JPG нет прозрачности — подкладываем белый фон
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL(type, quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ---------- 2. Состояние ---------- */
let db;                 // слой данных: файл или Firebase
let data;               // все данные магазина: { settings, theme, categories, products }
let productQuery = '';
let editingId = null;   // id товара в окне редактирования (null — новый)
let formImage = '';     // фото в окне редактирования
let armedDeleteId = null;
let pendingImport = null;

// Вкладка «Категории»: какая форма сейчас открыта (одновременно — только одна)
let renamingId = null;        // категория, которую переименовываем
let addingChildTo = null;     // категория, в которую добавляем подкатегорию
let armedCategoryId = null;   // категория, ждущая подтверждения удаления

/* ---------- 3. Сохранение и статус ---------- */
function setStatus(text, type = '') {
  $('#status').textContent = text;
  $('#status').dataset.type = type;
}

function explainError(error) {
  if (error?.name === 'QuotaExceededError') {
    return 'В браузере закончилось место для черновика: слишком много фото. Скачайте data.js или подключите Firebase.';
  }
  if (error?.code === 'permission-denied') {
    return 'Нет прав на запись. Проверьте email администратора в правилах Firestore.';
  }
  return `Не удалось сохранить: ${error?.message ?? error}`;
}

async function persist(task) {
  setStatus('Сохраняем…');
  try {
    await task();
    setStatus(db.mode === 'file'
      ? 'Сохранено в этом браузере. Чтобы изменения попали на сайт, скачайте data.js во вкладке «Данные».'
      : 'Сохранено. Покупатели уже видят изменения.', 'ok');
  } catch (error) {
    console.error(error);
    setStatus(explainError(error), 'error');
  }
}

// Настройки меняются при каждом нажатии клавиши — сохраняем через паузу
let configTimer;
function saveConfigSoon() {
  clearTimeout(configTimer);
  setStatus('Есть изменения…');
  configTimer = setTimeout(() => persist(() => db.saveConfig(data)), 600);
}

/* ---------- 4. Вкладки ---------- */
function showTab(name) {
  if (!$(`#tab-${name}`)) name = 'products';   // сохранённой вкладки могло уже не быть
  $$('.tab').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.tab === name)));
  $$('.panel').forEach(panel => { panel.hidden = panel.id !== `tab-${name}`; });
  try { localStorage.setItem('zoo-admin-tab', name); } catch (error) { /* не страшно */ }
}

$('.tabs').addEventListener('click', event => {
  const tab = event.target.closest('[data-tab]');
  if (tab) showTab(tab.dataset.tab);
});

/* ---------- 5. Дерево категорий: общие функции ---------- */
const findCategory = id => data.categories.find(category => category.id === id);

// «Для кошек › Сухой корм › Для стерилизованных»
const categoryPath = id => pathTo(data.categories, id).map(category => category.name).join(' › ');

// Дерево в виде списка сверху вниз, с глубиной каждой категории — удобно рисовать
function flatTree() {
  const list = [];
  function walk(parentId, depth) {
    const siblings = childrenOf(data.categories, parentId);
    siblings.forEach((category, index) => {
      list.push({ category, depth, isFirst: index === 0, isLast: index === siblings.length - 1 });
      walk(category.id, depth + 1);   // сразу под категорией — её подкатегории
    });
  }
  walk(null, 0);
  return list;
}

// Категория «Разное» верхнего уровня: найти или создать
function ensureFallbackCategory() {
  let fallback = data.categories.find(category => category.parent === null && category.name === FALLBACK_CATEGORY);
  if (!fallback) {
    fallback = { id: newCategoryId(), name: FALLBACK_CATEGORY, parent: null };
    data.categories.push(fallback);
  }
  return fallback.id;
}

/* ---------- 6. Товары ---------- */
function priceCell(product) {
  if (!hasDiscount(product)) return formatPrice(product.price);
  return `<s>${formatPrice(product.price)}</s> ${formatPrice(finalPrice(product))}`;
}

// Маленькая копия плашки в списке товаров
function badgeThumb(product) {
  const badge = badgeFor(product);
  return badge ? `<img class="row-badge" src="${escapeHtml(badge.src)}" alt="${escapeHtml(badge.label)}" title="Плашка: ${escapeHtml(badge.label)}">` : '';
}

function discountTag(product) {
  if (hasDiscount(product)) return `<span class="tag sale">−${product.discount}%</span>`;
  if (product.discount > 0) return '<span class="tag">скидка закончилась</span>';
  return '';
}

function renderProducts() {
  const query = productQuery.trim().toLowerCase();
  const list = data.products.filter(product =>
    `${product.name} ${product.brand} ${categoryPath(product.categoryId)}`.toLowerCase().includes(query));

  $('#productCount').textContent = `Товаров: ${list.length} из ${data.products.length}`;

  if (list.length === 0) {
    $('#productList').innerHTML = `<p class="empty">${data.products.length
      ? 'Ничего не нашлось.'
      : 'Товаров пока нет. Нажмите «Добавить товар».'}</p>`;
    return;
  }

  $('#productList').innerHTML = list.map(product => {
    const id = escapeHtml(product.id);
    const actions = armedDeleteId === product.id
      ? `<span class="confirm-text">Удалить?</span>
         <button class="btn danger small" type="button" data-act="confirm-delete" data-id="${id}">Да</button>
         <button class="btn ghost small" type="button" data-act="cancel-delete">Нет</button>`
      : `<button class="btn ghost small" type="button" data-act="edit" data-id="${id}">Изменить</button>
         <button class="btn link small danger-text" type="button" data-act="delete" data-id="${id}">Удалить</button>`;
    const sub = [product.brand, categoryPath(product.categoryId), product.size].filter(Boolean).join(' · ');

    return `
      <div class="product-row">
        <div class="thumb">${product.image ? `<img src="${escapeHtml(product.image)}" alt="">` : 'нет фото'}</div>
        <div>
          <div class="row-title">${escapeHtml(product.name)}${product.hit ? `<img class="row-badge" src="${HIT_BADGE.src}" alt="Хит" title="Метка «Хит»">` : ''}${badgeThumb(product)}${discountTag(product)}</div>
          <div class="row-sub">${escapeHtml(sub)}</div>
        </div>
        <div class="row-price">${priceCell(product)}</div>
        <div class="row-actions">${actions}</div>
      </div>`;
  }).join('');
}

$('#productSearch').addEventListener('input', event => {
  productQuery = event.target.value;
  renderProducts();
});

$('#addProduct').addEventListener('click', () => openEditor(null));

$('#productList').addEventListener('click', async event => {
  const button = event.target.closest('[data-act]');
  if (!button) return;
  const id = button.dataset.id;

  if (button.dataset.act === 'edit') openEditor(id);
  if (button.dataset.act === 'delete') { armedDeleteId = id; renderProducts(); }
  if (button.dataset.act === 'cancel-delete') { armedDeleteId = null; renderProducts(); }
  if (button.dataset.act === 'confirm-delete') {
    armedDeleteId = null;
    data.products = data.products.filter(product => product.id !== id);
    renderProducts();
    renderCategoryTree();   // поменялось число товаров в категориях
    await persist(() => db.deleteProduct(id, data));
  }
});

/* ---------- 7. Окно редактирования товара ---------- */
function renderPhotoPreview() {
  $('#photoPreview').innerHTML = formImage ? `<img src="${escapeHtml(formImage)}" alt="Фото товара">` : 'Фото нет';
  $('#photoRemove').hidden = !formImage;
}

// Список категорий для выбора: подкатегории сдвинуты вправо, как в дереве
function fillCategorySelect(selectedId) {
  const options = flatTree().map(({ category, depth }) =>
    `<option value="${escapeHtml(category.id)}">${'&nbsp;&nbsp;&nbsp;&nbsp;'.repeat(depth)}${escapeHtml(category.name)}</option>`);
  $('#pCategory').innerHTML = options.join('') || `<option value="">${FALLBACK_CATEGORY} (создастся сама)</option>`;
  if (selectedId) $('#pCategory').value = selectedId;
}

// Подсказка под полями скидки: что увидит покупатель
function renderDiscountHint() {
  const draft = {
    price: Number($('#pPrice').value) || 0,
    discount: Number($('#pDiscount').value) || 0,
    discountUntil: $('#pDiscountUntil').value,
  };
  let text;
  if (!draft.discount) {
    text = 'Без скидки. Укажите процент, и покупатель увидит старую цену зачёркнутой. Плашку выберите ниже.';
  } else if (!hasDiscount(draft)) {
    text = 'Дата окончания уже прошла: скидка не действует.';
  } else {
    const until = draft.discountUntil ? `до ${formatDate(draft.discountUntil)} включительно` : 'без срока, пока не уберёте';
    text = `Покупатель увидит ${formatPrice(finalPrice(draft))} вместо ${formatPrice(draft.price)}, ${until}.`;
  }
  $('#discountHint').textContent = text;
}

// Кнопки-картинки для выбора плашки (рисуются один раз)
$('#badgePicker').innerHTML = BADGE_CHOICES.map(choice => `
  <label class="badge-option">
    <input type="radio" name="pBadge" value="${escapeHtml(choice.id)}">
    <span class="badge-visual">${choice.src
      ? `<img src="${escapeHtml(choice.src)}" alt="">`
      : '<span class="badge-note">ничего в углу</span>'}</span>
    <span class="badge-name">${escapeHtml(choice.label)}</span>
  </label>`).join('');

function openEditor(id) {
  editingId = id;
  const empty = { name: '', brand: '', size: '', categoryId: '', price: '', description: '', image: '', hit: false, discount: 0, discountUntil: '', badge: '' };
  const product = id ? data.products.find(item => item.id === id) : empty;

  $('#dialogTitle').textContent = id ? 'Изменить товар' : 'Новый товар';
  $('#pName').value = product.name;
  $('#pBrand').value = product.brand;
  $('#pSize').value = product.size;
  fillCategorySelect(product.categoryId);
  $('#pPrice').value = product.price;
  $('#pDiscount').value = product.discount || '';
  $('#pDiscountUntil').value = product.discountUntil;
  $('#pDescription').value = product.description;
  $('#pHit').checked = product.hit;
  $$('input[name="pBadge"]').forEach(input => { input.checked = input.value === (product.badge ?? ''); });
  $('#productError').textContent = '';
  renderDiscountHint();

  formImage = product.image;
  renderPhotoPreview();

  $('#productDialog').showModal();
  $('#pName').focus();
}

$('#productForm').addEventListener('input', event => {
  if (['pPrice', 'pDiscount', 'pDiscountUntil'].includes(event.target.id)) renderDiscountHint();
});

$('#photoFile').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    formImage = await compressImage(file, 800, 'image/jpeg', 0.82);
    $('#productError').textContent = '';
    renderPhotoPreview();
  } catch (error) {
    $('#productError').textContent = 'Не удалось открыть файл. Выберите фото в формате JPG или PNG.';
  }
});

$('#photoRemove').addEventListener('click', () => {
  formImage = '';
  renderPhotoPreview();
});

$$('[data-close]').forEach(button => button.addEventListener('click', () => $('#productDialog').close()));

$('#productForm').addEventListener('submit', async event => {
  event.preventDefault();

  const name = $('#pName').value.trim();
  const price = Number($('#pPrice').value);
  const discount = Number($('#pDiscount').value || 0);
  if (!name) { $('#productError').textContent = 'Введите название товара'; return; }
  if (!Number.isFinite(price) || price <= 0) { $('#productError').textContent = 'Укажите цену больше нуля'; return; }
  if (!Number.isInteger(discount) || discount < 0 || discount > 90) {
    $('#productError').textContent = 'Скидка — целое число от 0 до 90';
    return;
  }

  // Если категорий ещё нет совсем, товар попадёт в «Разное»
  const categoriesBefore = data.categories.length;
  const categoryId = $('#pCategory').value || ensureFallbackCategory();
  const categoriesChanged = data.categories.length !== categoriesBefore;

  const product = {
    id: editingId ?? db.newId(data),
    name,
    brand: $('#pBrand').value.trim(),
    size: $('#pSize').value.trim(),
    categoryId,
    price: Math.round(price),
    discount,
    discountUntil: discount ? $('#pDiscountUntil').value : '',
    description: $('#pDescription').value.trim(),
    image: formImage,
    hit: $('#pHit').checked,
    badge: $('input[name="pBadge"]:checked')?.value ?? '',
  };

  if (editingId) {
    const index = data.products.findIndex(item => item.id === editingId);
    product.order = data.products[index].order;
    data.products[index] = product;
  } else {
    product.order = Date.now();   // новые товары — в конец списка
    data.products.push(product);
  }

  $('#productDialog').close();
  renderProducts();
  renderCategoryTree();
  await persist(async () => {
    await db.saveProduct(product, data);
    if (categoriesChanged) await db.saveConfig(data);
  });
});

/* ---------- 8. Категории ---------- */
// Сохранить список категорий (и товары, если у них поменялась категория)
const saveCategories = (changedProducts = []) => persist(async () => {
  if (changedProducts.length) await db.saveProducts(changedProducts, data);
  await db.saveConfig(data);
});

// Проверка названия: не пустое и не повторяется среди «соседей» на том же уровне
function nameError(name, parentId, exceptId = null) {
  if (!name) return 'Введите название категории';
  const taken = childrenOf(data.categories, parentId)
    .some(category => category.id !== exceptId && category.name.toLowerCase() === name.toLowerCase());
  return taken ? 'Такая категория на этом уровне уже есть' : '';
}

function closeCategoryForms() {
  renamingId = null;
  addingChildTo = null;
  armedCategoryId = null;
  $('#categoryError').textContent = '';
}

// Что произойдёт при удалении — показываем до подтверждения
function deleteWarning(category) {
  const parent = findCategory(category.parent);
  const subcategories = childrenOf(data.categories, category.id).length;
  const ownProducts = data.products.filter(product => product.categoryId === category.id).length;

  let text = 'Удалить?';
  if (subcategories) text += ` Подкатегории поднимутся ${parent ? `в «${parent.name}»` : 'на верхний уровень'}.`;
  if (ownProducts) text += ` Товары (${ownProducts}) перейдут в «${parent ? parent.name : FALLBACK_CATEGORY}».`;
  return escapeHtml(text);
}

function categoryRow({ category, depth, isFirst, isLast }) {
  const id = escapeHtml(category.id);
  const name = escapeHtml(category.name);

  if (renamingId === category.id) {
    return `
      <form class="category-row editing" style="--depth: ${depth}" data-form="rename" data-id="${id}">
        <input class="search" name="name" value="${name}" maxlength="40" aria-label="Новое название">
        <div class="row-actions">
          <button class="btn primary small" type="submit">Сохранить</button>
          <button class="btn ghost small" type="button" data-cat="cancel">Отмена</button>
        </div>
      </form>`;
  }

  const total = data.products.filter(product => subtreeIds(data.categories, category.id).has(product.categoryId)).length;
  const subcategories = childrenOf(data.categories, category.id).length;
  const info = [`товаров: ${total}`, subcategories ? `подкатегорий: ${subcategories}` : ''].filter(Boolean).join(' · ');

  // «Разное» верхнего уровня с товарами удалить нельзя: товарам некуда будет перейти
  const ownProducts = data.products.some(product => product.categoryId === category.id);
  const canDelete = !(category.parent === null && category.name === FALLBACK_CATEGORY && ownProducts);

  const actions = armedCategoryId === category.id
    ? `<span class="confirm-text">${deleteWarning(category)}</span>
       <button class="btn danger small" type="button" data-cat="confirm-delete" data-id="${id}">Удалить</button>
       <button class="btn ghost small" type="button" data-cat="cancel">Отмена</button>`
    : `<button class="btn ghost small" type="button" data-cat="add-child" data-id="${id}">+ Подкатегория</button>
       <button class="btn link small" type="button" data-cat="rename" data-id="${id}">Переименовать</button>
       ${canDelete ? `<button class="btn link small danger-text" type="button" data-cat="delete" data-id="${id}">Удалить</button>` : ''}`;

  return `
    <div class="category-row" style="--depth: ${depth}">
      <div class="move">
        <button class="icon-btn small" type="button" data-cat="up" data-id="${id}" aria-label="Выше" ${isFirst ? 'disabled' : ''}>↑</button>
        <button class="icon-btn small" type="button" data-cat="down" data-id="${id}" aria-label="Ниже" ${isLast ? 'disabled' : ''}>↓</button>
      </div>
      <div>
        <div class="row-title">${name}</div>
        <div class="row-sub">${info}</div>
      </div>
      <div class="row-actions">${actions}</div>
    </div>`;
}

function addChildForm(parent, depth) {
  return `
    <form class="category-row editing" style="--depth: ${depth}" data-form="add-child" data-id="${escapeHtml(parent.id)}">
      <input class="search" name="name" maxlength="40" placeholder="Подкатегория в «${escapeHtml(parent.name)}»" aria-label="Название подкатегории">
      <div class="row-actions">
        <button class="btn primary small" type="submit">Добавить</button>
        <button class="btn ghost small" type="button" data-cat="cancel">Отмена</button>
      </div>
    </form>`;
}

function renderCategoryTree() {
  const rows = [];
  for (const item of flatTree()) {
    rows.push(categoryRow(item));
    if (addingChildTo === item.category.id) rows.push(addChildForm(item.category, item.depth + 1));
  }
  $('#categoryTree').innerHTML = rows.join('') || '<p class="empty">Категорий пока нет. Добавьте первую выше.</p>';
  $('#categoryTree input[name="name"]')?.focus();   // если открыта форма — сразу ставим курсор в поле
}

// Поменять местами с соседом сверху (-1) или снизу (+1) на том же уровне
function moveCategory(id, direction) {
  const category = findCategory(id);
  const siblings = childrenOf(data.categories, category.parent);
  const neighbor = siblings[siblings.indexOf(category) + direction];
  if (!neighbor) return;
  const a = data.categories.indexOf(category);
  const b = data.categories.indexOf(neighbor);
  [data.categories[a], data.categories[b]] = [data.categories[b], data.categories[a]];
}

// Удаление: подкатегории поднимаются на уровень выше, товары — в родителя (или в «Разное»)
function deleteCategory(id) {
  const category = findCategory(id);
  for (const child of childrenOf(data.categories, id)) child.parent = category.parent;
  data.categories = data.categories.filter(item => item !== category);

  const moved = data.products.filter(product => product.categoryId === id);
  if (moved.length) {
    const targetId = category.parent ?? ensureFallbackCategory();
    moved.forEach(product => { product.categoryId = targetId; });
  }
  return moved;   // эти товары нужно пересохранить
}

$('#categoryAddForm').addEventListener('submit', async event => {
  event.preventDefault();
  const name = $('#newCategory').value.trim();
  const error = nameError(name, null);
  $('#categoryError').textContent = error;
  if (error) return;

  data.categories.push({ id: newCategoryId(), name, parent: null });
  $('#newCategory').value = '';
  closeCategoryForms();
  renderCategoryTree();
  await saveCategories();
});

$('#categoryTree').addEventListener('click', async event => {
  const button = event.target.closest('[data-cat]');
  if (!button) return;
  const id = button.dataset.id;
  const action = button.dataset.cat;

  if (action === 'up' || action === 'down') {
    moveCategory(id, action === 'up' ? -1 : 1);
    renderCategoryTree();
    await saveCategories();
    return;
  }
  if (action === 'confirm-delete') {
    const moved = deleteCategory(id);
    closeCategoryForms();
    renderCategoryTree();
    renderProducts();
    await saveCategories(moved);
    return;
  }

  closeCategoryForms();   // остальные кнопки открывают одну форму, закрыв прежнюю
  if (action === 'rename') renamingId = id;
  if (action === 'add-child') addingChildTo = id;
  if (action === 'delete') armedCategoryId = id;
  renderCategoryTree();
});

// Формы «Переименовать» и «Добавить подкатегорию» рисуются внутри дерева
$('#categoryTree').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const name = form.elements.name.value.trim();
  const id = form.dataset.id;

  if (form.dataset.form === 'rename') {
    const category = findCategory(id);
    const error = nameError(name, category.parent, id);
    $('#categoryError').textContent = error;
    if (error) return;
    category.name = name;
  }
  if (form.dataset.form === 'add-child') {
    const error = nameError(name, id);
    $('#categoryError').textContent = error;
    if (error) return;
    data.categories.push({ id: newCategoryId(), name, parent: id });
  }

  closeCategoryForms();
  renderCategoryTree();
  renderProducts();
  await saveCategories();
});

/* ---------- 9. Внешний вид ---------- */
const COLOR_INPUTS = { headerBg: 'headerBg', headerText: 'headerText', brandColor: 'brand', accentColor: 'accent' };

function renderLook() {
  const theme = data.theme;
  const logoHtml = theme.logo ? `<img src="${escapeHtml(theme.logo)}" alt="Логотип">` : PAW;

  $('#logoPreview').innerHTML = logoHtml;
  $('#logoRemove').hidden = !theme.logo;
  $('#miniLogo').innerHTML = logoHtml;
  $('#miniLogo').classList.toggle('has-img', Boolean(theme.logo));
  $('#miniName').textContent = data.settings.name || 'Название магазина';
  $('#miniCity').textContent = data.settings.city;

  const mini = $('#miniPreview');
  mini.dataset.mode = theme.mode;
  mini.style.setProperty('--m-header', theme.headerBg);
  mini.style.setProperty('--m-header-ink', theme.headerText);
  mini.style.setProperty('--m-brand', theme.brand);
  mini.style.setProperty('--m-on-brand', readableTextOn(theme.brand));
  mini.style.setProperty('--m-accent', theme.accent);
  mini.style.setProperty('--m-on-accent', readableTextOn(theme.accent));

  for (const key of Object.values(COLOR_INPUTS)) $(`#${key}Value`).textContent = theme[key];
}

function fillLook() {
  $('#shopName').value = data.settings.name;
  $('#shopCity').value = data.settings.city;
  for (const [inputId, key] of Object.entries(COLOR_INPUTS)) $(`#${inputId}`).value = data.theme[key];
  const mode = $(`input[name="themeMode"][value="${data.theme.mode}"]`) ?? $('#modeAuto');
  mode.checked = true;
  renderLook();
}

$('#presets').innerHTML = PRESETS.map((preset, index) => `
  <button class="preset" type="button" data-preset="${index}">
    <i style="background: linear-gradient(135deg, ${preset.headerBg} 50%, ${preset.accent} 50%)"></i>${preset.name}
  </button>`).join('');

$('#presets').addEventListener('click', event => {
  const button = event.target.closest('[data-preset]');
  if (!button) return;
  const { name, ...colors } = PRESETS[button.dataset.preset];
  Object.assign(data.theme, colors);
  fillLook();
  saveConfigSoon();
});

// Одно событие на всю форму: смотрим, какое поле изменилось
$('#lookForm').addEventListener('input', event => {
  const field = event.target;
  if (field.dataset.color) data.theme[field.dataset.color] = field.value;
  if (field.dataset.setting) data.settings[field.dataset.setting] = field.value;
  if (field.name === 'themeMode') data.theme.mode = field.value;
  if (field.type === 'file') return;
  renderLook();
  saveConfigSoon();
});

$('#logoFile').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    data.theme.logo = await compressImage(file, 256, 'image/png');
    renderLook();
    saveConfigSoon();
  } catch (error) {
    setStatus('Не удалось открыть логотип. Выберите PNG или JPG.', 'error');
  }
});

$('#logoRemove').addEventListener('click', () => {
  data.theme.logo = '';
  renderLook();
  saveConfigSoon();
});

/* ---------- 10. Настройки ---------- */
function renderWhatsappHint() {
  const number = data.settings.whatsapp;
  const ok = /^7\d{10}$/.test(number);
  $('#whatsappHint').innerHTML = ok
    ? `Заказы будут приходить на +${escapeHtml(number)}. <a href="https://wa.me/${escapeHtml(number)}" target="_blank" rel="noopener">Проверить номер</a>`
    : 'Только цифры, 11 штук, начиная с 7. Например: 77011234567';
  $('#whatsappHint').classList.toggle('danger-text', !ok);
}

// Предпросмотр шаблона на выдуманном заказе
function renderTemplatePreview() {
  const sample = {
    'номер': 'ZG-00042',
    'магазин': data.settings.name,
    'товары': [
      `1. Sirius Сухой корм для кошек, 1,5 кг — 2 шт × ${formatPrice(6900)} = ${formatPrice(13800)}`,
      `2. Pet Toy Мяч с пищалкой, 7 см — 1 шт × ${formatPrice(1500)} = ${formatPrice(1500)}`,
    ].join('\n'),
    'сумма': formatPrice(15300),
    'доставка': 'бесплатно',
    'итого': formatPrice(15300),
    'имя': 'Айгерим',
    'телефон': '+7 701 123 45 67',
    'получение': 'Адрес: ул. Торайгырова, 64, кв. 12',
    'адрес': 'ул. Торайгырова, 64, кв. 12',
    'комментарий': 'Комментарий: позвоните за 10 минут',
  };
  $('#templatePreview').textContent = ShopDB.renderOrderTemplate(data.settings.orderTemplate, sample);
}

// Подсказки-кнопки: {имя}, {товары}… — по нажатию вставляются в шаблон
$('#placeholderChips').innerHTML = Object.entries(ShopDB.ORDER_PLACEHOLDERS).map(([key, hint]) =>
  `<button class="placeholder-chip" type="button" data-placeholder="${escapeHtml(key)}" title="${escapeHtml(hint)}">{${escapeHtml(key)}}</button>`).join('');

$('#placeholderChips').addEventListener('click', event => {
  const chip = event.target.closest('[data-placeholder]');
  if (!chip) return;
  const textarea = $('#orderTemplate');
  // setRangeText вставляет текст на место курсора (или вместо выделения)
  textarea.setRangeText(`{${chip.dataset.placeholder}}`, textarea.selectionStart, textarea.selectionEnd, 'end');
  textarea.focus();
  textarea.dispatchEvent(new Event('input', { bubbles: true }));   // сохранить и обновить предпросмотр
});

$('#templateReset').addEventListener('click', () => {
  $('#orderTemplate').value = ShopDB.DEFAULT_ORDER_TEMPLATE;
  $('#orderTemplate').dispatchEvent(new Event('input', { bubbles: true }));
});

function fillSettings() {
  $$('#settingsForm [data-setting]').forEach(field => { field.value = data.settings[field.dataset.setting]; });
  renderWhatsappHint();
  renderTemplatePreview();
}

$('#settingsForm').addEventListener('input', event => {
  const field = event.target;
  if (!field.dataset.setting) return;

  let value = field.value;
  if (field.id === 'whatsapp') {
    value = value.replace(/\D/g, '');   // оставляем только цифры
    field.value = value;
  }
  if ('number' in field.dataset) value = Math.max(0, Number(value) || 0);

  data.settings[field.dataset.setting] = value;
  renderWhatsappHint();
  renderTemplatePreview();
  saveConfigSoon();
});

/* ---------- 11. Excel: выгрузка и загрузка товаров ----------
   Библиотеку SheetJS (умеет читать и писать .xlsx) грузим только по нажатию кнопки */
const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

// Колонки таблицы: поле товара → заголовок в Excel
const EXCEL_COLUMNS = {
  id: 'ID',
  name: 'Название',
  brand: 'Бренд',
  size: 'Фасовка',
  category: 'Категория',
  price: 'Цена',
  discount: 'Скидка %',
  discountUntil: 'Скидка до',
  hit: 'Хит',
  badge: 'Плашка',
  description: 'Описание',
};

// Плашка в ячейке Excel: название («Скидка», «Акция») или пусто — без плашки
const badgeToCell = badge => BADGES.find(item => item.id === badge)?.label ?? '';
function cellToBadge(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return BADGES.find(item => item.label.toLowerCase() === text || item.id === text)?.id ?? '';
}

let xlsxPromise = null;
function loadXlsx() {
  // ??= — присвоить, только если там ещё null: библиотека загрузится один раз
  xlsxPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = XLSX_URL;
    script.onload = () => resolve(window.XLSX);
    script.onerror = () => {
      xlsxPromise = null;   // чтобы можно было попробовать ещё раз
      reject(new Error('Не удалось загрузить библиотеку Excel. Проверьте интернет.'));
    };
    document.head.append(script);
  });
  return xlsxPromise;
}

// '2026-12-31' ↔ '31.12.2026'
const isoToRu = iso => (iso ? iso.split('-').reverse().join('.') : '');

// Дата из ячейки Excel: объект Date, строка '31.12.2026' или '2026-12-31'
function cellToIsoDate(value) {
  if (!value) return '';
  if (value instanceof Date) {
    const date = new Date(value.getTime() + 12 * 3600 * 1000);   // +12 часов — защита от сдвига часовых поясов
    return date.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  let match = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  match = text.match(/^\d{4}-\d{2}-\d{2}$/);
  return match ? text : '';
}

// '6 900,50' → 6900.5
const cellToNumber = value => Number(String(value ?? '').replace(/\s/g, '').replace(',', '.'));

const cellToBoolean = value => ['да', 'yes', 'true', '1', '+', 'хит'].includes(String(value ?? '').trim().toLowerCase());

// Путь категории → id; недостающие категории создаются. Возвращает id последней.
function categoryIdFromPath(pathText) {
  const names = String(pathText ?? '').split(/\s*[›>/]\s*/).map(name => name.trim()).filter(Boolean);
  if (names.length === 0) return ensureFallbackCategory();

  let parentId = null;
  for (const name of names) {
    let category = childrenOf(data.categories, parentId)
      .find(item => item.name.toLowerCase() === name.toLowerCase());
    if (!category) {
      category = { id: newCategoryId(), name, parent: parentId };
      data.categories.push(category);
    }
    parentId = category.id;
  }
  return parentId;
}

$('#excelExportBtn').addEventListener('click', async () => {
  try {
    setStatus('Готовим файл Excel…');
    const XLSX = await loadXlsx();

    const rows = data.products.map(product => ({
      [EXCEL_COLUMNS.id]: product.id,
      [EXCEL_COLUMNS.name]: product.name,
      [EXCEL_COLUMNS.brand]: product.brand,
      [EXCEL_COLUMNS.size]: product.size,
      [EXCEL_COLUMNS.category]: categoryPath(product.categoryId),
      [EXCEL_COLUMNS.price]: product.price,
      [EXCEL_COLUMNS.discount]: product.discount || '',
      [EXCEL_COLUMNS.discountUntil]: isoToRu(product.discountUntil),
      [EXCEL_COLUMNS.hit]: product.hit ? 'да' : '',
      [EXCEL_COLUMNS.badge]: badgeToCell(product.badge),
      [EXCEL_COLUMNS.description]: product.description,
    }));

    const productsSheet = XLSX.utils.json_to_sheet(rows, { header: Object.values(EXCEL_COLUMNS) });
    productsSheet['!cols'] = [8, 45, 14, 10, 45, 10, 9, 12, 6, 16, 60].map(width => ({ wch: width }));

    // Второй лист — подсказка: все существующие категории
    const categoriesSheet = XLSX.utils.json_to_sheet(
      flatTree().map(({ category }) => ({ 'Категория (скопируйте в колонку «Категория»)': categoryPath(category.id) })));
    categoriesSheet['!cols'] = [{ wch: 60 }];

    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, productsSheet, 'Товары');
    XLSX.utils.book_append_sheet(book, categoriesSheet, 'Категории');
    XLSX.writeFile(book, `товары-${new Date().toISOString().slice(0, 10)}.xlsx`);

    setStatus('Файл Excel скачан.', 'ok');
  } catch (error) {
    console.error(error);
    setStatus(error.message, 'error');
  }
});

// Разбор таблицы: что обновится, что добавится, какие строки с ошибками
let pendingExcel = null;

$('#excelImportFile').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;

  try {
    setStatus('Читаем файл…');
    const XLSX = await loadXlsx();
    const book = XLSX.read(await file.arrayBuffer(), { cellDates: true });
    const sheet = book.Sheets['Товары'] ?? book.Sheets[book.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });   // массив объектов { 'Название': '...', ... }

    const items = [];
    const errors = [];
    rows.forEach((row, index) => {
      const line = index + 2;   // строка 1 в Excel — заголовки
      const name = String(row[EXCEL_COLUMNS.name]).trim();
      const price = cellToNumber(row[EXCEL_COLUMNS.price]);
      const discount = Math.round(cellToNumber(row[EXCEL_COLUMNS.discount]) || 0);

      if (!name && !row[EXCEL_COLUMNS.price]) return;   // пустая строка — пропускаем молча
      if (!name) return errors.push(`строка ${line}: нет названия`);
      if (!Number.isFinite(price) || price <= 0) return errors.push(`строка ${line}: цена «${row[EXCEL_COLUMNS.price]}»`);
      if (discount < 0 || discount > 90) return errors.push(`строка ${line}: скидка должна быть от 0 до 90`);

      items.push({
        id: String(row[EXCEL_COLUMNS.id]).trim(),
        name,
        brand: String(row[EXCEL_COLUMNS.brand]).trim(),
        size: String(row[EXCEL_COLUMNS.size]).trim(),
        categoryPath: row[EXCEL_COLUMNS.category],
        price: Math.round(price),
        discount,
        discountUntil: discount ? cellToIsoDate(row[EXCEL_COLUMNS.discountUntil]) : '',
        hit: cellToBoolean(row[EXCEL_COLUMNS.hit]),
        badge: cellToBadge(row[EXCEL_COLUMNS.badge]),
        description: String(row[EXCEL_COLUMNS.description]).trim(),
      });
    });

    if (items.length === 0) {
      setStatus(`В файле нет подходящих строк. ${errors.slice(0, 5).join('; ')}`, 'error');
      return;
    }

    const existingIds = new Set(data.products.map(product => product.id));
    const updates = items.filter(item => existingIds.has(item.id)).length;
    pendingExcel = items;

    let text = `Найдено товаров: ${items.length}. Обновится: ${updates}, добавится новых: ${items.length - updates}.`;
    if (errors.length) {
      text += ` Пропущено строк с ошибками: ${errors.length} (${errors.slice(0, 5).join('; ')}${errors.length > 5 ? '…' : ''}).`;
    }
    $('#excelText').textContent = text;
    $('#excelConfirm').hidden = false;
    setStatus('Проверьте и подтвердите загрузку.');
  } catch (error) {
    console.error(error);
    setStatus(error.message.includes('библиотеку') ? error.message : 'Не получилось прочитать файл. Нужна таблица .xlsx.', 'error');
  }
});

$('#excelNo').addEventListener('click', () => {
  pendingExcel = null;
  $('#excelConfirm').hidden = true;
  setStatus('');
});

$('#excelYes').addEventListener('click', async () => {
  const items = pendingExcel;
  pendingExcel = null;
  $('#excelConfirm').hidden = true;

  const changed = [];
  for (const { categoryPath: pathText, ...fields } of items) {
    const categoryId = categoryIdFromPath(pathText);
    const existing = data.products.find(product => product.id === fields.id);
    if (existing) {
      Object.assign(existing, fields, { categoryId });   // фото и порядок остаются прежними
      changed.push(existing);
    } else {
      const product = { ...fields, id: db.newId(data), categoryId, image: '', order: Date.now() + changed.length };
      data.products.push(product);
      changed.push(product);
    }
  }

  fillAll();
  await persist(async () => {
    await db.saveProducts(changed, data);
    await db.saveConfig(data);   // могли появиться новые категории
  });
});

/* ---------- 12. Заказы ----------
   Список приходит из базы сам (watchOrders) и обновляется, когда покупатель оформляет новый заказ */
const { ORDER_STATUSES } = ShopDB;
let orders = [];                  // последние заказы, новые сверху
let stopWatchingOrders = null;    // функция, которая отключает слежение за заказами
const openOrders = new Set();     // какие карточки заказов раскрыты — чтобы не схлопывались при обновлении

const formatDateTime = ms => new Date(ms).toLocaleString('ru-RU', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

// '+7 701 123-45-67' → '77011234567' (8 в начале казахстанского номера → 7)
function phoneDigits(phone) {
  let digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('8')) digits = `7${digits.slice(1)}`;
  return digits;
}

$('#orderStatusFilter').innerHTML = `<option value="">Все статусы</option>${
  Object.entries(ORDER_STATUSES).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}`;

/* --- Фильтр по товарам: несколько галочек --- */
const selectedProducts = new Set();   // id отмеченных товаров

const itemTitle = item => [item.brand, item.name].filter(Boolean).join(' ');

// Список товаров для фильтра — из тех, что встречаются в заказах, с числом заказов
function fillProductFilter() {
  const found = new Map();   // id → { title, count }
  for (const order of orders) {
    const idsInOrder = new Set((order.items ?? []).map(item => item.id));
    for (const item of order.items ?? []) {
      if (!found.has(item.id)) found.set(item.id, { title: itemTitle(item), count: 0 });
    }
    for (const id of idsInOrder) found.get(id).count++;
  }
  // Отмеченные товары, которых больше нет в заказах, снимаем
  for (const id of selectedProducts) if (!found.has(id)) selectedProducts.delete(id);

  const query = $('#orderProductQuery').value.trim().toLowerCase();
  const options = [...found]
    .filter(([, product]) => product.title.toLowerCase().includes(query))
    .sort((a, b) => a[1].title.localeCompare(b[1].title, 'ru'));

  $('#orderProductOptions').innerHTML = options.map(([id, product]) => `
    <label class="multi-option">
      <input type="checkbox" value="${escapeHtml(id)}" ${selectedProducts.has(id) ? 'checked' : ''}>
      <span>${escapeHtml(product.title)}</span>
      <small>${product.count}</small>
    </label>`).join('')
    || `<p class="muted small">${found.size ? 'Ничего не нашлось' : 'Товары появятся, когда будут заказы'}</p>`;

  $('#orderProductSummary').textContent = selectedProducts.size
    ? `Товары: отмечено ${selectedProducts.size}`
    : 'Все товары';
  $('#orderProductFilter').classList.toggle('is-active', selectedProducts.size > 0);
}

/* --- Поиск по всему заказу --- */
// Весь текст заказа одной строкой: номер, покупатель, адрес, комментарий, товары, статус
function orderSearchText(order) {
  const customer = order.customer ?? {};
  return [
    order.code, order.number, customer.name, customer.phone, customer.address, customer.comment,
    ORDER_STATUSES[order.status],
    ...(order.items ?? []).map(item => `${itemTitle(item)} ${item.size ?? ''}`),
  ].join(' ').toLowerCase().replace(/ё/g, 'е');
}

// Одно слово запроса подходит к заказу?
function wordMatches(word, order, text) {
  if (/^\d+$/.test(word)) {
    // Число среди слов («sirius 3 кг»): ищем его отдельным числом, а не внутри других («3» ≠ «33»)
    return Number(word) === order.number || new RegExp(`(^|\\D)${word}(\\D|$)`).test(text);
  }
  return text.includes(word);
}

// Подходит ли заказ под строку поиска
function matchesQuery(order, rawQuery) {
  const query = rawQuery.trim().toLowerCase().replace(/ё/g, 'е');
  if (!query) return true;

  // «zg-00042», «zg42» — только номер заказа
  const code = query.match(/^zg-?\s*(\d+)$/);
  if (code) return Number(code[1]) === order.number;

  // Только цифры (пробелы, скобки, + и дефисы не важны): номер заказа или телефон
  if (/^[\d\s+()-]+$/.test(query)) {
    const digits = phoneDigits(query);   // «8 777…» превращается в «7777…», как и телефоны в заказах
    if (Number(digits) === order.number) return true;
    return digits.length >= 3 && phoneDigits(order.customer?.phone).includes(digits);
  }

  // Слова: каждое должно найтись где-то в заказе («айгерим корм»)
  const text = orderSearchText(order);
  return query.split(/\s+/).every(word => wordMatches(word, order, text));
}

/* --- Период --- */
// Начало дня по дате из поля: '2026-12-04' → 4 декабря 00:00
const startOfDay = isoDate => new Date(`${isoDate}T00:00`).getTime();
const DAY = 24 * 60 * 60 * 1000;

function periodBounds() {
  const period = $('#orderPeriodFilter').value;
  if (period === 'all') return null;
  if (period === 'range') {
    const from = $('#orderDateFrom').value;
    const to = $('#orderDateTo').value;
    return {
      from: from ? startOfDay(from) : -Infinity,
      to: to ? startOfDay(to) + DAY : Infinity,      // «по 5 декабря» — включая весь этот день
    };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = period === 'today' ? 1 : Number(period);
  return { from: today.getTime() - (days - 1) * DAY, to: Infinity };
}

// Подходит ли заказ под поиск и фильтры
function matchesFilters(order) {
  const status = $('#orderStatusFilter').value;
  if (status && order.status !== status) return false;

  // Товары: заказ подходит, если в нём есть хотя бы один из отмеченных
  if (selectedProducts.size && !(order.items ?? []).some(item => selectedProducts.has(item.id))) return false;

  const bounds = periodBounds();
  if (bounds && (order.createdAt < bounds.from || order.createdAt >= bounds.to)) return false;

  return matchesQuery(order, $('#orderSearch').value);
}

// Кнопка «Сбросить фильтры» видна, только когда что-то выбрано
function filtersActive() {
  return Boolean($('#orderSearch').value.trim() || $('#orderStatusFilter').value
    || selectedProducts.size || $('#orderPeriodFilter').value !== 'all');
}

function orderCard(order) {
  const customer = order.customer ?? {};
  const digits = phoneDigits(customer.phone);
  const statusOptions = Object.entries(ORDER_STATUSES).map(([value, label]) =>
    `<option value="${value}" ${value === order.status ? 'selected' : ''}>${label}</option>`).join('');
  const items = (order.items ?? []).map(item => `
    <tr>
      <td>${escapeHtml([item.brand, item.name].filter(Boolean).join(' '))}${item.size ? `<small>${escapeHtml(item.size)}</small>` : ''}</td>
      <td class="num">${item.qty} × ${formatPrice(item.price)}${item.discount ? `<small>скидка ${item.discount}%</small>` : ''}</td>
      <td class="num">${formatPrice(item.qty * item.price)}</td>
    </tr>`).join('');

  // Исправленные заказы: покупатель вернулся и поменял данные — связываем старый и новый
  const replacedBy = orders.find(other => other.replaces === order.number);
  const links = [
    order.replaces ? `Исправленная версия заказа ${escapeHtml(ShopDB.orderCode(order.replaces))}` : '',
    replacedBy ? `Покупатель исправил данные — актуальный заказ ${escapeHtml(replacedBy.code)}` : '',
  ].filter(Boolean).map(text => `<p class="order-note">${text}</p>`).join('');

  return `
    <details class="order-card status-${escapeHtml(order.status)}${replacedBy ? ' is-replaced' : ''}" data-number="${order.number}" ${openOrders.has(order.number) ? 'open' : ''}>
      <summary>
        <span class="order-code">${escapeHtml(order.code)}</span>
        <span class="order-date">${formatDateTime(order.createdAt)}</span>
        <span class="order-name">${escapeHtml(customer.name)}</span>
        <span class="order-total">${formatPrice(order.total)}</span>
        <span class="status-pill">${escapeHtml(ORDER_STATUSES[order.status] ?? order.status)}</span>
      </summary>
      <div class="order-body">
        ${links}
        <div class="order-info">
          <p><b>Телефон:</b> ${digits ? `<a href="tel:+${digits}">${escapeHtml(customer.phone)}</a> · <a href="https://wa.me/${digits}" target="_blank" rel="noopener">написать в WhatsApp</a>` : escapeHtml(customer.phone)}</p>
          <p><b>Получение:</b> ${customer.method === 'pickup' ? 'самовывоз' : `доставка — ${escapeHtml(customer.address)}`}</p>
          ${customer.comment ? `<p><b>Комментарий:</b> ${escapeHtml(customer.comment)}</p>` : ''}
        </div>
        <table class="order-items">
          <tbody>${items}</tbody>
          <tfoot>
            <tr><td colspan="2">Товары</td><td class="num">${formatPrice(order.subtotal)}</td></tr>
            <tr><td colspan="2">Доставка</td><td class="num">${order.delivery ? formatPrice(order.delivery) : 'бесплатно'}</td></tr>
            <tr class="grand"><td colspan="2">Итого</td><td class="num">${formatPrice(order.total)}</td></tr>
          </tfoot>
        </table>
        <div class="order-actions">
          <label>Статус
            <select class="search" data-order-status="${order.number}">${statusOptions}</select>
          </label>
        </div>
        <details class="order-text">
          <summary>Текст сообщения, которое ушло в WhatsApp</summary>
          <pre>${escapeHtml(order.text)}</pre>
        </details>
      </div>
    </details>`;
}

function renderOrders() {
  const visible = orders.filter(matchesFilters);
  const sum = visible.filter(order => order.status !== 'cancelled').reduce((total, order) => total + (order.total ?? 0), 0);

  $('#orderSummary').textContent = orders.length
    ? `Найдено заказов: ${visible.length} из ${orders.length} · на сумму ${formatPrice(sum)} (без отменённых)`
    : 'Заказов пока нет. Они появятся здесь, когда покупатели начнут оформлять заказы на сайте.';
  $('#orderList').innerHTML = visible.map(orderCard).join('')
    || (orders.length ? '<p class="empty">Под эти условия заказов нет.</p>' : '');

  const fresh = orders.filter(order => order.status === 'new').length;
  $('#newOrdersCount').textContent = fresh;
  $('#newOrdersCount').hidden = fresh === 0;
  $('#orderFiltersReset').hidden = !filtersActive();
}

function startOrders() {
  stopOrders();
  stopWatchingOrders = db.watchOrders(list => {
    orders = list;
    fillProductFilter();
    renderOrders();
  }, error => {
    console.error(error);
    $('#orderSummary').textContent = error?.code === 'permission-denied'
      ? 'Нет доступа к заказам. Опубликуйте новые правила из файла firestore.rules в Firebase → Firestore → Rules.'
      : `Не удалось загрузить заказы: ${error?.message ?? error}`;
  });
}

function stopOrders() {
  stopWatchingOrders?.();
  stopWatchingOrders = null;
}

// Поиск и фильтры перерисовывают список сразу
for (const id of ['#orderSearch', '#orderStatusFilter', '#orderDateFrom', '#orderDateTo']) {
  $(id).addEventListener('input', renderOrders);
}

$('#orderPeriodFilter').addEventListener('input', () => {
  const isRange = $('#orderPeriodFilter').value === 'range';
  $('#orderDateRange').hidden = !isRange;
  if (isRange && !$('#orderDateFrom').value) $('#orderDateFrom').focus();
  renderOrders();
});

// Галочки товаров
$('#orderProductOptions').addEventListener('change', event => {
  const box = event.target.closest('input[type="checkbox"]');
  if (!box) return;
  if (box.checked) selectedProducts.add(box.value); else selectedProducts.delete(box.value);
  fillProductFilter();
  renderOrders();
});
$('#orderProductQuery').addEventListener('input', fillProductFilter);
$('#orderProductClear').addEventListener('click', () => {
  selectedProducts.clear();
  fillProductFilter();
  renderOrders();
});
// Клик мимо списка товаров закрывает его
document.addEventListener('click', event => {
  const dropdown = $('#orderProductFilter');
  if (dropdown.open && !dropdown.contains(event.target)) dropdown.open = false;
});

$('#orderFiltersReset').addEventListener('click', () => {
  $('#orderSearch').value = '';
  $('#orderStatusFilter').value = '';
  $('#orderPeriodFilter').value = 'all';
  $('#orderDateFrom').value = '';
  $('#orderDateTo').value = '';
  $('#orderDateRange').hidden = true;
  selectedProducts.clear();
  $('#orderProductQuery').value = '';
  fillProductFilter();
  renderOrders();
});

// Запоминаем, какие заказы раскрыты
$('#orderList').addEventListener('toggle', event => {
  const card = event.target.closest?.('.order-card');
  if (!card || event.target !== card) return;
  const number = Number(card.dataset.number);
  if (card.open) openOrders.add(number); else openOrders.delete(number);
}, true);   // toggle не всплывает, поэтому ловим на этапе погружения

// Смена статуса
$('#orderList').addEventListener('change', async event => {
  const select = event.target.closest('[data-order-status]');
  if (!select) return;
  const number = Number(select.dataset.orderStatus);
  setStatus('Сохраняем статус…');
  try {
    await db.updateOrder(number, { status: select.value });
    setStatus(`Статус заказа ${ShopDB.orderCode(number)}: ${ORDER_STATUSES[select.value]}.`, 'ok');
  } catch (error) {
    console.error(error);
    setStatus(explainError(error), 'error');
  }
});

/* ---------- 13. Данные: скачать, загрузить, сбросить ---------- */
$('#exportBtn').addEventListener('click', () => {
  const date = new Date().toLocaleString('ru-RU');
  const text = `// Данные магазина. Скачано из админ-панели ${date}\nwindow.SHOP_DATA = ${JSON.stringify(data, null, 2)};\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));

  const link = document.createElement('a');
  link.href = url;
  link.download = 'data.js';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  setStatus('Файл data.js скачан.', 'ok');
});

$('#importFile').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    // В файле data.js перед данными стоит «window.SHOP_DATA =», вырезаем сам объект { ... }
    const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
    pendingImport = ShopDB.normalize(JSON.parse(json));
    $('#importText').textContent = `В файле ${pendingImport.products.length} товаров и ${pendingImport.categories.length} категорий. Заменить ими все текущие данные${db.mode === 'firebase' ? ' в базе' : ''}?`;
    $('#importConfirm').hidden = false;
  } catch (error) {
    setStatus('Не получилось прочитать файл. Нужен data.js, скачанный из этой админки.', 'error');
  }
});

$('#importNo').addEventListener('click', () => {
  pendingImport = null;
  $('#importConfirm').hidden = true;
});

$('#importYes').addEventListener('click', async () => {
  data = pendingImport;
  pendingImport = null;
  $('#importConfirm').hidden = true;
  fillAll();
  await persist(() => db.replaceAll(data));
});

$('#resetBtn').addEventListener('click', () => { $('#resetIdle').hidden = true; $('#resetArmed').hidden = false; });
$('#resetNo').addEventListener('click', () => { $('#resetIdle').hidden = false; $('#resetArmed').hidden = true; });
$('#resetYes').addEventListener('click', async () => {
  db.clearDraft();
  data = await db.load();
  fillAll();
  $('#resetIdle').hidden = false;
  $('#resetArmed').hidden = true;
  setStatus('Черновик сброшен, открыты данные из data.js.', 'ok');
});

/* ---------- 14. Вход (только Firebase) ---------- */
$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  $('#loginError').textContent = '';
  try {
    await db.login($('#loginEmail').value.trim(), $('#loginPassword').value);
  } catch (error) {
    $('#loginError').textContent = 'Неверный email или пароль.';
  }
});

$('#logoutBtn').addEventListener('click', () => db.logout());

/* ---------- 15. Запуск ---------- */
function fillAll() {
  closeCategoryForms();
  renderProducts();
  renderCategoryTree();
  fillLook();
  fillSettings();
}

async function start() {
  try {
    db = await ShopDB.ready;
  } catch (error) {
    console.error(error);
    db = ShopDB.file;
    setStatus('Не удалось подключиться к Firebase, работаем с файлом data.js.', 'error');
  }

  const isFile = db.mode === 'file';
  $('#modeBadge').textContent = isFile ? 'Файл data.js' : 'База Firebase';
  $('#openSite').href = isFile ? 'index.html?preview=1' : 'index.html';
  $('#fileModeHelp').hidden = !isFile;
  $('#resetBlock').hidden = !isFile;
  $('#firebaseHelp').hidden = isFile;

  let savedTab = 'products';
  try { savedTab = localStorage.getItem('zoo-admin-tab') ?? 'products'; } catch (error) { /* не страшно */ }

  db.onAuth(async user => {
    if (!user) {
      stopOrders();
      $('#loginView').hidden = false;
      $('#appView').hidden = true;
      $('#logoutBtn').hidden = true;
      setStatus('');
      return;
    }

    $('#loginView').hidden = true;
    $('#logoutBtn').hidden = isFile;
    setStatus('Загружаем данные…');

    try {
      data = await db.load({ draft: true });
    } catch (error) {
      console.error(error);
      setStatus(`Не удалось загрузить данные: ${error.message}`, 'error');
      return;
    }

    fillAll();
    showTab(savedTab);
    $('#appView').hidden = false;
    startOrders();

    // В базе данные старого формата (категория была просто словом у товара) — один раз пересохраняем в новом
    if (!isFile && data.needsMigration) {
      await persist(() => db.replaceAll(data));
      return;
    }

    setStatus(isFile
      ? (db.hasDraft() ? 'Открыт черновик из этого браузера.' : 'Открыты данные из data.js.')
      : `Вы вошли как ${user.email}.`, 'ok');
  });
}

start();
