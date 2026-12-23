# Server premium monitoring

The manual `GET /api/premium-monitor` route is disabled unless `PREMIUM_MONITOR_ENABLED=1`, `CRON_SECRET`, `PREMIUM_MONITOR_PAIRS`, `PREMIUM_MONITOR_WEBHOOK`, and the existing Supabase server configuration are present. It requires `Authorization: Bearer <CRON_SECRET>` and does not run automatically.

`PREMIUM_MONITOR_PAIRS` is a JSON array of at most 10 fixed pairs. Each record has `id`, `symbol`, `expiry` (`YYYY-MM-DD`), `strike`, `callKey`, `putKey`, `points`, and `percent`. Keys must be fixed `NSEFO`, `BSEFO`, or `MCXFO` instrument keys. Example shape:

```json
[{"id":"nifty-25000","symbol":"NIFTY","expiry":"2026-12-31","strike":25000,"callKey":"NSEFO-123","putKey":"NSEFO-124","points":5,"percent":2}]
```

The route reads the latest paired option-history closes, alerts when either configured premium-change threshold is crossed, sends one HTTPS webhook request per event, and records deduplication keys in `market_cache` for 30 days. No external scheduler is configured. Configure and test through a trusted deployment process before enabling it.

Offline coverage is in `tests/premium-monitor.test.mjs`. The route has not been exercised against broker data, Supabase, or a webhook. Broker history availability and sampling delay can cause missed or late alerts. Delivery uses the shared cache lease and an Idempotency-Key header. Receivers should deduplicate retries if a successful delivery is followed by a storage failure. The module provides no guarantee of exactly-once webhook delivery.
