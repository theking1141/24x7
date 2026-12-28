# РК-Инжиниринг — Многостраничный статический сайт обслуживания r_keeper (Москва и МО)

Готовый статический сайт из **34 HTML-страниц** на чистом HTML5 + CSS3 + Vanilla JS без сборщиков, бэкенда и фреймворков. Полностью готов к деплою на **GitHub Pages**.

## 1. Деплой на GitHub Pages

1. Создайте репозиторий на GitHub (например, `rkeeper-msk`).
2. Загрузите все файлы из корня этой папки в ветку `main` (файл `index.html` должен лежать в корне).
3. Откройте **Settings → Pages → Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main`, папка `/ (root)`
   - Нажмите **Save**.
4. Через 1–2 минуты сайт станет доступен по адресу `https://<username>.github.io/rkeeper-msk/` (или на вашем домене после настройки файла `CNAME` и DNS-записей).
5. При подключении собственного домена замените `https://rkeeper-msk.ru` на ваш реальный домен в `canonical`, `og:url`, `robots.txt`, `sitemap.xml` и JSON-LD.

## 2. Проверка sitemap.xml и robots.txt

- Убедитесь, что после публикации открываются адреса `/robots.txt` и `/sitemap.xml`.
- Проверить корректность XML можно локально командой:
  ```bash
  python3 -c "import xml.etree.ElementTree as ET; ET.parse('sitemap.xml'); print('sitemap.xml OK')"
  ```
- Добавьте сайт и `sitemap.xml` в **Яндекс Вебмастер** (укажите регион «Москва и Московская область») и **Google Search Console**.

## 3. Замена логотипов клиентов и фото интерьеров

Для всех 13 заведений в `klienty.html` и бегущей строке на `index.html` уже расставлены комментарии `<!-- ЗАМЕНИТЬ: ... -->` и установлены временные векторные заглушки, чтобы на сайте не было битых картинок:

- **Логотипы клиентов (рекомендуемый размер 1000×1000 px, PNG/WebP):**
  - `img/clients/logos/zea-moscow.png`
  - `img/clients/logos/country-club.png`
  - `img/clients/logos/cafe-druzhba.png`
  - `img/clients/logos/soho-rooms.png`
  - `img/clients/logos/volga-volga.png`
  - `img/clients/logos/rochdale.png`
  - `img/clients/logos/zavarka-live.png`
  - `img/clients/logos/t-bani.png`
  - `img/clients/logos/rakovarnya.png`
  - `img/clients/logos/mooring.png`
  - `img/clients/logos/secret-room.png`
  - `img/clients/logos/cafe-yug.png`
  - `img/clients/logos/yarmarka-morskih-blyud.png`
- **Фото интерьеров (4:3, рекомендуемый размер 800×600 px, JPG/WebP):**
  - `img/clients/photos/<slug>.jpg` (те же 13 слагов).
- Чтобы заменить заглушку на реальное фото: положите файл в соответствующую папку и замените расширение `.svg` на `.png` / `.jpg` (или `.webp` внутри `<picture>`) в `klienty.html` и `index.html`.
- Замените демонстрационные отзывы в `klienty.html` на реальные цитаты с разрешения клиентов, а реквизиты ООО в `kontakty.html`, `politika.html` и `soglasie.html` — на актуальные юридические данные.

## 4. Как работает переключатель темы (Светлая / Тёмная)

- В `<head>` каждой страницы встроен лёгкий inline-скрипт, который **до первой отрисовки** проверяет `localStorage.getItem('rk_theme')`, а если выбор не сохранён — системную настройку `prefers-color-scheme: dark`. Это полностью исключает «вспышку» светлого экрана при загрузке в тёмной теме.
- Все цвета определены через CSS-переменные в `:root` (светлая тема по умолчанию) и переопределены в `[data-theme="dark"]` в `style.css`.
- Кнопка с иконкой солнца/луны в шапке (`[data-theme-toggle]`) переключает атрибут `data-theme` на `<html>`, сохраняет выбор в `localStorage` и обновляет `<meta name="theme-color">`.

## 5. Проверка кириллицы (Ж, Ф, Щ, Ы, Э, Ю, Я)

- Заголовки используют гарнитуру **Onest** (Google Fonts, полная кириллица), основной текст — **Golos Text** (Google Fonts, российская гарнитура с качественной кириллицей).
- Все проблемные кириллические глифы (`Ж`, `Ф`, `Щ`, `Ы`, `Э`, `Ю`, `Я`) естественно присутствуют в заголовках и тексте (например: *«Жизненно важный контур»*, *«Шкаф и сеть»*, *«Щёлково»*, *«Фискальный регистратор»*, *«ЭГАИС»*, *«Кафе Юг»*, *«Ярмарка морских блюд»*).

## 6. Как обновлять таблицу цен в `ceny.html`

1. Откройте `ceny.html` и найдите таблицу `<table class="responsive-table" id="prices-table">`.
2. Каждая строка имеет формат:
   ```html
   <tr data-cat="Категория">
     <td class="td-title"><a href="uslugi-....html">Название услуги</a></td>
     <td data-label="Ориентировочная цена"><strong style="color:var(--accent);">от X XXX ₽</strong></td>
     <td data-label="Что входит">Краткое описание</td>
     <td data-label="Источник"><span class="badge badge-neutral">Источник цены</span></td>
     <td data-label="Страница услуги"><a href="uslugi-....html" class="badge badge-blue">Открыть →</a></td>
   </tr>
   ```
3. Атрибут `data-cat` должен совпадать с одной из кнопок фильтра (`Абонентское`, `Разовые`, `Учёт и госсистемы`, `Инфраструктура`, `Автоматизация`), а `data-label` обеспечивает автоматическое превращение строки в удобную карточку на смартфонах.
