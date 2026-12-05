# E‑Bank Frontend

Кабинеты E‑Bank на React и TypeScript. После входа Keycloak открывает раздел, доступный по роли пользователя.

| Роль | Раздел | Сценарии |
| --- | --- | --- |
| `CLIENT` | `/client` | Открытие счёта, баланс и проводки, переводы, пополнения через ЮKassa, история и расход лимитов |
| `ANALYST` | `/analyst` | Очередь ручных проверок, решения, результаты правил, граф связей и аналитика |
| `ADMIN` | `/admin` | Пользователи, роли и сессии, счета, общие лимиты, настройки антифрода, отчёты и аудит |

## Локальный запуск

Нужны Node.js 20.19+ или 22.12+, а также запущенный [локальный бэкенд](../backend/README.md) с Nginx и Keycloak. Команды запуска выполняются из `frontend`.

```sh
npm ci
npm run dev
```

Открой [http://localhost:3000](http://localhost:3000). Для локальной демонстрации есть пользователи `test-client`, `test-analyst` и `test-admin`. Используется realm `ebank`, клиент `ebank-web` и callback `http://localhost:3000/auth/callback`. Запросы к `/api` Vite проксирует на `http://127.0.0.1:8088`.

Для возврата из ЮKassa укажи в окружении Money:

```dotenv
YOOKASSA_RETURN_URL=http://localhost:3000/client/topup?return=1
```

Перезапусти Money с обновлённым окружением. После оплаты фронтенд открывает сохранённую заявку в той же вкладке и проверяет её статус через Money.

Для другого окружения можно задать `VITE_KEYCLOAK_URL`, `VITE_KEYCLOAK_REALM`, `VITE_KEYCLOAK_CLIENT_ID` и `VITE_KEYCLOAK_REDIRECT_URI`. `API_PROXY_TARGET` меняет адрес шлюза при локальном запуске. В веб-сервере настрой `/api` к бэкенду и выдачу `index.html` для страниц кабинета и OIDC callback. Если Keycloak доступен на том же домене под `/auth/`, используй callback вне этого пути, например `/oidc/callback`.

`npm run build` проверяет типы и собирает приложение в `dist`.
