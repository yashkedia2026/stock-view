# Refresh prices in Windows Excel

StockView-Refresh.xlsx is a blank matcher with a Feed worksheet and setup instructions. The Power Query code is plain text on Setup and in StockView.pq. Install it once in Excel after enabling the server. StockView-Matcher.xlsx is the original offline template for manual imports.

## 1. Enable a pilot on the server

The new route is disabled by default. Before enabling it, check that Eureka permits this office use, confirm the allowed request rate and follow office policy on workbook transfers and web connections. Keep the completed workbook on the office computer.

1. Deploy this version of StockView to the approved HTTPS host. Keep the existing server-only XTS and Supabase settings. Rotate any previously exposed XTS credentials before going live.
2. Set STOCK_VIEW_EXCEL_SYMBOLS to RELIANCE,TCS,INFY for a small pilot. Set STOCK_VIEW_EXCEL_PASSWORD to a separate randomly generated password of at least 32 characters, such as the output of openssl rand -hex 32. Keep it out of Git, the query, URLs and the workbook. Use a secure channel to provision it to the authorized operator. Redeploy after changing environment variables.
3. Use only the intended HTTPS host. The supplied query targets https://stock-view-blue.vercel.app/api/excel. Adjust Endpoint before connecting if the deployment address is different. The dedicated Basic login only grants access to this configured price feed. Remove the password setting and redeploy to disable it.
4. Test the pilot by checking the returned ISINs, prices and IST timestamps against the broker terminal. A 404 can mean the route is disabled or absent. A 401 means Excel needs its dedicated credentials. A 503 means the feed could not fetch prices. Inspect the configuration, broker availability and rate limit before retrying.

## 2. Set up Excel once

1. On the office laptop open a copy of StockView-Refresh.xlsx. If migrating from the manual template, copy the original ID and company name as values into Match!A5:B1306 and any existing approvals into Verified!A5:C1306. Keep the formula columns intact.
2. In Excel for Windows choose Data → Get Data → From Other Sources → Blank Query → Advanced Editor. Replace the editor contents with StockView.pq and choose Done.
3. When prompted choose Basic for the exact /api/excel address. Use username stockview and the separate Excel password. Leave the broker key and Supabase credentials on the server. Avoid applying these credentials to the entire domain.
4. Select Home → Close & Load To → Table → Existing worksheet. Load at Feed!$A$1. Keep the four columns in order, with headers in row 1: ISIN, last price, quote time in IST and change percent. Keep Feed reserved for this query. Save the workbook.
5. Select Data → Refresh All. Wait for Queries & Connections to finish. Check the prices in Match column D and the individual quote times in column I. On Feed, change percent displays with a plus or minus sign; positive changes are shaded green and negative changes red. Check the Review filter before relying on a result. A failed refresh can leave the previous table visible. A successful refresh can also contain old quotes for illiquid securities or closed markets.

## 3. Update an existing workbook

Save a copy first. In Data → Queries & Connections, right-click the query that loads Feed and select Edit. In Home → Advanced Editor, replace the code with StockView.pq (also in Setup!A9:A40 of the updated template). Keep your existing approved Endpoint if it differs. Use Close & Load and save. Keep just one price query loading the Feed table. Creating another query can cause a second download.

The new query declares the column types locally, handles zero-row requests without calling the server, and limits preview reads. It allows Power Query to reuse responses during evaluation. Excel can still evaluate a query multiple times. For a timing check, close the editor, right-click the Feed table and choose Refresh once. Compare with Refresh All after the first refresh finishes. Check the quote times in Match column I. To count the rows returned, use =COUNTA(Feed!A:A)-1 in an unused cell outside Feed. Missing quotes can make this lower than the number requested.

The supplied refresh template includes signed percentage formatting and green/red conditional formatting on the change-percent column. In an existing workbook, select the change-percent cells and add two conditional-formatting rules: cell value greater than `0` with a green fill, and less than `0` with a red fill. Use a number format such as `+0.00%;-0.00%;0.00%` so the sign remains visible without color.

## 4. Expand only after testing

The query sends page cursors only. There is no reference to any Excel cell, workbook, company name or watchlist. The server selects the entire configured feed. Every authorized Excel client can read the whole selected feed. To avoid sharing an office list, use an approved independent universe on the server. ALL_EQ selects all eligible NSECM EQ instruments from the broker master up to 5,000 rows. BSE and non-EQ series are excluded. Instruments without a unique usable ISIN or quote are skipped. No missing price is replaced with zero.

Each Excel page requests up to 50 instruments in one XTS call. During a sequential refresh, the server waits at least 1.1 seconds from the start of a successful quote request before returning its page. A feed of 1,302 instruments takes 27 calls and about 30 seconds plus Excel, hosting and network overhead. ALL_EQ can include more instruments than your workbook. The server reuses a page for five seconds to cover repeated requests. This pacing applies to one refresh at a time. Other clients and the website can add traffic. Verify account limits and usage rights before expanding coverage. Check the quote time on each row because instruments can update at different times.

The server reads the equity master ISIN from the documented sixteenth field. Check the actual Eureka response and IST convention during the pilot. The workbook directory is a static NSE listing snapshot. Verify listings and manually approved ISINs when the list changes.

[Microsoft Power Query setup](https://support.microsoft.com/en-us/excel/create-load-or-edit-a-query-in-excel-power-query) · [Excel refresh options](https://support.microsoft.com/en-us/excel/refresh-an-external-data-connection-in-excel) · [XTS master format](https://developers.symphonyfintech.in/doc/interactive/marketdata-api-v3.html)
