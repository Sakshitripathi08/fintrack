# FinTrack

A full-stack expense and budget tracker built with React, Express, PostgreSQL, and Redis. Track spending, set monthly budgets, and review category-level analytics in one dashboard.

## Features

- JWT authentication with `user`, `manager`, and `admin` roles. Public registration always creates a `user`; elevated roles must be provisioned by an administrator.
- Record income and expenses, assign categories, and create monthly category budgets.
- Monthly dashboard totals and category breakdown, cached in Redis and invalidated when financial records change.
- PostgreSQL schema with indexes for user-, date-, and category-scoped queries.
- Jest/Supertest API tests and a GitHub Actions test workflow.

## Run locally

Requirements: Node.js 20+, Docker with Compose, and npm.

1. Copy `.env.example` to `.env` and set a strong, unique `JWT_SECRET`.
2. Start PostgreSQL and Redis: `docker compose up -d`.
3. Install dependencies: `npm install`.
4. Create the database tables: `npm run db:migrate`.
5. Start the API and web app: `npm run dev`.

The web app is at <http://localhost:5173> and the API is at <http://localhost:4000>. Register an account in the UI to begin. API endpoints are under `/api`; send the returned bearer token as `Authorization: Bearer <token>`.

## API

- `POST /api/auth/register` — create an account (`name`, `email`, `password`)
- `POST /api/auth/login` — authenticate (`email`, `password`)
- `GET /api/transactions` / `POST /api/transactions` — list or record transactions
- `GET /api/budgets` / `POST /api/budgets` — list or set monthly category budgets
- `GET /api/analytics/monthly?month=YYYY-MM` — totals and category breakdown

All financial records are scoped to the authenticated user. Admins can read the basic health endpoint; regular accounts cannot create elevated roles through public registration.

## Tests

Run `npm test` from the repository root. API tests mock the database and cache adapters, so PostgreSQL and Redis are not required for the test suite.

## Deployment

The included Actions workflow runs tests for pushes and pull requests. A production deployment job needs a selected hosting provider and deployment credentials; no provider or secrets are assumed by this starter project.
