# StockView · Live Straddle workspace

**Planning document · 23 December 2026**  
Scope covers desktop and mobile equally. This document describes the intended experience. The [roadmap](../ROADMAP.md) tracks implementation, live verification and release separately.

## 1. What a trader should be able to do

Open Straddle, search for an underlying, and see the nearest eligible expiry with the current ATM strike locked. Within one screen, identify the selected pair, its premium, the change since a labelled baseline, the age of the quotes and how nearby strikes compare. Inspect a spike or a different strike without losing the original context.

The two primary workflows are **monitoring premium decay** and **spotting sudden expansion or contraction**. Preserve StockView’s light and dark themes, purple selection accent and existing chart tools. Use TradingView-style chart interaction and the compact options workflow illustrated by [StraddleChart](https://straddlechart.com/index.html) and the supplied SENSEX screenshots. See also the [earlier research and worked cases](straddlechart-research.md).

### Existing foundation

R1–R6 introduced options-aware search, fixed and dynamic pairs, interactive premium charts, OI controls, watchlist pairs, custom basket scanning and historical decay comparisons. Reuse those components. Search is already available in the header, but the path to change the chart instrument is easy to miss. The watchlist should be optional.

The current premium series uses matched, completed minute closes. The general quote cache lasts five seconds. The proposed three-second display needs a dedicated live quote path. A faster timer alone cannot meet the target.

### Decisions and proposed defaults

| Area | Direction |
|---|---|
| Coverage | Eligible indices, F&O stocks and commodities across supported exchanges. Use the broker directory instead of a static symbol list. |
| New straddle | Nearest eligible expiry, current ATM selected once and fixed. Explicit saved or linked selections take precedence. |
| Live refresh | Fixed three-second target for the active pair. No refresh-frequency setting. |
| Desktop | Chart + Table by default. Collapse the regular watchlist on Straddle and remember explicit layout changes. |
| Mobile | Chart first, with Chain and Insights one tap away. Keep the premium visible across tabs. |
| Selection | Direct dropdown, horizontal shortcuts, watchlist and keyboard search use one selection flow. Linked views by default, with independent views available. |
| Colour | Standard by default. Buyer and seller perspectives remain available. Always retain numerical signs and leg labels. |
| Scanner | User-defined baskets, separate from the watchlist. Faster polling applies to the active pair only. |
| History | All four comparison modes, with missing observations and available coverage shown explicitly. |

**Proposed details to validate in the first prototype** include the five-second neighbour refresh, chart/table width split, draggable mobile chain sheet and how prominently to display the minimum premium. These are adjustable design choices. The active-pair refresh target stays fixed.

## 2. S1 · Instrument selection without watchlist dependence

### Four entry points

1. **Chart selector.** Make the current symbol a prominent search button with a magnifier and chevron at the left of the chart toolbar. Show the exchange or contract reference beside it. Avoid repeating the symbol in another row of hardcoded buttons.
2. **Quick-switch bar.** One tap opens a favourite or recent underlying. Use a separate star action for favourites. The plus button opens the same selector.
3. **Watchlist.** Open an instrument, fixed pair or dynamic pair. Saving, removing and opening are separate actions. Opening a search result never adds it to a list.
4. **Keyboard.** Typing a symbol opens search. Cmd/Ctrl + K opens it directly. Arrow keys move through results, Enter selects, Escape closes and restores focus. Brackets step through eligible strikes for a fixed straddle. Ignore shortcuts inside editable fields, open dialogs and text composition.

### Selector layout

Use a compact anchored panel on desktop and a searchable sheet on phones. Focus the search field on open. Show recent selections first, followed by eligible results. Include All, Indices, Stocks, Commodities and Favourites, plus exchange filters. Display symbol, company or index name, exchange, instrument type and underlying futures expiry where applicable. Show a price only when a recent quote is available. Avoid fetching every result’s price.

| Where search opens | Eligible results and action |
|---|---|
| Price Chart | Full directory, including individual futures and options. Select to display that contract. |
| Open Interest | Underlyings with eligible options. Select to load the expiry and strike range. |
| Straddle or Strangle | Underlyings with valid contracts. Select to initialise the strategy. |
| Basket editor | Multi-select eligible underlyings. Show selected count and a clear Done action. Preserve the active chart. |
| Watchlist editor | Add instruments or save the current pair. Editing membership never changes the open chart. |

Rank exact symbols and relevant exchange matches first. Keep identical tickers on different exchanges distinct. Handle partial exchange results, no matches, unavailable feeds and retry. A failed exchange lookup must not appear as a definitive absence of listed contracts.

### What happens after selection

1. Cancel obsolete requests and clear incompatible strike, replay and live data. Preserve timeframe, chart style, colour preference and compatible overlays.
2. Resolve the exchange, broker instrument key and actual underlying. For commodity contracts, show the mapped reference future and its expiry. Avoid assumptions about strike spacing, units or contract multipliers.
3. Load eligible expiries and strikes. For a new straddle, select the nearest valid expiry and the eligible paired strike nearest the fresh reference price. Lock it. Use the existing deterministic nearest-strike rule for ties. If the reference is missing or stale, offer manual strike selection.
4. Load the selected legs and chart first. Then load nearby strikes and OI. Start live polling only for today’s active market session.
5. Save the selection to recents. Explicit expiry, leg strikes, tracking mode and replay time from an OI row, scanner event, saved pair or shared link override automatic choices. Flag expired or unavailable selections and offer replacement without silently rolling.

### Linked and independent screens

Put the link control beside the chart settings, with a text description of its state. Linked mode shares the underlying across Price Chart, OI and Straddle. Preserve compatible expiry, strike and time where meaningful. An individual option on Price Chart resolves to its underlying in the options screens. If a selected stock has no eligible options, retain the last valid options selection and explain the mismatch.

Independent mode remembers each view’s instrument, expiry and relevant chart state. For example, Price Chart can show RELIANCE, OI can show BANKNIFTY and Straddle can show SENSEX. When relinking, use the current view as the source and show which views will change. A basket’s membership never changes through linking. Explicit actions such as Open straddle still open the requested destination.

## 3. S2 · Three-second premium and forming candle

### Refresh schedule

| Component | Target while visible and active |
|---|---|
| Selected underlying or mapped future | Every 3 seconds |
| Selected CE and PE | Every 3 seconds in the same quote batch as the reference where supported |
| Combined premium and provisional candle | Recalculate on every valid 3-second sample |
| Active-pair spike and price alerts | Evaluate on each valid sample |
| Visible neighbouring strike premiums | Every 5 seconds initially, subject to capacity checks |
| Regular watchlist quotes | Every 10 seconds |
| Open interest | Every 30 seconds |
| Confirmed historical data | Every 60 seconds, with reconciliation of the most recent bars |
| Custom basket scanner | Retain the current minute-based cadence and sequential reads until capacity testing supports a change |

The live sampling frequency is independent of the chart interval. A 5-minute chart still receives a new provisional close every three seconds when fresh data arrives. Label the cadence separately from the timestamp of the last valid observation.

### Live readout

Illustrative values for one fixed pair follow.

> **NIFTY · 25,450 Straddle** ● Live · 3s  
> **299.20 pts** −8.55 (−2.78%) since the first matched premium of 307.75  
> CE 187.05 PE 112.15  
> Last matched 09:48:36 IST

Use the selected pair’s quote timestamps. The header watchlist countdown cannot establish premium freshness. Show separate states for Loading, Live, Delayed, Market closed, Replay and Unavailable. Keep the last valid value dimmed with its timestamp during a delay. Never reset its age on a failed request. If only one leg is current, identify the delayed leg and suppress new combined values and alerts.

### Data and chart rules

- Batch the selected legs and reference through StockView’s authenticated server route. Never send broker credentials to the browser. Reuse the coordinated XTS session and existing conservative renewal path. Generic market errors must not force a login.
- Scope the shorter cache policy to live quotes. Share identical in-flight reads and fresh responses across consumers. Key by exchange and contract identity. Avoid fetching the active legs again for the table or watchlist. Measure effective data age through cache, network and broker delays.
- Require both legs to match the intended underlying, expiry and strikes. Check validity, time skew, session and freshness. Establish tolerances against actual XTS timestamp semantics and thinly traded contracts before rollout. A missing leg never becomes zero. Do not combine a fresh quote with an arbitrarily old trade.
- Derive the live premium from matched CE + PE observations. Build provisional open, high, low and close from sampled sums. Never sum independent leg highs or lows. Mark provisional bars and sampled extremes clearly. A three-second poll can miss a shorter spike.
- Reconcile the completed minute with official matched leg closes. Preserve gaps and avoid duplicate timestamps. Never describe sampled extremes as exchange tick highs or lows. Aggregate higher intervals on exchange-session boundaries.
- Stop live polling in hidden tabs, replay, historical sessions and outside the applicable trading session. Resume with a fresh snapshot. Abort obsolete requests and reject late results after a symbol, strike, expiry or strategy change. Keep at most one in-flight request per stream.
- Back off on throttling or repeated failure, respect any broker retry guidance and display the actual delayed state. Preserve the three-second target on recovery. Do not allow background panels or retries to multiply traffic.

## 4. S3 · Desktop and mobile workspace

### Desktop

Illustrative arrangement, with the regular watchlist collapsed.

    StockView    Price Chart    Open Interest    Straddle    Scanner    Alerts
    ★ NIFTY       BANKNIFTY       SENSEX       CRUDEOIL       +       Collapse
    Search SENSEX ▾   24 Dec ▾   Straddle ▾   − 82,600 +   Fixed   5m   Link   Settings
    Spot   Synthetic   ATM   Selected premium   CE / PE   Average   VWAP   OI   DTE   Age
    ┌───────────────────────────────────────────┬───────────────────────────────┐
    │ Line / Candles    Overlays    Fullscreen  │ Strike chain       ATM ±5    │
    │                                           │ CE OI  CE  Strike  PE  PE OI  SP│
    │             Interactive chart             │ Nearby pairs                  │
    │                                           │ Selected and ATM markers      │
    │                                           │                               │
    └───────────────────────────────────────────┴───────────────────────────────┘
    Premium decay       Movement       Spike history       Compare       Replay

Offer **Chart + Table**, **Chart only** and **Table only**. Start with roughly two thirds of the available width for the chart. Keep all six table columns readable. When width is insufficient, switch to tabs or a drawer before shrinking the chart labels. Restore the previous split after fullscreen. Allow the regular watchlist to reopen independently.

### Mobile

    NIFTY ▾                     ● Live · 3s
    29 Dec · 6 DTE      Straddle ▾     Fixed
    −             25,450 🔒                +
    299.20 pts                  −8.55 (−2.78%)
    CE 187.05    PE 112.15      09:48:36 IST
    Chart             Chain          Insights
    1m   3m   5m   15m   30m    Overlays   ⛶
    ┌───────────────────────────────────────┐
    │          Interactive chart            │
    │         Tap or drag to inspect        │
    └───────────────────────────────────────┘
    Compare          Alerts          Replay

Keep the instrument, expiry, selected strike and live premium visible when switching tabs. Target roughly half the usable phone viewport for the chart, adapting to browser chrome and landscape. Make Chart the first view. Chain opens the full strike table. A pull-up sheet can provide a quick preview without leaving the chart, with an accessible button alternative to dragging. Insights contains decay, movements, spike history and historical comparisons.

Use touch-sized controls, safe-area padding, readable scales, pinch zoom, pan, crosshair inspection and fullscreen. Keep chart navigation separate from page scrolling. Preserve chart position and chain scroll on tab changes. Put less frequent settings in a bottom sheet on phones and side panel on desktop.

### Strategy and tracking are independent

- **Straddle** uses one strike for both legs. Provide lower and higher strike buttons, a searchable strike list and a visible lock state.
- **Strangle** uses separate CE and PE selectors with a shared expiry. Offer symmetric offsets of one, two, three or five eligible strikes plus custom selection. Honour the actual ladder. Show both strike labels at all times.
- **Fixed** remains unchanged when spot moves. A one-tap ATM action selects the current eligible pair and locks it again.
- **Follow ATM** is explicit. Show the reference used, mark switches on the chart and allow Pin current pair. Reset movement and alert baselines at a switch. Keep a custom strangle fixed unless an explicit offset-following rule is selected.
- Opening a single strike from the chain selects a fixed straddle. If a strangle is active, label this action clearly and preserve its previous leg selections for return.

### Interactive strike table

Default to the current ATM and five eligible strikes on each side for the selected expiry. The six primary columns are below, using the supplied SENSEX snapshot.

| CE OI | CE | Strike | PE | PE OI | Straddle |
|---:|---:|---:|---:|---:|---:|
| 10.95 L | 328.15 | 82,500 | 265.85 | 27.52 L | 594.00 |
| 13.88 L | 277.10 | **82,600** | 313.70 | 19.33 L | **590.80** |
| 20.79 L | 232.40 | 82,700 | 365.90 | 16.24 L | 598.30 |

| Signal | Visual treatment and behaviour |
|---|---|
| Current ATM | Tinted row and explicit ATM badge. State whether spot or synthetic reference is in use. |
| Selected pair | Purple outline and lock icon, independent of ATM. Preserve both indicators when they coincide. |
| Minimum premium | Small marker for the lowest valid paired premium in the displayed range. Show ties. Avoid implying a global minimum or a trading recommendation. |
| Highest CE / PE OI | Subtle leg-specific shading and a text or icon cue. Compare only consistent units within the loaded range. |
| Price change | Brief flash respecting reduced-motion settings. Optional signed change column with an explicit comparison window. |
| Missing or stale data | Dash or delayed label. Exclude affected rows from derived rankings and alerts. Show the OI timestamp separately. |

Click, tap or press Enter on a row to open that fixed pair immediately. Keep the same expiry, timeframe and compatible overlays. Update the selected row using the active three-second feed. Synchronise chart and row selection. Avoid auto-scrolling under the pointer or while the user is touching the table. Provide Jump to ATM and Jump to selected when either leaves the visible range. Use sticky headers and a readable strike column. On phones preserve numeric precision and allow horizontal scrolling within the table when needed.

**Strike context** should distinguish spot ATM, synthetic ATM, minimum displayed premium and selected strike. Show the selected strike and current ATM prominently. Put the other two in an expandable detail row on small screens. Never change a locked pair because the minimum or ATM moves.

## 5. S4 · Premium insights and alerts

### Summary and overlays

Make the selected premium the most prominent number. Group CE and PE values with their strikes. Show the underlying, exchange, option expiry, days to expiry, spot or mapped future, synthetic future, ATM, average premium, VWAP, paired OI, last matched time and signed change. Place secondary metrics in Details on small screens. Show rupees per lot only with a verified multiplier and quotation convention. Keep quantity and lots distinct.

Use consistent Indian number formatting by default and respect existing format preferences. Keep prices to appropriate tick precision. Avoid decimal places on whole quantities. Use short dates such as 29 Dec 26 and IST timestamps. Use signs, labels and icons alongside colours. In seller mode, invert premium movement colours while retaining the true signed movement and stable CE/PE identity. A premium change is never presented as realised position P&L.

| Metric | Definition |
|---|---|
| Premium | Matched CE + PE for the displayed pair. |
| Signed change | Current premium minus the labelled baseline. Percentage uses a positive baseline. |
| Decay | Baseline minus current premium. Positive indicates decay, negative indicates expansion. |
| Average premium | Proposed cumulative arithmetic mean of matched, completed one-minute premiums for the same pair and session. Exclude gaps and provisional polls. Reset on contract change. |
| VWAP | Existing sum of each leg’s volume-weighted minute closes. Label as CE VWAP + PE VWAP and disclose incomplete volume. |
| Synthetic future | Same-strike call minus put plus strike, explicitly labelled as an approximation without financing adjustment. Suppress for mixed strikes. |
| OI | Combined leg OI for the selected pair. Label ATM OI separately if the selected strike differs. |

Support simultaneous overlays for premium, average premium, VWAP, spot, synthetic future, traded future and India VIX where available. Preserve existing leg and OI studies. Use a separate labelled scale or pane for incompatible units. Default to a clean premium line. Offer candles, ATM switch markers, legend controls, zoom, reset, fullscreen and sharing. Keep provisional and confirmed observations visually distinct.

### Decay and movement

Show session open or first matched baseline, sampled high and low, decay since open, decay from high, a custom baseline selected on the chart, average decay per elapsed trading hour, premium versus VWAP and each leg’s contribution. Label the actual baseline time and missing history. Keep fixed-pair analysis separate from a rolling ATM series.

Show 1, 3, 5, 15 and 30-minute movements plus since-open change. Each row includes points, percentage and optional CE/PE contributions. Use elapsed timestamps and the same contracts. Missing or zero baselines, gaps and ATM switches suppress invalid comparisons. A session can show net decay and a recent expansion simultaneously.

### Alerts and scanner

Provide a quick above/below premium alert beside the chart with threshold, sound and optional note. Keep multiple levels, enable, disable, rearm, sound test, mute and history in the alert manager. Evaluate active-pair crossings and point or percentage spikes on each valid live sample. Support custom windows and CE-driven, PE-driven or combined moves. Fire once per crossing, with an explicit rearm rule. Deduplicate retries. Suppress alerts during replay, stale periods and contract switches.

Retain the separate custom basket scanner. Keep membership independent of favourites and watchlists. Show event time, symbol, expiry, leg strikes, baseline, current premium, signed change and leg contributions. Opening an event restores its exact pair and minute. For a live event, preserve the observed seconds and sampled value even if the final minute close differs. Label foreground monitoring clearly. Closed-tab delivery remains a separate opt-in server feature.

### Historical comparison and replay

Preserve previous trading session, previous expiry, selected historical days and average across earlier expiries. Align observations by exchange time, compatible pair and equivalent days to expiry where relevant. Show available sessions, gaps and sample counts. Use previously observed fixed pairs when expired-contract history is unavailable. Keep the current browser-local history limitation visible.

Replay provides date, play/pause, speed, step and Latest. Synchronise price, premium and OI where data exists. Display the replay clock distinctly. Returning to Latest requests new data before restoring live status or alerts.

## 6. S5 · Quick switching and the wider workspace

- **Quick-switch bar.** Show favourite and recent symbols, ATM premium, signed movement, optional DTE and a spike indicator. Mark the active item. Let users collapse the bar, add instruments and scroll horizontally on phones. Use slower shared snapshots for visible items. Reserve three-second requests for the active pair.
- **Watchlist.** Retain separate instruments, fixed pairs and dynamic ATM entries. Show expiry, lock or follow state, last matched time and expired status. Persist user choices through the existing workspace. Do not silently substitute a later expiry.
- **Price Chart.** Retain indicators, drawing tools, comparison, focus mode and watchlist resizing. Share the selector, navigation, freshness labels and colour conventions.
- **Open Interest.** Keep expiry, ATM range and change window accessible. Prioritise call OI, PCR, put OI and chart visibility. Put custom bounds, comparison, units, formats, PCR line, estimated Greeks, OI timelines, buildup and max pain in settings. Preserve the strike-specific Open straddle action and replay minute.
- **Layouts.** Preserve one- and two-panel views, horizontal or vertical comparison, independent instruments and optional linked crosshair, timeframe and zoom. On phones use tabs or stacked comparison. Gate four simultaneous panels on measured traffic. Keep saved layouts and shared chart links free of private lists, credentials and alerts.
- **Navigation.** Desktop exposes Price Chart, Open Interest, Straddle, Scanner, Watchlist and the alert bell. Mobile uses compact Price, OI, Straddle and Scanner labels with watchlist drawer access. Retain calendar, sourced events, account and display settings.

## 7. Engineering and rollout

Keep one selection model for search, shortcuts, OI, scanner events, watchlists and links. Store instrument identity, strategy, expiry, strikes, tracking reference and optional replay timestamp explicitly. Separate transient quotes and chart samples from saved user preferences. Preserve older workspace records by supplying defaults for new preferences.

Start with REST polling through the existing broker connection. At three seconds, one continuously viewed pair requires 20 polling cycles per minute, or 7,500 over 6¼ hours, assuming one upstream batch per cycle. This excludes the chain, history, watchlist, OI, retries and additional viewers. ATM ±5 covers 22 option legs. After excluding the active two legs, 20 neighbours at the existing ten-instrument batch size could require 24 additional upstream quote requests per minute at five-second intervals. Treat these as planning estimates. Measure actual calls, quote ages, latency, cache reuse, throttling and concurrent users before rollout.

Prioritise active quotes, then confirmed history and visible chain data. Degrade neighbour and ticker refresh first under pressure. Avoid refreshing hidden rows and inactive tabs. Preserve the shared session with the office application and Excel. Verify Eureka request limits, data permissions and coexistence under V3. Evaluate shared WebSocket subscriptions later under V4, including reconnect, stale-feed detection and polling fallback.

| Order | Deliverable | Exit condition |
|---|---|---|
| S1 | Direct instrument selection and link state | All chart and watchlist entry points resolve the intended contract without requiring a saved instrument. |
| S2 | Three-second quotes and forming candle | Matched sampling, stale handling, reconciliation and request budgets verified before live rollout. |
| S3 | Chain and responsive layouts | Table, chart, fixed selection and ATM markers remain consistent through changes and resizing. |
| S4 | Summary, overlays and alerts | Calculations have reference tests. Alerts fire once per valid crossing and preserve event context. |
| S5 | Quick-switch bar and layouts | Visible items share data and do not degrade the active chart. Four-panel mode remains gated. |
| S6 | Verification and release review | Record fixture tests, live evidence, limitations and approved deployment separately. |

## 8. S6 · Acceptance checklist

- [ ] Start with an empty watchlist. Open an index, stock and commodity directly. Confirm supported expiry, exchange, mapped reference and locked ATM. Verify manual selection without a valid quote.
- [ ] Test same-symbol instruments on different exchanges, missing contracts, expired saved pairs, partial search results and rapid symbol changes. Older responses cannot overwrite the new selection.
- [ ] Test linked and independent views, keyboard shortcuts, favourites, recents, basket membership, watchlist restoration and second-device sign-in.
- [ ] Verify 187.05 + 112.15 = 299.20. Against 307.75, signed change is −8.55 points, about −2.78%, and decay is +8.55 points. Seller colours leave the arithmetic unchanged.
- [ ] Verify the SENSEX row at 82,600 shows 277.10 + 313.70 = 590.80. After an ATM shift, the selected row remains locked and visible or reachable. Verify tied minimums and missing legs.
- [ ] Test 3-second sampling across chart intervals, late and out-of-order quotes, partial batches, minute boundaries, cache reuse, throttling, session renewal, market close, tab hiding and replay. Verify no fabricated highs, lows or alerts.
- [ ] Verify activity on the selected pair does not silently accelerate the basket scanner, OI or regular watchlist. Measure broker traffic with multiple viewers and the office application active.
- [ ] Test alerts, duplicate suppression, rearming, custom windows, contract switches and reopening a spike at the original pair and time.
- [ ] Test historical comparisons across holidays, missing observations and unavailable expiries. Verify timestamps, aligned baselines and counts.
- [ ] Check dark and light themes, phone portrait and landscape, tablet, laptop and wide desktop. Include 320, 390, 768, 1024 and 1440 px widths. Test touch, keyboard, screen-reader labels, focus restoration, reduced motion and no unintended page overflow.
- [ ] Run unit tests, type checks, production build and browser flows. Distinguish simulated data from live broker results. Obtain permission before pushing or deploying.
