# Yollar · Dispeçer hesabatı — Wialon App

Dispatcher report for Yollar as a Wialon App: static files only, no server of its own. It opens from the Wialon **Apps** menu
and works with the session of the user who opened it.

## Install in Wialon

1. Put the folder contents on any HTTPS static host (for example the client's web server next to Wialon Local).
   Files: `index.html`, `wialon-data.js`, `xlsx.js`, `fonts.css`, `fonts/`, `yollar-logo.png`, `hero-map.jpg`, `icon.png`, `favicon.png`, `favicon.ico`.
   App icon (256×256): `icon.png`.
2. Wialon CMS / Management → **Apps** → New:
   - URL: `https://<host>/<folder>/index.html`
   - Wialon adds `baseUrl`, `sid` (or `authHash`), `user`, `lang` to the URL; the app needs `baseUrl` and `sid` or `authHash`.
   - Give the app to the client's account / users.
3. The Wialon SDK is loaded from the same Wialon server: `<baseUrl>/wsdk/script/wialon.js`.

## What it shows (columns from the client's gps.xlsx)

- **Anlıq vəziyyət**: plate, area (nearest district centre), direction (↑ leaving Baku, ↓ coming to Baku, P stopped — change of
  straight-line distance to Baku over the last 15 min), month km, status, stop duration (stops ≥ 24 h shown with days),
  long-stop note (threshold editable, default 2 h), speed, day km, last signal. Rows red for a long stop, grey when offline.
  **Dövr km**: km for yesterday, the day before, or chosen dates (one Wialon report; messages without a report resource),
  column and total next to day km, also in Excel.
  Filters, sorting, Excel export of the filtered view. Refreshed every 30 s.
- **Dövr yekunu**: per-unit km, movement hours, stop hours, long stops (count, same threshold), offline hours, from one
  Wialon report over the chosen dates. Offline hours need a "connection problems" group table on the server; without it the
  column shows "—". Excel export.

## Month km and what is written to Wialon

- Closed days are counted once and kept as one sum per unit "from the 1st to the end of day N" (today is never stored).
- First open of the day: a Wialon report (unsaved template, nothing saved) counts only the days after N for all units, then the
  sum is written to a custom field of the client's resource: `yollar_km_YYYY-MM`
  (value `{"unitId":[km,N],…}`; a long value continues in `yollar_km_YYYY-MM.1`, `.2`, …). Every dispatcher reads the same field.
- Today's km is counted again on every pass (report for today, every 5 min).
- Month fields older than the account's message storage period are removed; with unlimited storage nothing is removed.
- This custom field is the only thing the app writes in Wialon.
- Needs: the user sees the client's resource with rights to run reports and to edit its custom fields.
- Without a usable resource: km is counted from unit messages, and the month sums are kept in this browser (localStorage).

## Files

- `index.html` — page and UI
- `wialon-data.js` — session, units, statuses, direction, stops, mileage, period report, storage
- `xlsx.js` — Excel (.xlsx) export in the browser
