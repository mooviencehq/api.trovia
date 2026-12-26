# Trovia Backend

NestJS + TypeScript backend for Trovia, covering the full feature set of the frontend:
location-based matching, dual worker/employer profiles, jobs, applications, messaging, reviews, payments, storage, trust & safety, notifications and admin.

## Stack
- NestJS 11
- PostgreSQL (TypeORM)
- JWT authentication (access + refresh tokens) with OTP verification
- Paystack payments
- Cloudinary media storage
- Socket.io real-time messaging
- Swagger / OpenAPI docs

## Setup
```bash
cd backend
pnpm install
cp .env.example .env
# fill DATABASE_URL and service keys
pnpm seed:locations
pnpm seed:categories
pnpm admin:create --email admin@trovia.com --password 'Password123!'
pnpm start:dev
```

## Environment
See `.env.example`. Required values include:
- `DATABASE_URL` (PostgreSQL)
- `JWT_SECRET`, `JWT_REFRESH_SECRET`
- `PAYSTACK_SECRET_KEY`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

## Docs
- Health: `GET /api/health`
- Swagger: `http://localhost:4000/api/docs`

## Demo accounts (after seed)
- Worker: `chinedu@example.com` / `Password123!`
- Client: `tunde@example.com` / `Password123!`
- Admin: `admin@trovia.com` / `Password123!`

## Main modules
`auth`, `users`, `locations`, `categories`, `jobs`, `applications`, `matching`, `messages`, `reviews`, `payments`, `storage`, `notifications`, `trust`, `admin`, `external-jobs`.
