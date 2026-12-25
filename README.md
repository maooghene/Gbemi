# Gbèmí

Interstate ride-sharing for Nigeria.

| Folder | What it is |
| --- | --- |
| `apps/api` | Express API. All business rules live here |
| `apps/web` | Website (React + Vite) |
| `apps/mobile` | Android app (React Native + Expo) |
| `packages/database` | Prisma schema and migrations. Only the API imports it |
| `packages/validation` | Zod schemas and shared types |
| `packages/api-client` | API calls shared by web and mobile |

## First run

You need Node 22 or newer.

```bash
npm install
cp .env.example .env      # then fill in JWT_SECRET and OTP_SECRET
npm i -g neon@latest
neon login
neon init -y --org-id org-still-queen-45284508 --project-id proud-thunder-79241579 --branch production --services postgres
neon deploy               # adds DATABASE_URL and DATABASE_URL_UNPOOLED to .env
npm run build
npm run db:deploy         # creates the tables
npm run db:check
npm run dev               # API on :4000, website on :5173
```

In a second terminal, for the phone app:

```bash
cp apps/mobile/.env.example apps/mobile/.env   # set your laptop's Wi-Fi address
npm run dev:mobile                             # scan the QR code with Expo Go
```

Sign up, then copy the two codes from the API terminal (`[DEV] ... OTP`). Nothing is really sent yet.

Make yourself an admin after signing up:

```bash
npm run grant-role -- you@example.com PLATFORM_ADMIN
```

## Changing the database

Edit `packages/database/prisma/schema.prisma`, then `npm run db:migrate` and `npm run db:generate`.

## Tests

Set `TEST_DATABASE_URL` to a separate database with `test` in its name (the tests delete all users), apply the migrations to it, then run `npm test`.
