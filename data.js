// Данные магазина: настройки, оформление, категории и товары.
// Этот файл можно править вручную, но удобнее через admin.html → «Скачать data.js».
// Формат — JSON (ключи в кавычках): так его умеет читать кнопка админки «Загрузить из файла».
window.SHOP_DATA = {
  "settings": {
    "name": "ZooGarden",
    "city": "Павлодар",
    "heroTitle": "Корм, лакомства и всё для питомцев с доставкой по Павлодару",
    "whatsapp": "77000000000",
    "deliveryFee": 1000,
    "freeDeliveryFrom": 15000,
    "minOrder": 3000,
    "phone": "+7 707 163 97 14",
    "address": "ул. Бекхожина, 23/1, 1 этаж, левое крыло",
    "hours": "",
    "mapUrl": "https://2gis.kz/pavlodar/firm/70000001064620488",
    "instagram": "https://www.instagram.com/zoogarden_pvl/"
  },
  "theme": {
    "mode": "auto",
    "headerBg": "#1f5f52",
    "headerText": "#ffffff",
    "brand": "#1f5f52",
    "accent": "#e0891c",
    "logo": ""
  },
  "categories": [
    {
      "id": "cats",
      "name": "Для кошек",
      "parent": null
    },
    {
      "id": "cats-dry",
      "name": "Сухой корм",
      "parent": "cats"
    },
    {
      "id": "cats-dry-adult",
      "name": "Для взрослых",
      "parent": "cats-dry"
    },
    {
      "id": "cats-dry-steril",
      "name": "Для стерилизованных",
      "parent": "cats-dry"
    },
    {
      "id": "cats-dry-kitten",
      "name": "Для котят",
      "parent": "cats-dry"
    },
    {
      "id": "cats-wet",
      "name": "Влажный корм",
      "parent": "cats"
    },
    {
      "id": "dogs",
      "name": "Для собак",
      "parent": null
    },
    {
      "id": "dogs-dry",
      "name": "Сухой корм",
      "parent": "dogs"
    },
    {
      "id": "dogs-wet",
      "name": "Влажный корм",
      "parent": "dogs"
    },
    {
      "id": "treats",
      "name": "Лакомства",
      "parent": null
    },
    {
      "id": "toys",
      "name": "Игрушки",
      "parent": null
    },
    {
      "id": "gear",
      "name": "Амуниция",
      "parent": null
    },
    {
      "id": "hygiene",
      "name": "Гигиена",
      "parent": null
    }
  ],
  "products": [
    {
      "id": 1,
      "brand": "Sirius",
      "name": "Сухой корм для взрослых кошек, мясное ассорти",
      "size": "1,5 кг",
      "categoryId": "cats-dry-adult",
      "price": 6900,
      "discount": 0,
      "discountUntil": "",
      "hit": true,
      "image": "",
      "description": "Полнорационный корм для кошек от 1 года. Пример описания, замените на настоящее."
    },
    {
      "id": 2,
      "brand": "Sirius",
      "name": "Сухой корм для стерилизованных кошек, индейка",
      "size": "1,5 кг",
      "categoryId": "cats-dry-steril",
      "price": 7400,
      "discount": 15,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Для стерилизованных кошек и кастрированных котов. Пример описания."
    },
    {
      "id": 3,
      "brand": "AJO",
      "name": "Сухой корм для котят",
      "size": "1,5 кг",
      "categoryId": "cats-dry-kitten",
      "price": 8900,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Для котят до 12 месяцев, беременных и кормящих кошек. Пример описания."
    },
    {
      "id": 4,
      "brand": "Sirius",
      "name": "Влажный корм для кошек, кусочки в соусе",
      "size": "85 г",
      "categoryId": "cats-wet",
      "price": 450,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Паучи с кусочками мяса в соусе. Пример описания."
    },
    {
      "id": 5,
      "brand": "Sirius",
      "name": "Сухой корм для собак средних пород, ягнёнок и рис",
      "size": "3 кг",
      "categoryId": "dogs-dry",
      "price": 11900,
      "discount": 0,
      "discountUntil": "",
      "hit": true,
      "image": "",
      "description": "Для взрослых собак весом 10–25 кг. Пример описания."
    },
    {
      "id": 6,
      "brand": "AJO",
      "name": "Сухой корм для активных собак",
      "size": "2 кг",
      "categoryId": "dogs-dry",
      "price": 12500,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Повышенное содержание белка для активных собак. Пример описания."
    },
    {
      "id": 7,
      "brand": "Sirius",
      "name": "Влажный корм для собак, говядина",
      "size": "340 г",
      "categoryId": "dogs-wet",
      "price": 990,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Консервы для взрослых собак всех пород. Пример описания."
    },
    {
      "id": 8,
      "brand": "Sirius",
      "name": "Палочки для собак с курицей",
      "size": "5 шт",
      "categoryId": "treats",
      "price": 1200,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Лакомство для поощрения и дрессировки. Пример описания."
    },
    {
      "id": 9,
      "brand": "AJO",
      "name": "Хрустящие подушечки для кошек с лососем",
      "size": "60 г",
      "categoryId": "treats",
      "price": 890,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Подушечки с мягкой начинкой. Пример описания."
    },
    {
      "id": 10,
      "brand": "Pet Toy",
      "name": "Мяч с пищалкой",
      "size": "7 см",
      "categoryId": "toys",
      "price": 1500,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Прочный резиновый мяч для активных игр. Пример описания."
    },
    {
      "id": 11,
      "brand": "Pet Toy",
      "name": "Удочка-дразнилка с перьями",
      "size": "45 см",
      "categoryId": "toys",
      "price": 1300,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Игрушка для кошек на гибкой палочке. Пример описания."
    },
    {
      "id": 12,
      "brand": "Walk",
      "name": "Ошейник нейлоновый регулируемый",
      "size": "M",
      "categoryId": "gear",
      "price": 2400,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Обхват шеи 30–45 см. Пример описания."
    },
    {
      "id": 13,
      "brand": "Walk",
      "name": "Поводок-рулетка до 20 кг",
      "size": "5 м",
      "categoryId": "gear",
      "price": 5900,
      "discount": 10,
      "discountUntil": "",
      "hit": true,
      "image": "",
      "description": "Лента 5 метров, кнопка фиксации. Пример описания."
    },
    {
      "id": 14,
      "brand": "Clean",
      "name": "Наполнитель комкующийся бентонитовый",
      "size": "5 кг",
      "categoryId": "hygiene",
      "price": 3200,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Образует плотные комки, удерживает запах. Пример описания."
    },
    {
      "id": 15,
      "brand": "Clean",
      "name": "Шампунь для собак гипоаллергенный",
      "size": "250 мл",
      "categoryId": "hygiene",
      "price": 2100,
      "discount": 0,
      "discountUntil": "",
      "hit": false,
      "image": "",
      "description": "Для чувствительной кожи. Пример описания."
    }
  ]
};
