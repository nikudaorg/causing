# Causing

A personal causal notebook. Define the things that happen in your life (coffee, a walk, seeing people) and the things you rate or measure (productivity, stress, sleep length, heart rate), log them in one or two taps, and let the app estimate lagged effects with explicit uncertainty: "coffee → productivity +1.4 at 30m–1h, adjusted, n = 18". It proposes randomized self-experiments to turn correlations into causal estimates, and answers "if I do X now, what should I expect, and when?"

Single user. Web, mobile-first, installable. Convex backend, Vite + React frontend on Vercel.

## Run locally

```sh
pnpm install
npx convex dev        # creates/links the dev deployment and writes .env.local
pnpm dev              # http://localhost:5173
```

Set the passphrase once on the deployment you are using:

```sh
npx convex env set APP_PASSPHRASE "your passphrase"          # dev
npx convex env set --prod APP_PASSPHRASE "your passphrase"   # production
```

Tests: `pnpm test`. Typecheck: `pnpm typecheck`.

## Deploy on Vercel

`vercel.json` already sets the build command to

```
npx convex deploy --cmd 'pnpm run build' --cmd-url-env-var-name VITE_CONVEX_URL
```

so every Vercel build pushes the Convex functions first and injects the production Convex URL into the frontend build. You need one environment variable in the Vercel project:

- `CONVEX_DEPLOY_KEY`: a **Production** deploy key from the Convex dashboard (Settings → Deploy keys). For preview deployments add a **Preview** deploy key scoped to the Preview environment.

Then set `APP_PASSPHRASE` on the production deployment (command above).

## How the analysis works

`src/analysis/engine.ts` is pure TypeScript and runs in a web worker in the browser.

1. **Causes** are moments (event factors), the start and end of spans (interval factors), and continuous values (ratings, measures, span lengths). **Outcomes** are the continuous values.
2. For each cause × outcome × lag window (0–30m … 2–3d), the outcome's mean in the window after each occurrence is compared with matched controls: the same time of day on other days with no occurrence nearby. The outcome's level in the 4h before each moment is a covariate (regression adjustment), removing time-of-day rhythm and slow drift.
3. Continuous causes use the same design with a slope; effects are reported per standard deviation of the cause and graded as correlation only.
4. All tests are corrected with Benjamini–Hochberg (q ≤ 0.10 is a finding).
5. For each finding the engine looks for other factors that co-occur with the cause within ±2h and re-estimates without those moments: holds / weakened / explained (the Pearl back-door idea, done by stratification with temporal orientation).
6. Randomized experiments (Lab) assign each day to do / don't by a seeded coin. Intention-to-treat and per-protocol differences in daily outcome means are reported; a significant one grades the pair as randomized.
7. Proposals rank controllable causes by how much a randomized run would resolve: confounded first, then suggestive-but-uncertain.

Bias design: random check-ins (experience sampling) reduce selection in when you rate; rating entry never shows previous values or predicted effects; the time a moment refers to and the time it was recorded are stored separately so recall lag is visible.

## Background knowledge, amounts, and room climate

- **Assumptions** (Factors → bottom): "A cannot affect B" edges, plus a per-factor "nothing I log can affect this" flag for exogenous things like weather or room temperature. Ruled-out pairs are never tested (more power for the rest), an exogenous factor is never an outcome, and a factor that cannot affect an outcome is never blamed as its confounder.
- **Amounts on occurrences**: a moment or span can carry named quantities (cups on a coffee; kcal and protein on a meal), each with quick-value chips. The engine sees the occurrence as a binary cause and each amount as a dose series aligned at the occurrence, so it can estimate dose-response.
- **Amount-type measures**: a measure is either a level (averaged inside a window: heart rate, weight) or an amount (summed inside a window; a window with no entries counts as zero: water, calories). Water at 250/500 ml chips is the canonical case.
- **"X during S"**: for every span factor with enough spans and every measure, the engine derives the measure aggregated inside each span, attached to the span's end: room temperature during sleep, heart rate during a walk.
- **Govee hygrometer**: a Convex cron polls the Govee cloud every 10 minutes (`convex/govee.ts`) and stores temperature (°C, converted from the API's Fahrenheit) and humidity as device streams on exogenous factors "Room temperature" and "Room humidity". Set `GOVEE_API_KEY` on the deployment (`npx convex env set --prod GOVEE_API_KEY …`); Settings → Govee lets you pick the device when there are several. Bluetooth-only Govee models are not reachable.

## Layout

- `convex/` backend functions and schema; every function takes the passphrase as `token`.
- `shared/` domain definitions shared by both sides.
- `src/analysis/` the engine, stats, demo generator, tests.
- `src/screens/` Log, History, Findings, Ask, Lab, Factors, Settings.
- `src/charts/` the ruled day strip and lag-profile chart.
- `PRODUCT.md`, `DESIGN.md` product truth and the visual system.

## Companion app: Health Connect sync (Android)

`android/` is a small native app (Kotlin, no Compose) whose only job is to read Health Connect and push to the backend. Use the PWA for everything else.

What it reads and how it stores it:

| Health Connect record | Stored as |
|---|---|
| Heart rate samples | 5-minute means → `deviceSamples` (kind `heartRate`) |
| Heart rate variability (RMSSD) | 5-minute means (kind `hrv`) |
| Oxygen saturation | 5-minute means (kind `spo2`) |
| Steps | 5-minute sums, spread proportionally across buckets (kind `steps`) |
| Sleep sessions | one span entry each on the factor linked to `sleepSession`, note = stage totals |

Each stream is linked to one factor (Factors → edit → "Device stream"). If nothing is linked, the first push adopts a same-named factor or creates one (Sleep, Heart rate, Steps, HRV, Blood oxygen). The analysis consumes device streams as hourly means (sums for steps).

Build (needs JDK 17 and the Android SDK, e.g. via Android Studio):

```sh
cd android
./gradlew assembleDebug        # app/build/outputs/apk/debug/app-debug.apk
adb install app/build/outputs/apk/debug/app-debug.apk
```

In the app: enter the Convex **site** URL (`https://<deployment>.convex.site`, shown in Settings → Device sync in the web app), the passphrase, tap "Allow Health Connect access", then "Sync now". Turn on hourly background sync if Health Connect granted background reads (Android 15+ or a recent Health Connect); otherwise sync runs whenever you open the app.

Endpoints (`convex/http.ts`): `POST /ingest` with `Authorization: Bearer <passphrase>` and a JSON body of samples and sessions; `GET /ingest/cursor` returns the latest bucket per stream so syncs are incremental. Both are idempotent.

## PWA and push notifications

The site precaches its whole shell (JS, CSS, self-hosted Archivo fonts, icons) with a Workbox service worker (`src/sw.ts`, injected manifest) and updates itself in the background. Install it from the browser menu ("Add to Home screen"). Logging while offline is queued by the Convex client and sent on reconnect; the data views need a connection.

Check-ins arrive as Web Push notifications, app closed or not:

- Settings → "Enable on this device" asks for notification permission, subscribes through the service worker, and stores the subscription in `pushSubscriptions`. Enable it on each device.
- Check-ins are created on the server in the owner's time zone (reported by the browser on load) by a half-hourly cron, so pushes go out even on days the app is never opened. Each check-in schedules a Convex function at its moment that sends the push unless the check-in was already answered.
- VAPID keys live in the deployment env: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (generate with `npx web-push generate-vapid-keys`). Sending uses the `web-push` package from a Node action (`convex/push.ts`); subscriptions that the push service reports gone are pruned.
