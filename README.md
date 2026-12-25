# Varient

JavaScript-only full-stack application scaffold with a React/Vite client and an Express API.

## Requirements

- Node.js 20.19 or newer
- npm 10 or newer

## Run locally

```sh
npm install
cp .env.example .env
npm run dev
```

The client runs at <http://localhost:5173> and the API at <http://localhost:4000>. The client proxies `/api` requests to the API. Check the API with `GET /api/health`.

## Scripts

- `npm run dev`: start both applications
- `npm run dev:client`: start only the Vite client
- `npm run dev:server`: start only the Express API
- `npm run build`: build the client for production
- `npm start`: start the API
