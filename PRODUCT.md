# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person (the owner), tracking their own life. They use it in short bursts across the day, on a phone as often as a laptop: in the kitchen after coffee, at a desk mid-task, on a couch at night. Their job is to log what just happened or how they feel in a few seconds, and occasionally to sit down and ask "what actually affects what, and by how much, and when?"

(Inferred from the brief: single user, mobile-first web, asynchronous use.)

## Product Purpose

A personal causal notebook. The owner defines phenomena (things that happen: coffee, a walk, meeting someone, being somewhere, sleep) and variables (things measured or felt: productivity, stress, sleep length, heart rate), logs datapoints with minimal friction, and the app finds temporally mediated relationships: "coffee raises productivity 30–90 minutes later", "seeing people raises stress for two days". It proposes randomized self-experiments to turn correlations into causal estimates, and answers "if I do X now, what should I expect and when?"

Success: the log stays alive for months (the owner keeps logging), and the findings are trustworthy enough that the owner acts on them.

## Positioning

Most trackers store and chart. This one estimates lagged effects with explicit uncertainty, separates observational associations from randomized-experiment estimates, and treats self-report bias as a first-class design problem (random check-ins, blind rating, recall-lag tracking). It is a scientific instrument for one subject, not a habit app.

## Operating Context

- Asynchronous, sporadic use. Most entries are logged at or near the moment, some backdated.
- Most factors are self-reported; a few (heart rate, sleep) may come from devices, entered by hand for now.
- Logging must beat the abandonment threshold: one tap for an event, two taps for a rating.
- Analysis runs on the owner's full history, which is small (tens of thousands of rows at most).
- Backend: Convex. Frontend: Vite + React, deployed on Vercel, with Convex deploying from the Vercel build.

## Capabilities and Constraints

- Single user. Access is gated by one credential (a passphrase) stored in the browser after entry. No accounts.
- Factor kinds: event (a moment), interval (has a start and end), rating (bounded scale), measure (number with unit). Factors can be marked as controllable (candidates for experiments).
- Entries carry both the time they refer to and the time they were recorded, so recall lag is known.
- Random check-ins prompt momentary ratings at unplanned times to reduce selection bias in when the owner rates.
- Rating entry is blind: no previous values, no predicted effects shown while rating.
- Analysis: event-aligned lagged effect estimation with matched controls (time-of-day and pre-window baseline), cross-correlation for continuous pairs, FDR control, stratified confounder checks, and randomized-experiment estimates. Findings state their evidence grade.
- Experiments: per-day randomized assignment of a controllable factor; compliance recorded; effect estimated from arms.
- Open decision: push notifications for check-ins. Web push needs a service worker and VAPID; deferred. Check-ins surface when the app is open.
- Open decision: device imports (Apple Health, Garmin). Not built.

## Brand Commitments

Working name: "Causing". No logo or assets yet. Voice: plain, precise, unhyped. Numbers come with uncertainty. The app never nags.

## Evidence on Hand

None. No real data yet. The app includes a clearly labelled synthetic demo dataset for verifying the analysis; it is never presented as real findings.

## Product Principles

1. Logging is the product. Every screen is judged first by how little it costs to record something.
2. Say how sure you are. Every effect ships with its sample size, uncertainty, and evidence grade (correlation, adjusted observational, randomized).
3. Design against the subject's own biases: sample moments the owner did not choose, hide anchors, keep predictions away from the rating hand.
4. Time is the mechanism. Every relationship is a lag profile, not a single number.
5. Never fabricate certainty: when data are thin, say so and propose the experiment that would resolve it.
