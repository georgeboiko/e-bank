# E‑Bank Frontend

Кабинет клиента на React и TypeScript. Главная показывает счета, доступный остаток и пять последних переводов и пополнений из Money.

## Локальный запуск

Нужны Node.js 20.19+ или 22.12+, а также запущенные Nginx, Keycloak и Money из [backend](../backend/README.md).

```sh
npm ci
npm run dev
```

Открой [http://localhost:3000](http://localhost:3000) и войди пользователем с ролью `CLIENT`. Локально используется realm `ebank`, клиент `ebank-web` и callback `http://localhost:3000/auth/callback`. Запросы к `/api` Vite проксирует на `http://127.0.0.1:8088`.

Для другого окружения можно задать `VITE_KEYCLOAK_URL`, `VITE_KEYCLOAK_REALM`, `VITE_KEYCLOAK_CLIENT_ID` и `VITE_KEYCLOAK_REDIRECT_URI`. `API_PROXY_TARGET` меняет адрес шлюза при локальном запуске. При размещении сборки настрой на веб-сервере маршруты `/api` к бэкенду и callback к `index.html`.

`npm run build` проверяет типы и собирает приложение в `dist`.
