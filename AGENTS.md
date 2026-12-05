# Repository Guidelines

## Project Structure & Module Organization

`server.js` starts the Express application and mounts API routes from `routes/`. Business logic is split into focused modules in `lib/` (orders, inventory, pricing, tax, ledger, reports, and invoices). The browser interface lives in `public/`, with HTML at its root and CSS/JavaScript under `public/css/` and `public/js/`. `config.js` holds shop, tax, and inventory settings. `data/db.json` is the local JSON database; `docs/architecture.svg` contains the architecture diagram.

## Build, Test, and Development Commands

- `npm start` runs the server with Node.js at `http://localhost:3000` (or the port set by `PORT`).
- `node server.js` starts the same app directly.
- `npm test` is currently a placeholder that exits with an error because no test suite is configured. Do not treat it as a passing validation command.

Install dependencies with `npm install` when setting up a fresh checkout. There is no separate build step or configured formatter/linter.

## Coding Style & Naming Conventions

Follow the existing CommonJS JavaScript style: two-space indentation, single-quoted strings, semicolons, and `var` declarations. Use descriptive camelCase names for functions and variables, and keep route handlers in the matching `routes/<resource>.js` file. Put reusable domain logic in `lib/` rather than duplicating it across endpoints. Keep the established callback/function style consistent with nearby code.

## Testing Guidelines

No test framework or test files are currently present. For changes, manually exercise the affected API or browser flow locally and check relevant edge cases. If adding tests, establish a test framework and add a runnable script before relying on automated coverage; name test files clearly, such as `orders.test.js`.

## Commit & Pull Request Guidelines

Git history is unavailable in this checkout, so no repository-specific commit convention can be confirmed. Use a short imperative commit subject, for example `Fix stock reservation on order update`. Pull requests should describe the behavior changed, note manual checks performed, link related issues when available, and include screenshots for visible UI changes.

## Data & Configuration Notes

Local records are stored in `data/db.json`; `lib/store.js` writes this file directly. Avoid committing real customer or business data. Keep machine-specific secrets and settings out of source control; use environment variables for runtime values such as `PORT`.
