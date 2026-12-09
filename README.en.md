# Tu Cartera Lite

[Español](README.md) · **English**

A free investment tracker for people who invest from Argentina: US stocks, CEDEARs, local shares
and Australian stocks, valued in dollars and pesos with the MEP dollar rate.

**Open the app:** https://tamrielwanderer.github.io/seguimiento-inversiones/

It runs in the browser, needs no account, works in Spanish and English, and has a dark and a
light mode.

## What it does

- **Portfolio.** Record each purchase with its date and it shows cost, current value and result in
  dollars and in pesos, using the MEP rate of the purchase date. Supports sales (oldest purchases
  sold first), fees, several portfolios, and other assets such as bonds, funds or cash. Bonds,
  bills and corporate bonds with a BYMA symbol are valued automatically.
- **Real performance.** The annual return (IRR), which takes into account when you made each
  purchase, and the result in pesos compared with inflation.
- **Performance chart.** Your portfolio over time, compared with putting the same money on the same
  dates into the S&P 500.
- **Allocation.** How the portfolio is split by holding, sector and country, with a warning when it
  is concentrated. You can set a target percentage per holding and see how much to buy or sell to
  get there, or how to split new money without selling.
- **Watchlist.** A heat map and price table for the tickers you follow, with today's change and
  the change over 3 months, 1 year and 5 years. With price alerts shown when you open the page.
- **Dividends.** Dividends collected so far (estimated, or the net amount you enter), expected
  income for the next year, yield on cost, and upcoming ex-dates and payment dates, which can be
  exported to a calendar (`.ics`).
- **Yearly summary for taxes.** Per year: result of sales, dividends and holdings on 31 December,
  with an Excel download. It is a starting point for your accountant, not tax advice.
- **Market and dollar.** MEP, CCL, official and blue dollar rates, main indices, and a CEDEAR table
  with ratios and the implied dollar rate of each one.
- **Deposit calculator.** Fixed-term deposits (plazo fijo, with optional renewals) and certificates
  of deposit: amount, rate and term in, interest and effective rates out. It then shows what the
  deposit really earns against inflation, the dollar, other banks' rates and US Treasuries.
- **News.** Recent headlines for the companies on your list.
- **Import and backup.** Import purchases from Excel or CSV, or the holdings statement your bank
  exports (tested with Santander). Export everything to Excel, download a backup file, or move the
  portfolio to another device with an encrypted QR code.
- **On your phone.** Can be added to the home screen and opens offline with the last prices it
  downloaded.

## Data and privacy

- Prices update about every 30 minutes while markets are open, with a delay of roughly 15 minutes.
  Sources: Yahoo Finance, DolarApi, ArgentinaDatos (which republishes INDEC and BCRA figures) and
  BYMA Open Data (bonds, bills and corporate bonds, about 20 minutes delayed; if BYMA does not
  answer, data912 is used as a backup).
- Your portfolio is stored only in your browser. There are no accounts, no server and no cookies.
- Nothing here is investment advice.

## For developers

Built with React, TypeScript and Vite; published with GitHub Pages and updated by GitHub Actions.
Setup, data pipeline and how to add tickers or languages are in [`LEEME.md`](LEEME.md) (Spanish).
To report a security problem, see [`SECURITY.md`](SECURITY.md).

## License

[MIT](LICENSE). Market data and news belong to their sources.
