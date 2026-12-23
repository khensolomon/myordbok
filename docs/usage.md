<!-- guide: on -->
# Counting use

MyOrdbok counts its own use, with nothing that names a reader or a device,
and shows it in the workspace's Overview. No third-party analytics runs in
the website or the apps: Google Analytics was removed in December 2026, and
`forgetAnalytics` (`app/core/used.js`) removes what it left on a device (the
cookies `_ga` and `_ga_<id>`, and the choice made for it) at each start; it
can go once a release or two has run it.

## What the app sends

`app/core/counting.js` gathers, and `worker/routes/counting.js` takes:

| Sent | When | Holds |
|---|---|---|
| `POST /api/ping` | once on each day the app is used | entries opened, features used and how often, minutes in front, days used of the last seven, first day, errors, interface language |
| `POST /api/ping` with `again` | later the same day, at most once an hour, as the app is put away or at a pulse | what came since the last send, so a day's numbers show that day; the device is not counted again (Analytics Engine index `more`) |
| `POST /api/pulse` | once a minute while the app is in front (`usage.pulse`) | the page in front (the route's name) and the sitting: a random id made when the app starts, held in memory only |

The platform and version come from the app's header (`x-myordbok-app`); a
page of the site is the web at the site's own version. The country comes
from Cloudflare (`cf-ipcountry`) and the city from Cloudflare's estimate
(`request.cf.city`). The address itself is not kept; it only meets the rate
limits (`RATE_LOOKUP`, as every API route).

Features are counted where they happen, through `app/core/used.js`
(`used('search')`): a lookup in English or Myanmar (`look-en`, `look-my`,
which also count as entries opened), `search`, `practice` (a round
started), `rating`, `say` (a pronunciation played), `share`, `grammar`,
`offline` (a pack installed), `comment`, `liked`, `guide`. The reader can
turn all of it off under More › Send usage counts, or on the privacy page;
it is on until turned off, and nothing is asked. The same switch decides
whether Test yourself answers are counted (`/api/quiz/answers`).

## Where it goes

```
app ──ping / pulse──▶ Worker ──writeDataPoint──▶ Analytics Engine (dataset per site, 3 months)
                                                   │
                         cron, hourly (7 * * * *)  ▼
                      lib/usage-rollup.js ──▶ D1 usage_daily (per site, kept)
                                                   │
                     GET /api/counts ◀─────────────┘   (the Overview's totals)
                     GET /api/counts/live ◀── Analytics Engine, last 30 minutes (the Now card)
```

- **Analytics Engine** takes every ping and pulse as it comes, so the
  database is not written per device. beta and live count together: both
  Workers write to the dataset `myordbok_live` and keep their totals under
  the site `live` (`USAGE_SITE`), so both Overviews show the same numbers,
  wherever a reader came in (`myordbok_local` is for `wrangler dev`). Other
  projects on the same Cloudflare account use datasets of their own name;
  they never mix.
- **The rollup** (live's Worker; beta has no trigger) works out the day's
  totals once an hour (and yesterday's again in the first three hours after
  midnight UTC) and writes to `usage_daily` only the totals that grew: a
  few hundred rows a day, however many devices. A total is never lowered.
  An admin can run it at once from the Now card (Work out totals,
  `POST /api/counts/rollup`). Its last run, and any failure, is kept in
  `usage_rollups` and shown at the Overview's foot.
- **The Now card** asks `GET /api/counts/live` every 30 seconds while the
  Overview is open: sittings per minute, reading now (a pulse in the last
  three minutes), the last 30 minutes, by country, platform, version and
  page.
- The older counters (`usage_counts`: offline check-ins and pack downloads,
  `worker/lib/usage.js`) stay as they are; the Overview shows both.

## Settings

Admins set the counting for the site in Workspace › Settings › Counting use
(`worker/lib/settings.js`, read by the routes on every count and by the
apps from `GET /api/site` at their next start). beta and live share the
database, so they share these too.

| Setting | Values | Does |
|---|---|---|
| `usage.counting` | on, off | Off: the site keeps nothing and the apps stop sending |
| `usage.live` | on, off | Off: no pulses, so no Now card; the daily counts go on |
| `usage.pulse` | 30, 60, 120 | Seconds between pulses |
| `usage.staff` | skipped, counted | Whether signed-in admins' and owners' devices count (skipped by default) |
| `usage.city` | on, off | Off: the country only |
| `usage.keep` | forever, 2y, 1y | How long the daily totals stay; the rollup removes older ones |

## Setting it up

In `wrangler.toml`, per environment: the `USAGE` dataset binding,
`USAGE_DATASET`, `USAGE_SITE`, and the hourly trigger on live. The
migration `0023_usage_daily.sql` adds `usage_daily` and `usage_rollups`
(`make db-migrate-remote APPLY=1`). On the Worker, two secrets, for reading
back with the SQL API, on beta and live alike:

```
npx wrangler secret put CF_ACCOUNT_ID --env beta
npx wrangler secret put CF_ANALYTICS_TOKEN --env beta
npx wrangler secret put CF_ACCOUNT_ID --env live
npx wrangler secret put CF_ANALYTICS_TOKEN --env live
```

`CF_ANALYTICS_TOKEN` is an API token with one permission, Account ›
Account Analytics › Read, on the one account. Without the secrets the
rollup and the Now card say so; the counts are still written.

## Limits

Analytics Engine, Workers Free: 100,000 data points written and 10,000 read
queries a day; data kept three months. At about 1,500 devices in front some
15 minutes a day, the pulses are some 22,500 points a day. The rollup reads
the day's pings one by one and refuses past 100,000 in a day, which would
need it done another way.
