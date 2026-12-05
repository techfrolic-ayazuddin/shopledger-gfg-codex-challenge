# ShopLedger

ShopLedger is a shop management application built with Node.js and Express. It helps a shop record sales, print GST invoices, manage product stock, and track customer credit and payments.

## Features

### Invoice and GST management

Orders and printable invoices use the shared pricing calculation. GST is resolved from each item's HSN code, with a configured fallback rate. Coupon discounts are applied across order items before GST is calculated, and percentage coupons respect their configured discount cap. The invoice also compares its total with the amount saved on the order and displays a notice if they differ.

### Order management

The app creates orders with item, payment, coupon, and total details. Order history is sorted newest first and supports search, status filters, and inclusive date range filters.

### Customer Khata

Khata tracks each customer's opening balance, billed amount, settled amount, and balance due. Payment settlements are stored as dated records, and monetary totals are rounded to two decimal places.

### Inventory management

The app checks sellable stock by subtracting reserved units from physical stock. Checkout rejects invalid stock quantities and orders that exceed availability, including duplicate product lines that exceed the total available quantity. Once an order passes validation, its quantity is deducted from physical stock.

### Order cancellation

Cancelling an order restores its item quantities to physical stock. For an order billed to a registered Khata account, cancellation also reverses the order's billed amount. A cancelled order cannot be cancelled a second time.

## Build with Codex - Project Work

The project work for the GeeksforGeeks Build with Codex challenge covered three tickets. Each ticket has regression tests in the `test/` directory. Independent final QA approval is still pending.

### Ticket 1 - Invoice & GST Mismatch

Fixed invoice totals so they use the checkout pricing calculation, apply the item's GST slab, and respect coupon discount rules and caps.

### Ticket 2 - Order History & Khata

Fixed newest-first order sorting and date range filtering. Corrected settlement amount handling so numeric form values update customer totals and settlement records consistently.

### Ticket 3 - Stock & Cancellation

Fixed last-unit sales and stock validation, including duplicate product quantities. Added cancellation behavior that restores stock and reverses the applicable Khata debit.

## Technologies

- Node.js and JavaScript (CommonJS)
- Express.js and body-parser
- HTML, CSS, and browser-side JavaScript
- Local JSON data storage in `data/db.json`
- Node.js built-in test runner (`node:test`)

## Project structure

- `lib/` contains business logic for orders, pricing, tax, invoices, inventory, dates, Khata, reports, and JSON storage.
- `routes/` contains the Express API routes for orders, products, customers, and reports.
- `public/` contains the browser interface, styles, and client-side JavaScript. Express serves this folder as static files.
- `data/` contains the local JSON database.
- `test/` contains the regression tests.
- `config.js` contains the port, shop settings, GST slabs, inventory settings, and coupon rules.

## Setup

Clone the repository and install its dependencies:

```sh
git clone https://github.com/techfrolic-ayazuddin/shopledger-gfg-codex-challenge.git
cd shopledger-gfg-codex-challenge
npm install
```

Start the app:

```sh
npm start
```

By default, the server listens on port `3000`. Open [http://localhost:3000](http://localhost:3000) in your browser. The port can be changed with the `PORT` environment variable.

### Admin environment configuration

The database export endpoint, `GET /api/admin/export`, requires `ADMIN_API_KEY` in the server's environment. There is no default key. If the variable is missing, empty, or contains only whitespace, export requests return HTTP 403.

Set your own secret before starting the app. For example, in PowerShell:

```powershell
$env:ADMIN_API_KEY = 'replace_with_your_own_secret'
npm start
```

Use a strong, unique secret instead of the example value. Authorized export requests supply the same key through the existing `key` query parameter. Missing or incorrect credentials return HTTP 403.

`.env.example` documents the required variable. The app does not load `.env` files automatically; set the environment variable in your shell or deployment environment. Keep actual secrets out of Git. Local `.env` files are ignored, while `.env.example` can be tracked.

## Running tests

Run the regression suite with Node's built-in test runner:

```sh
node --test
```

The tests cover invoice calculations, order date handling, Khata settlements, inventory validation, checkout, order cancellation, and admin export authentication.
