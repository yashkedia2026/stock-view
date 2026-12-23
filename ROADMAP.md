# StockView feature roadmap

Reviewed against the local workspace on 23 December 2026. A checked item means the feature exists in local code. Production availability has not been checked. An empty box means the feature or verification step remains open.

**Where to resume** — R1–R6 and the local S1–S5 workspace changes are implemented. Continue S6 with V1, V3 and V5 before rollout. Verify broker coverage under O2.6. See the [live Straddle workspace plan](work/straddle-workspace-plan.md) for the acceptance checklist.

## Live Straddle workspace · 23 December 2026

- [x] **S1** Direct chart search, keyboard navigation, favourites, recents, optional watchlist and linked or independent instruments.
- [x] **S2** Active pair and reference target 3 seconds through an authenticated, separately cached quote batch. Forming candles use matched observations. Confirmed minutes refresh every 60 seconds. Live alerts pause on stale legs, replay and hidden tabs. The provisional limits are 15 seconds of age, 6 seconds of leg skew and 2 seconds of clock lead. Verify them with Eureka.
- [x] **S3** Desktop Chart + Table, Chart only and Table only. Mobile Chart, Chain and Insights tabs. ATM ±5 includes distinct selected, ATM, range minimum and OI markers. Visible neighbours target 5 seconds and OI 30 seconds. Replay shows the selected pair only.
- [x] **S4** Live summary, simultaneous studies, 1/3/5/15/30 minute charts, custom decay baseline, strangle offsets, foreground levels and spike rules with second-level history. Live rules and sampled events stay in this browser. Window alerts need uninterrupted samples. Historical comparison still depends on available paired closes.
- [x] **S5** Collapsible quick switch with up to six visible inactive symbols at 30 seconds. The regular watchlist retains its 10-second target. Compare a saved pair in a second panel with optional stacking and linked cursor/zoom. Four panels remain gated on measured traffic.
- [x] **S6 · Local checks** — 119 Node tests passed, TypeScript and the webpack production build passed, and git diff whitespace checks passed. Mocked Chrome checks covered keyboard selection from an empty watchlist, linked and independent views, overlay panes, a chart baseline, strike locking, missing quotes, repeated polling, one crossing, delayed PE, replay and Latest. No page overflow at 320, 390, 768, 1024 or 1440 px.
- [ ] **S6 · Release checks** — Measure actual quote ages, throttling, cache reuse and capacity under multiple viewers with the office application and Excel. Synthetic ATM can require an additional batch. Verify session renewal and close, real exchange coverage, cross-device restore, device and assistive technology behaviour. No live load test, push or deployment occurred.

## Workspace redesign · Agreed direction

Combine TradingView-style chart interactions with StraddleChart-style options workflows. Prioritise premium decay and spike detection. Retain both themes. The checks below record implementation. Live verification and deployment remain separate.

- [x] **R1 · Selection and contracts** — Use one searchable selector across Price Chart, OI, Straddle and Watchlist. Discover eligible indices, F&O stocks and commodities from the broker directory. Show exchange, expiry and underlying reference. Verify contract mapping, sessions and multipliers under O2.6. For a new straddle, resolve the nearest eligible ATM pair once and lock both strikes. If the reference price is unavailable, offer manual selection. Opening an explicit or saved pair preserves its strikes and expiry. Only an explicitly dynamic pair follows ATM.
- [x] **R2 · Shared workspace** — Give Price Chart, OI, Straddle, Scanner, Search and Watchlist consistent controls, number formats and data timestamps. Keep the chart and primary actions visible without scrolling on mobile. Use a settings sheet on phones and a side panel on desktop. Show standard rising green and falling red by default. Offer buyer and seller perspectives for premium moves while preserving signed changes, CE/PE identity and readable non-colour cues.
- [x] **R3 · Straddle and OI** — Separate strategy from strike tracking. Show expiry, strike adjustment, lock state, timeframe, matched premium, leg contributions and change from a labelled baseline. Support touch zoom, crosshair and fullscreen. Show decay and short-window spikes together. Make expiry, range and change window the primary OI controls. Move advanced settings off the chart. Open the exact strike, expiry and replay minute from OI.
- [x] **R4 · Watchlist** — Save instruments, fixed pairs and dynamic ATM pairs as distinct entries. Show tracking mode, expiry and last matched time. Restore saved selections across devices and flag expired contracts without silently rolling them.
- [x] **R5 · Custom basket scanner** — Let users create, name and edit baskets of selected instruments. Keep basket membership independent of the watchlist. Monitor only selected baskets. Show pair, time, points, percentage change and leg contributions. Open the exact event pair and minute. Exclude stale legs, missing baselines and ATM switches. Measure broker traffic under V3 before expanding concurrent coverage.
- [x] **R6 · Historical decay** — Offer today versus the previous trading session, current versus previous expiry, multiple historical expiry days and average decay across prior expiries. Align by exchange session time and equivalent days to expiry where applicable. Show available dates, missing observations and sample counts. Disable unavailable comparisons with a reason. Verify expired-contract access under O5.1.

### Redesign checks · 23 December 2026

- Production build, TypeScript, Git whitespace checks and 101 Node tests passed. [Workspace tests](tests/trading-workspace.test.mjs) · [History tests](tests/decay-history.test.mjs)
- Chrome fixtures covered both themes, phone and desktop widths from 320 to 1440 px, fixed ATM after a spot move, explicit ATM tracking, pinning, fullscreen, saved pairs and seller colours after local reload, OI settings, basket editing and replay from a scanner event. Real cross-device account restoration is still open under V5.
- A read-only Eureka check used seven directory requests with the existing session. Paired options were found for six NSE indices, four BSE indices, 218 stock underlyings per exchange and 40 MCX entries. Sample chains had a reference and lot size. These counts are a directory snapshot. Live liquidity, exchange sessions, multiplier accuracy and full segment coverage remain open under O2.6.
- The [basket scanner](app/basket-scanner.tsx) checks the selected basket sequentially while visible. Opening a chart pauses the scan and retains the event list. The first scan locks the nearest eligible ATM pair for each instrument until reset. V3 remains open for broker capacity and sustained load.
- All four [decay comparisons](app/decay-history.tsx) passed with fixtures. Historical data uses available listed contracts and up to 36 observed fixed-pair sessions per user in this browser. Earlier expiries require stored observations until expired-contract access is verified. Missing minutes remain gaps.

## Earlier implementation and verification · 23 December 2026

- The production build, TypeScript check, 88 Node tests and Git whitespace check passed. Chrome tests with intercepted market data covered 84 + 76 = 160, interval selection, ATM pinning, mobile navigation, visible and fixed volume profiles, Fibonacci persistence and dragging, and comparison panels. These checks used fixtures. Nothing was deployed.
- **I2 / I3** — Added 16 studies, a timestamp picker and deviation bands for anchored VWAP, drawing tools, estimated volume profiles, benchmark comparison and foreground alerts. [Study tests](tests/indicators.test.mjs) · [Chart tests](tests/chart-tools.test.mjs). I2.6 still needs per-study reference checks and end-to-end template restoration. Ichimoku plots spans within loaded history. Volume Profile distributes candle volume over the candle range.
- **O1 / O2** — [Straddle](app/premium-view.tsx) uses [matched minute closes](lib/premium.ts), keeps gaps and splits ATM changes. Current contracts support session-date requests. Spot and synthetic ATM require an available spot series. Verify O1.6 across real ATM changes and O2.6 against each exchange before relying on coverage. [Pair tests](tests/premium.test.mjs)
- **O3** — The selected pair scanner supports custom windows and event replay. Price, indicator, volume and options alerts share local history. Foreground rules require the relevant view to be open. The [server monitor](work/monitoring.md) has separate fixed-pair configuration and remains disabled. No scheduler or webhook was activated. Verify rate limits and delivery first.
- **O4 / O5** — One or two panels support synchronized replay, spot, combined OI, premium, alternate dates and expiries. Saved pairs use the workspace. Verify cross-device restore and shared links beyond NSE indices. Four panels remain gated on traffic measurements. Expired contracts are outside the current directory. Events are manually sourced and stored per user in this browser. The 2026 NSE and MCX calendars have limited coverage. BSE, special sessions, settlement breaks and verified next-open times remain open.
- **OI** — Added two-expiry comparison, strike bounds, custom windows, a three-strike and futures timeline, OI change classification, max pain and model Greeks. Validate the buildup view against live price and OI changes. [OI tests](tests/option-chain.test.mjs)
- **V1–V5 / E1–E2** — Local index tests now cover missing data, duplicate sessions and archive boundaries. The NSE closing file request for 30 September 2025 failed over HTTP/2 and timed out on HTTP/1.1. Live totals, broker permissions and streaming, Excel refresh timing, account restoration and production behavior remain unverified. E3 stays parked.

Use the task IDs when planning work. Keep implementation, live verification and deployment separate. Update the checkbox and record the test or evidence when an item is completed.

## What already exists

- [x] **Workspace** — StockView sign-in, Supabase workspace storage, landing page, dark and light themes, desktop and mobile watchlists, instrument search, sorting, movement, exchange, type and sector filters.
- [x] **Price Chart** — Candlesticks from 1 minute to 1 year, range controls, focus mode and an adjustable watchlist. The browser polls quotes every 10 seconds while active.
- [x] **Open Interest** — Expiry and ATM range selection, call and put OI, OI changes by time window, option prices, PCR, spot and ATM markers, intraday replay, and quantity or lot labels. [Current OI view](app/open-interest-view.tsx)
- [x] **Indicators Phase 1** — 15 studies and six templates. [Indicator catalogue](lib/indicators.ts) · [Tests](tests/indicators.test.mjs)
  - Trend and momentum include EMA, SMA, Supertrend, RSI, MACD and ADX.
  - Volatility and volume include Bollinger Bands, ATR, VWAP and Volume with Moving Average.
  - Levels include Pivot Points, Central Pivot Range, previous day high/low/close, Opening Range Breakout and Fibonacci Retracement.
- [x] **Indicator controls** — Library search, favourites, saved templates, settings, visibility, pane controls, undo, redo and data window. [Library](app/indicators.tsx) · [Chart](app/chart.tsx)
- [x] **Index volume implementation** — NIFTY and BANKNIFTY constituent shares for the current session, NSE archive lookup for earlier sessions, intraday VWAP and optional near-month futures volume. Live verification remains open below. [Volume source](lib/index-feed.ts)

## Verification and market data

- [x] **XTS session recovery** — On 23 December the same cached token returned HTTP 200 for the index directory and HTTP 400 with `e-session-0006` (“Token/Authorization not found”) for NIFTY quotes. The morning audit and token validation now use a NIFTY quote. StockView recognizes this specific rejection and retries once after renewal. TypeScript and 92 tests passed. A concurrent mock confirmed one renewal for two failed requests. Live checks returned 11/11 watchlist prices and 909 NIFTY daily candles. Live renewal across the overnight reset and office coexistence still need verification under V3.

- [ ] **V1** Compare live NIFTY and BANKNIFTY totals, 1m and 5m bars, and a completed session with the source data. Align timezone, candle close, units and feed delay. Verify missing members leave gaps. The earlier network check timed out.
- [ ] **V2** Check historical volume across an index rebalance and a week/month boundary. Confirm NSE archive coverage, identify missing dates and document when only the 30-session fallback is available. Extend coverage to other indices only with verified rosters and totals.
- [ ] **V3** Confirm Eureka XTS request, subscription and connection limits, data permissions for multiple StockView users, and coexistence with Excel. Measure cold and cached chart loads, including a full OI range.
- [ ] **V4** Retest XTS streaming with a single coordinated session. If supported, add shared subscriptions, reconnect and stale-feed detection, with automatic polling backup. Record the actual sampling rate shown to users.
- [ ] **V5** Verify that saved watchlists, indicator settings and templates survive sign-out and a second-device sign-in. Check mobile, desktop and light/dark themes. Record the deployed revision separately when a release is authorised.

## Indicators after Phase 1

The exact earlier Phase 2 and later indicator lists were unavailable in the project. The groups below are **proposals for review**. They are separate from the five options phases.

### Indicators Phase 2 · Additional studies

- [x] **I2.1** Stochastic, Stochastic RSI, CCI, Williams %R and Rate of Change.
- [x] **I2.2** Ichimoku Cloud, Parabolic SAR, WMA and Hull Moving Average.
- [x] **I2.3** Donchian Channels and Keltner Channels.
- [x] **I2.4** On-Balance Volume, Money Flow Index, Chaikin Money Flow and relative volume. Show the volume source and handle incomplete inputs.
- [x] **I2.5** Anchored VWAP with a selectable start candle and configurable bands.
- [ ] **I2.6** For each new study, add editable inputs, style, visibility, template persistence, warm-up handling and reference-value tests.

### Indicators Phase 3 · Advanced chart tools

- [x] **I3.1** Fixed-range and visible-range Volume Profile with point of control and value area. Check available price-by-volume detail and label any approximation.
- [x] **I3.2** Manual chart drawings including trendlines, horizontal levels, rectangles, notes and draggable Fibonacci anchors. Save by user and instrument.
- [x] **I3.3** Relative strength against a chosen benchmark and side-by-side timeframe comparison. Reuse the layout controls in O4.
- [x] **I3.4** Indicator and level alerts through the shared alert system in O3.4.

## Options and trader tools

The five phases below follow the latest discussion. [Research notes, sources and worked acceptance cases](work/straddlechart-research.md)

### Options Phase 1 · Straddle chart

- [x] **O1.1** From an OI strike, open a fixed NIFTY or BANKNIFTY pair with the same expiry. Match call and put closes by minute and plot their sum. Verify 84 + 76 = 160 points. A stale or absent leg must leave a gap.
- [x] **O1.2** Add **Straddle** beside Open Interest in the top navigation. Reuse search, watchlist, theme and mobile controls. Offer expiry, days to expiry, strike, and 1m, 5m and 15m intervals.
- [x] **O1.3** Add **Follow ATM** and **Fixed strike**. Use the nearest eligible spot-based strike for each historical minute. Mark strike changes and allow pinning. Do not report a switch of contracts as a premium move or position P&L.
- [x] **O1.4** Show combined premium, CE and PE prices, optional spot overlay, paired OI and the last matched time in IST. Distinguish premium points, rupees per lot, quantities and lots.
- [x] **O1.5** Show open, high, low, change in points and percent, and each leg's contribution. Track premium decay for a fixed pair. Label the baseline and distinguish sampled extremes from tick highs and lows.
- [ ] **O1.6** Link Price Chart, Open Interest and Straddle. Preserve the underlying, expiry, strike and selected time where applicable. Verify that returning to a pinned pair keeps it fixed after an ATM change.

### Options Phase 2 · Strangles and overlays

- [x] **O2.1** Add Strangle mode with independently selectable call and put strikes for the same underlying and expiry.
- [x] **O2.2** Add individual leg volume and VWAP, then show CE VWAP + PE VWAP with the calculation explained.
- [x] **O2.3** Add combined OI over time and OI change on a separate scale. Show discontinuities when the pair changes.
- [x] **O2.4** Add India VIX, synthetic futures, traded futures comparison, CE minus PE and optional synthetic ATM selection. Label the reference used for ATM.
- [x] **O2.5** Add premium candlesticks from synchronized observations. Independent call and put highs may occur at different times. Preserve line mode where only closes are available.
- [ ] **O2.6** Expand to SENSEX, other supported indices, stock options and MCX after checking liquidity, permissions, market hours, contract multipliers and underlying mapping.

### Options Phase 3 · Scanner and alerts

- [x] **O3.1** Build a daily scanner for premium expansion and contraction. Offer 1m, 3m, 5m, 15m, 30m and 1h comparisons, preset and custom percentages, expiry, segment and watchlist filters.
- [x] **O3.2** Show timestamp, exchange, symbol, expiry, strike, baseline, current premium, change, range and both leg prices. Open the event's exact pair and minute. Exclude stale, zero-baseline and mismatched-strike comparisons.
- [x] **O3.3** Add premium crossings and spike alerts with multiple levels per chart, notes, enable/disable, rearm, sound test, mute, popups, browser notifications and a bell with history. Deduplicate repeated crossings.
- [x] **O3.4** Extend alerts to price, OI changes, RSI, moving average crossovers, pivots and abnormal volume.
- [ ] **O3.5** Add server monitoring and delivery for alerts when tabs are hidden or closed. Validate shared feed capacity, delivery delay and reconnect behaviour. Clearly identify foreground-only alerts until then.

### Options Phase 4 · Comparison and saved workspaces

- [ ] **O4.1** Add one, two and four-panel layouts mixing price, OI, straddle and strangle charts. Measure broker traffic before enabling four panels.
- [x] **O4.2** Synchronize the crosshair, timeframe and zoom optionally. Compare two expiries of the same underlying with clear labels.
- [ ] **O4.3** Save named layouts and pinned pairs in Supabase. Verify cross-device restoration and handling of expired contracts.
- [ ] **O4.4** Share chart configuration by link. Preserve symbol, expiry, strikes, timeframe, chart type and layout. Keep private watchlists, credentials and alert settings out of links.

### Options Phase 5 · Replay and market context

- [ ] **O5.1** Extend existing OI replay to synchronized price, premium and OI replay. Add date selection, play, pause, speed, step and return to latest. Verify access to expired-contract history first.
- [x] **O5.2** Compare premium decay across sessions and expiries at equivalent times and days to expiry. Show historical coverage and missing observations.
- [x] **O5.3** Add optional market news, scheduled events and chart session markers with source and timestamp.
- [ ] **O5.4** Add NSE, BSE and MCX trading holidays, settlement breaks, special sessions and next-open status. Distinguish market closure from delayed data.

## Other ideas from the OI reference screens

These are optional follow-ups. The existing OI page already covers individual expiries and intraday strike charts.

- [x] **OI1** Multi-expiry selection, custom strike boundaries and arbitrary comparison windows.
- [ ] **OI2** Multi-strike history, separate option and futures OI timelines, and a price-versus-OI buildup view.
- [x] **OI3** Max pain and optional Greeks in strike details. Document the inputs and calculation method before displaying values.

## Excel follow-ups · Separate from StockView charts

- [ ] **E1** Recheck unmatched rows, verified ISINs with blank prices, changed listings and missing quotes on an authorised test workbook. Distinguish missing matches from unavailable prices.
- [ ] **E2** Measure one Refresh All end to end. Record the configured feed size, number of pages, duplicate evaluations, elapsed time and quote age. [Existing Excel setup](excel/README.md)
- [ ] **E3 · Parked** Workbook-specific ISIN filtering was deferred. Keep the office workbook and its identifiers local unless the user revisits this decision. Excel OI is outside scope.
