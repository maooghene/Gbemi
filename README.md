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

You need Node 22 or newer and a free [Neon](https://neon.com) database.

```bash
npm install
cp .env.example .env      # then fill it in
npm run db:generate
npm run db:deploy         # creates the tables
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
