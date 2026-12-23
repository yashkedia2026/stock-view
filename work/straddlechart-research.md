# StockView product notes — options premiums

Use the [StockView roadmap](../ROADMAP.md) for the current implementation order and status. This document holds the research and acceptance examples.

## Recommendation

Add **Straddle** beside Open Interest in the existing chart workspace. Start with NIFTY and BANKNIFTY. Let traders follow the current at-the-money pair or pin the strike they want to track. Preserve the underlying, expiry, time and selected strike when switching between Straddle and Open Interest.

## What is worth adopting

| Public feature | Proposed StockView experience | Order |
|---|---|---|
| [Premium chart and overlays](https://straddlechart.com/blog/how-to-read-live-straddle-chart.html) | Default to a combined premium line with optional call, put and spot lines. Give spot its own scale. Add India VIX and synthetic futures as optional context later. | First |
| [ATM changes and watchlist](https://straddlechart.com/) | Display the active strike, expiry, days to expiry and premium. Mark each change of strike. Let traders pin the old pair from the marker. | First |
| [Strangle chart](https://straddlechart.com/strangle-chart.html) | Let users choose separate call and put strikes for the same underlying and expiry. Reuse the premium chart. | Second |
| [Premium alerts](https://straddlechart.com/alerts.html) | Offer crossing above or below, mute, rearm, a note and a notification history. Include strike and expiry in every notification. | Third |
| [Spike scanner](https://straddlechart.com/straddle-spike-alert.html) | Show the time, baseline, latest premium, change in points and percent, and contribution of each leg. Clicking a row opens that exact minute and pair. | Third |
| [Multi-chart layouts](https://straddlechart.com/index.html) | Compare two expiries with a shared cursor and time axis. Add four panels only after testing data load. Save layouts in Supabase. | Fourth |
| [Holiday calendar](https://straddlechart.com/market-holidays.html) | Show exchange-specific session status and the next open time using a verified calendar. Distinguish a holiday from a delayed feed. | Fifth |

The review covers public pages and guides. Live quote latency, alert delivery and the reasons traders prefer the site were not independently measured.

## First release

1. Open Straddle from the top bar, or choose **View straddle** on a strike in Open Interest. The latter opens that fixed pair. The top bar defaults to the nearest available expiry and follows ATM.
2. Show **Follow ATM** or **Fixed strike** prominently. State whether ATM uses spot or a synthetic future. Start with spot and use the nearest listed strike with both contracts. Keep the current strike on an exact tie.
3. Display both leg prices, their sum in premium points, the last matched timestamp in IST, and the selected pair's combined OI with an explicit unit. Keep per-lot rupees separate and show them only with a verified contract multiplier.
4. Plot 1, 5 and 15 minute lines using matched closes. On hover, show the strike and both leg values at that time. On mobile, show the same details on tap.
5. In Follow ATM, determine the pair separately for every historical minute using that minute's underlying value. Break the chart at rolls and mark the old and new strikes. If prior pairs are unavailable, show gaps. A rolling series cannot represent the P&L of a fixed position.
6. Keep the existing watchlist and theme. Add **Pin strike** and **View OI** near the chart. A shared link should carry chart settings only, with the usual authentication checks.

## Data and engineering

- Reuse the expiry directory, paired legs and minute prices in [option-chain.ts](../lib/option-chain.ts), the existing [chain loader](../app/use-chain.ts) and the authenticated [market route](../app/api/market/route.ts). Begin with a fixed pair to verify CE and PE prices and timestamps against XTS.
- Request only the contracts needed for the displayed period. Share cached history by contract and trading session. Benchmark the number of ATM changes, broker calls and time to first chart before adding more symbols.
- The current option history contains close and OI. For a leg-based VWAP overlay, collect each leg's own volume and document the calculation. Build premium candles from synchronized observations. Adding the two independent highs or lows can produce prices the pair never reached.
- StockView polls prices every 10 seconds and pauses in hidden tabs. A foreground alert may miss a move between samples. An always-on scanner needs shared backend monitoring and deduplication, with broker limits and streaming availability verified first.

## Acceptance checks

| Case | Expected result |
|---|---|
| Same expiry and strike, CE 84 and PE 76 | Combined premium is 160 points. |
| Five minutes later CE 112 and PE 68 | Premium is 180, up 20 points or 12.5%. CE contributed +28 and PE −8. |
| ATM rolls during the comparison window | Label the roll. Recompute on one fixed pair across both endpoints or suppress the comparison. |
| One quote is stale or one minute is missing | Mark the gap and suppress dependent alerts. Never substitute zero. |
| Premium crosses 175 and remains above it | Deliver one crossing alert. Rearm according to the user's setting. |
| User opens a spike from earlier in the session | Show the exact expiry, strike and event time even if ATM has since changed. |

Confirm the design with traders by asking them to find a spike, identify which leg moved, pin the pair, and inspect OI without reselecting the contract. Record where they hesitate or switch tabs.
