# Taarak Rewards: API

This is the server for a shop loyalty card. It keeps the members, their points and their purchases.

**The shop is fictional.** All members and sales are made up, and everything resets every night.

## Try it

- [Open the app](https://taarakmobile.vercel.app) (the customer)
- [Open the till](https://taarak-front.vercel.app) (the cashier)

## The three parts

| Part | What it does |
|---|---|
| **API** (this repo) | Stores everything and checks the rules |
| [Till](https://github.com/bluVshal/taarak_front) | Where the cashier scans a card and enters a sale |
| [App](https://github.com/bluVshal/taarak_mobile) | Where the customer sees their card and points |

## What happens in a sale

1. The customer shows a code on their phone.
2. The cashier scans it and enters the amount.
3. The API works out the points and saves the sale.
4. The app shows the new points.

**[Read the full guide](docs/HOW-IT-WORKS.md)**, with a diagram and a real example.

## Problems it solves

### Points are never added twice

A cashier may click twice, or lose the connection and try again. Each sale has its own id, so the API saves it only once.

In a test, the same sale was sent 8 times at once. It was counted once.

### Two tills can serve the same member at once

The database makes the second sale wait for the first. Both are counted.

### A photo of a barcode cannot spend points

| Code | Earn points | Spend points |
|---|---|---|
| Barcode | Yes | No |
| QR code | Yes | Yes, once |

The QR code changes every 30 seconds. After a scan, the cashier has 10 minutes to finish the sale.

### A wrong card number is caught

The last digit of each card number checks the others, like on a bank card.

## Points rules

- Spend Rs 100 to earn 1 point.
- Use 100 points to get Rs 50 off.

| Level | Total points earned | Points earned per Rs 100 |
|---|---|---|
| Silver | 0 | 1 |
| Gold | 2,000 | 1.25 |
| Platinum | 5,000 | 1.5 |

Each sale's points are rounded down. Spending points never lowers a member's level.

## Notifications

Members get a message after a sale, when they reach a new level, when a sale starts, and three days before an Indian festival. They can turn off sale and festival messages.

Festival dates change every year, so they are stored in a list. The list covers 2027.

## Built with

Node.js 22, Express 5, PostgreSQL and Vercel. Notifications go through Expo.

## Run it on your computer

You need Node.js 22 and PostgreSQL.

```sh
createdb -U postgres taarak
cp .env.example .env
npm install
```

Fill in `.env`, then run:

```sh
npm run db:reset
npm run dev
```

The API starts at http://localhost:4100.

**`npm run db:reset` deletes all the data** and puts the demo data back.

### Settings

| Name | What it is for |
|---|---|
| `DATABASE_URL` | Connects to the database |
| `JWT_SECRET` | Signs the demo logins |
| `CARD_SECRET` | Signs the QR codes |
| `CLIENT_URLS` | Websites allowed to use the API, separated by commas |
| `ASSETS_URL` | Where the shop pictures are |
| `CRON_SECRET` | Protects the daily jobs |
| `PORT` | 4100 if not set |

## Tests

```sh
npm test
```

There are 15 tests, for the card codes, points rules and dates.

The tests with many sales at once need a running API and are not in this repo.

## API routes

| Method | Route | Who can use it |
|---|---|---|
| GET | `/api/health` | Anyone |
| GET | `/api/branches` | Anyone |
| GET | `/api/branches/:slug` | Anyone |
| GET | `/api/offers` | Anyone |
| GET | `/api/festivals` | Anyone |
| POST | `/api/auth/demo` | Anyone |
| GET | `/api/me` | Member |
| GET | `/api/me/card` | Member |
| GET | `/api/me/transactions` | Member |
| PATCH | `/api/me/preferences` | Member |
| GET | `/api/me/notifications` | Member |
| POST | `/api/me/notifications/read` | Member |
| POST | `/api/me/push-token` | Member |
| POST | `/api/me/test-notification` | Member |
| GET | `/api/till/me` | Cashier |
| POST | `/api/till/lookup` | Cashier |
| POST | `/api/till/sales` | Cashier |
| GET | `/api/till/sales` | Cashier |
| GET | `/api/cron/reset` | Daily job |
| GET | `/api/cron/announcements` | Daily job |

## Limits of the demo

- Anyone can open a demo till. A real shop would need staff accounts.
- Anyone with a photo of a barcode could earn points for that member, but not spend them.
