<div align="center">

# Баня Море

### Сайт и внутренняя система банного комплекса

Лендинг с живым календарём свободного времени, клиентское PWA-приложение, кабинет работников и админка с финансовым отчётом.<br>
Записи и деньги берутся из YCLIENTS, уведомления приходят push-ом. Без базы данных: всё состояние — в JSON-файлах.

<br>

![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232a?style=for-the-badge&logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=for-the-badge&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_3-0f172a?style=for-the-badge&logo=tailwindcss&logoColor=38bdf8)
![PWA](https://img.shields.io/badge/PWA_+_Web_Push-5a0fc8?style=for-the-badge&logo=pwa&logoColor=white)

**[О проекте](#о-проекте) · [Скриншоты](#как-выглядит) · [Что внутри](#что-внутри)**

<br>

<img src="docs/screenshots/desktop-hero.jpg" alt="Первый экран: оздоровительный комплекс «Баня-Море», бревенчатые бани у моря" width="100%">

</div>

<br>

## О проекте

«Баня Море» — оздоровительный комплекс с русскими банями на дровах на берегу моря во Владивостоке. Проект закрывает и публичную часть, и ежедневную работу команды: гость видит свободное время и бронирует, работники получают задачи на телефон, владелец — отчёты по деньгам.

<table>
  <tr>
    <td width="50%" valign="middle">
      <b>Лендинг</b><br>Бани с ценами и вместимостью, галерея с фильтрами, контакты с картой. Календарь показывает свободные слоты по каждой бане на неделю или месяц прямо из YCLIENTS — с учётом уборки между гостями.
    </td>
    <td width="50%" valign="middle">
      <b>Приложение гостя</b><br>PWA на <code>/app</code>: ближайшее свободное окно, афиша, акции и новости. Можно подписаться на push о новых свободных окнах.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="middle">
      <b>Кабинет работника</b><br>Экран на <code>/worker</code>: уборка с обратным отсчётом, заказы кухни, «Бани на день» с отметкой новых броней, задачи и чат команды. Всё важное приходит push-уведомлением.
    </td>
    <td width="50%" valign="middle">
      <b>Админка</b><br>Журнал YCLIENTS с оплатами и товарами, финансовый отчёт с выгрузкой в Excel и печатью, отчёты дня картинкой, работники, уборка, кухня, задачи, управление приложением. Доступ — по ролям.
    </td>
  </tr>
</table>

<br>

## Как выглядит

### Компьютер

<table>
  <tr>
    <td width="50%" align="center"><b>О нас</b><br><sub>раскрывающиеся карточки-истории</sub><br><img src="docs/screenshots/desktop-about.jpg" alt="О нас"></td>
    <td width="50%" align="center"><b>Бани</b><br><sub>карусель с ценами и статусом</sub><br><img src="docs/screenshots/desktop-baths.jpg" alt="Бани"></td>
  </tr>
  <tr>
    <td align="center"><b>Свободное время</b><br><sub>слоты из YCLIENTS по каждой бане</sub><br><img src="docs/screenshots/desktop-schedule.jpg" alt="Свободное время"></td>
    <td align="center"><b>Галерея</b><br><sub>живой альбом с фильтрами</sub><br><img src="docs/screenshots/desktop-gallery.jpg" alt="Галерея"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Контакты</b><br><sub>связь в один клик и карта</sub><br><img src="docs/screenshots/desktop-contacts.jpg" alt="Контакты и карта"></td>
  </tr>
</table>

### Телефон

На телефоне меню открывается шторкой, бани листаются свайпом, календарь показывает дни лентой и открывает весь месяц по кнопке. Приложение гостя ставится на экран «Домой».

<div align="center">
<table>
  <tr>
    <td align="center"><sub><b>Первый экран</b></sub><br><img src="docs/screenshots/mobile-hero.jpg" alt="Мобильная версия: первый экран" width="180"></td>
    <td align="center"><sub><b>Бани</b></sub><br><img src="docs/screenshots/mobile-baths.jpg" alt="Мобильная версия: бани" width="180"></td>
    <td align="center"><sub><b>Свободное время</b></sub><br><img src="docs/screenshots/mobile-schedule.jpg" alt="Мобильная версия: свободное время" width="180"></td>
    <td align="center"><sub><b>Контакты</b></sub><br><img src="docs/screenshots/mobile-contacts.jpg" alt="Мобильная версия: контакты" width="180"></td>
    <td align="center"><sub><b>Приложение гостя</b></sub><br><img src="docs/screenshots/mobile-app.jpg" alt="Приложение гостя" width="180"></td>
  </tr>
</table>
</div>

### Админка

> Скриншоты сняты на тестовых данных: клиенты, телефоны, записи и суммы вымышлены и показаны только для примера.

<table>
  <tr>
    <td colspan="2" align="center"><b>Журнал записи</b><br><sub>брони по баням и кафе, статусы визитов и уборка между гостями</sub><br><img src="docs/screenshots/admin-journal.jpg" alt="Журнал записи YCLIENTS"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Итоги дня</b><br><sub>приход, расходы, предоплаты, безнал и чеки КПП — сколько сдать за смену</sub><br><img src="docs/screenshots/admin-day.jpg" alt="Итоги дня"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Финансовый отчёт</b><br><sub>выручка и расходы по статьям за месяц, выгрузка в Excel и печать</sub><br><img src="docs/screenshots/admin-finance.jpg" alt="Финансовый отчёт"></td>
  </tr>
</table>

<br>

## Что внутри

<table>
  <tr>
    <td width="50%" valign="middle">
      <b>YCLIENTS</b><br>Все запросы идут через одну очередь с повторами и кешем, поэтому сайт не упирается в лимиты API. Доступность, журнал, оплаты, склад и расходы — отдельные модули поверх общего транспорта.
    </td>
    <td width="50%" valign="middle">
      <b>Уведомления</b><br>Web Push (VAPID) для гостей и работников. Планировщик в production опрашивает YCLIENTS, находит новые брони и свободные окна и рассылает push без дублей.
    </td>
  </tr>
  <tr>
    <td valign="middle">
      <b>Безопасность</b><br>Права проверяются на сервере в каждом API-маршруте. Подписанные сессии, ограничение частоты входа, проверка Origin у запросов, меняющих данные, и строгая CSP. Служебные разделы закрыты от индексации.
    </td>
    <td valign="middle">
      <b>Финансы</b><br>Отчёт собирается из оплат и расходов YCLIENTS, статьи сопоставляются в админке. Результат выгружается в Excel и на печать.
    </td>
  </tr>
  <tr>
    <td valign="middle">
      <b>Скорость</b><br>Фото первого экрана в AVIF/WebP предзагружается вместе с HTML, для телефона — своя версия. Календарь подгружается, только когда до него докрутили.
    </td>
    <td valign="middle">
      <b>Без базы данных</b><br>Работники, подписки, публикации, задачи и чат хранятся в JSON-файлах в <code>data/</code> с блокировками на запись. Деплой — один скрипт на чистый Ubuntu.
    </td>
  </tr>
</table>

**Стек:** Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 3 · framer-motion · Leaflet · Web Push · YCLIENTS API

<br>

## Разделы

| Адрес | Что это | Кто видит |
|---|---|---|
| `/` | Лендинг: бани, галерея, свободное время, контакты | все |
| `/app` | Приложение гостя (PWA): свободные окна, афиша, акции, уведомления | все |
| `/worker` | Кабинет работника: уборка, кухня, бани на день, задачи, чат команды | работники |
| `/admin` | Журнал YCLIENTS, финансы, отчёты дня, работники, уборка, кухня, задачи, чат, приложение | владелец, директор, администратор — по ролям |

<br>

## Структура

```
app/            страницы и API-маршруты (app/api/*)
components/     React-компоненты: landing, client, admin, finance, kitchen, team
lib/            серверная и общая логика, тесты lib/*.test.mjs
├── finance/    финотчёт: загрузка, движок, сопоставление статей, Excel и печать
└── jobs/       фоновые задачи планировщика (push работникам и гостям)
data/           рабочие данные (в git только calendar-note.json)
public/         картинки, документы, сервис-воркер sw.js
docs/           скриншоты для README
server-setup.sh установка и обновление на сервере
```
