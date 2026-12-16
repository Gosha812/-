# КОЛЯН — динамический сайт студии

Node.js 24 + PostgreSQL. Внешний вид сохранён, форма и панель работают через сервер.

## Что работает

- POST /api/briefs — проверка и сохранение заявки. Повторный Idempotency-Key не создаёт дубликат.
- GET /api/briefs/:id/status — статус по приватному токену. Чужие заявки недоступны.
- POST /api/brief/download — сервер формирует TXT без сохранения заявки.
- /admin — закрытая панель: просмотр, фильтры, изменение статуса, архив.
- /healthz проверяет соединение с базой.
- Адаптивная вёрстка, интерактивный фон, reduced motion. Примеры ORBIT и магазина — концепты.

## Локальный запуск

Node.js 24, затем npm ci и npm start. ADMIN_PASSWORD — ваш пароль от 16 символов. Открыть http://localhost:3000.

Локально создаётся SQLite в data/studio.sqlite. Без ADMIN_PASSWORD доступно скачивание брифа, приём заявок отключён. npm test проверяет сохранение после перезапуска, приватность, авторизацию, повторные отправки, валидацию и лимиты.

## Render: Web Service

Web Service, runtime Node, Free, build command npm ci, start command npm start, health check /healthz. PORT задаёт Render; сервер слушает 0.0.0.0.

| Ключ | Назначение |
| --- | --- |
| NODE_ENV | production |
| DATABASE_URL | Внутренний URL PostgreSQL из той же области и региона Render |
| ADMIN_PASSWORD | Уникальный пароль владельца, от 16 символов |
| SESSION_SECRET | Случайная строка от 32 символов для подписи сессий |
| PUBLIC_BASE_URL | Необязательно: публичный HTTPS-адрес для проверки Origin |

В production SQLite запрещён: данные на бесплатном диске Render теряются при перезапуске. Free Web Service засыпает после 15 минут простоя. Бесплатная база Render Postgres действует 30 дней. Для дальнейшего хранения подключите другую PostgreSQL через DATABASE_URL; платный тариф автоматически не включается. У workspace есть общие лимиты ресурсов и трафика.

Пароль панели хранится только в настройках Render, в исходниках его нет. Владелец может посмотреть ADMIN_PASSWORD в Dashboard сервиса, Environment. Данные заявок не отправляются в Telegram или на почту: они доступны в закрытой панели.

Все визуальные материалы и шрифты загружаются с этого же сайта. Manrope и Unbounded: SIL Open Font License, файлы лицензий находятся в public/assets/.
