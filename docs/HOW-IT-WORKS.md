# How Taarak Rewards works

**The phone shows a code. The till scans it. The server decides.**

Only the server can change points. It checks every sale.

[Try the app](https://taarakmobile.vercel.app) · [Open the till](https://taarak-front.vercel.app)

The shop is fictional, and all data is made up.

## The three parts

| Part | Its job |
|---|---|
| [App](https://github.com/bluVshal/taarak_mobile) | Shows the customer's card and points |
| [Till](https://github.com/bluVshal/taarak_front) | Scans the card and sends the sale |
| Server (this project) | Checks the sale and changes the points |

## From scan to points

```mermaid
flowchart TD
    A[Customer shows a code] --> B[Cashier scans it and enters the sale]
    B --> C[Till sends the sale with its own id]
    C --> D[Server locks this customer's points]
    D --> E{Is this sale already saved?}
    E -- Yes --> F[Send back the first result]
    E -- No --> G{Are points being used?}
    G -- No --> J[Save the sale and the new points]
    G -- Yes --> H{Was a fresh QR code scanned?}
    H -- Yes --> J
    H -- No --> I[Refuse the sale]
    J --> K[App shows the new points]
```

The server also checks the amount and the number of points. If anything is wrong, it saves nothing.

## The two codes

| | Barcode | QR code |
|---|---|---|
| Earns points | Yes | Yes |
| Uses points | No | Yes |
| Changes | Never | Every 30 seconds |
| Works without internet | Yes | No |

Someone with a photo of the barcode cannot use the customer's points.

### The barcode

The barcode holds a 13-digit card number. The last digit is worked out from the others, so most typing mistakes are caught.

### The QR code

The QR code holds four things:

1. a label
2. the card number
3. the time period
4. a signature

Only the server can make the signature. A changed code has the wrong signature, so it is refused.

A code is accepted during its own 30 seconds and the next 30.

The cashier also needs time to type the amount. After the scan, the server gives the till a **pass** that lasts 10 minutes. The pass works only:

- for that customer
- at that till
- until that QR code has been used for points

## A real example

Kavita has **1,472 points** to spend and is at Silver level.

### 1. A sale of Rs 40,000

| | Result |
|---|---|
| Points earned | 400 |
| New balance | 1,872 |
| New level | Gold |

The till then sent **exactly the same sale again**. The server sent back the first result, and the balance stayed at 1,872.

### 2. A sale of Rs 1,000, using 200 points

| | Result |
|---|---|
| Discount | Rs 100 |
| To pay | Rs 900 |
| Points earned | 11 |
| New balance | 1,683 |

Gold earns 1.25 points for each Rs 100. Rs 900 gives 11.25, rounded down to 11.

So the balance is 1,872 − 200 + 11 = 1,683.

### 3. Two tries that were refused

| Try | Server's answer |
|---|---|
| Use the same QR code for points again | "That QR code was already used for points." |
| Use points without a QR code | "To use points, scan the QR code." |

## Why it works this way

**Why does each sale have an id?** The cashier may click twice, or the internet may stop before the till hears back. The id tells the server it is the same sale. It is saved once.

**Why lock the customer's points?** Two shops may serve the same customer at once. Without the lock, one sale could erase the other's points. With it, the second sale waits for the first.

**Why check the id after locking?** The same sale may arrive twice at once. The second copy waits, then sees that the first is already saved.

**Why are there two point totals?** One is the points to spend. The other is all points ever earned, which sets the level. Using points never lowers a level.

**Why does the app check every 5 seconds?** Phone notifications can be late or turned off. The card screen still shows the new points.

## What the cashier sees

The till screen shows:

- first name and first letter of the last name
- last four digits of the card
- points and level

It never receives the customer's email or phone number.

## Notifications

| Message | When |
|---|---|
| Points | After each sale |
| New level | After reaching it |
| Special offer | The day it starts |
| Indian festival | Three days before |

Offers and festivals are checked once a day, at about 08:00 in Mauritius. Customers can turn off these two kinds.

Every message is first saved in the app. If the phone notification fails, the message is still there.

## Reading codes with a camera

The first code reader missed 5 of 9 realistic pictures. The new one read all 9.

It looks at each camera picture in a different way: full size, smaller, or turned a little. This helps with blurred or tilted codes.

These pictures were made by a computer. Scanning was then tested with a real camera and phone.

## What was tested

| Test | Result |
|---|---|
| Same sale sent 8 times at once | Saved once |
| Two tills, same customer, same moment | Both sales counted |
| Connection lost, then tried again | Saved once |
| Changed or old QR code | Refused |
| QR pass at another till | Refused |
| QR pass for another customer | Refused |
| Same QR code for points at two tills | Refused |
| Barcode without internet, on a real phone | Still shows |

`npm test` runs 15 tests of the card codes, points and dates. The tests in the table need running servers or a phone, and are not in this project.

## Where the code is

| File | What it does |
|---|---|
| `src/lib/till.js` | Finds customers and saves sales |
| `src/lib/loyalty.js` | Points and levels |
| `src/lib/card.js` | Card numbers and QR codes |
| `src/lib/auth.js` | Demo logins and the 10-minute pass |
| `src/lib/push.js` | Phone notifications |
| `src/lib/announcements.js` | Daily offers and festivals |
| `src/lib/members.js` | Customer details and messages |
| `src/app.js` | All the server's web addresses |
| `db/schema.sql` | Database tables |

## How to change it

**Change the points or levels:** edit `src/lib/loyalty.js`. The till has a copy for its preview, in `Till.jsx`, so change both. The server always makes the final decision.

**Add a festival year:** add the dates to `FESTIVALS` in `src/lib/seed.js`. They appear after the next nightly reset. The list now covers 2027.

**Add a shop:** add it to `BRANCHES` in `src/lib/seed.js`. Add its picture to the till and the app, then build the app again.

## Known limits

- Anyone can open a demo till. A real shop needs staff logins.
- Anyone with a photo of a barcode can earn points for that customer, but not use them.
- A QR code could be used by someone else if copied and scanned within its short life.
- If the till page is reloaded during an unfinished sale, its id is lost. The cashier must check the recent sales first.
- The app was tested on Android and in a browser, but not on an iPhone.
- A USB scanner was not tested with a real device.
