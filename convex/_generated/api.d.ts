/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as auth from "../auth.js";
import type * as authCore from "../authCore.js";
import type * as checkins from "../checkins.js";
import type * as constraints from "../constraints.js";
import type * as crons from "../crons.js";
import type * as device from "../device.js";
import type * as entries from "../entries.js";
import type * as experiments from "../experiments.js";
import type * as factors from "../factors.js";
import type * as govee from "../govee.js";
import type * as goveeState from "../goveeState.js";
import type * as http from "../http.js";
import type * as push from "../push.js";
import type * as pushSubs from "../pushSubs.js";
import type * as settings from "../settings.js";
import type * as zoned from "../zoned.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  auth: typeof auth;
  authCore: typeof authCore;
  checkins: typeof checkins;
  constraints: typeof constraints;
  crons: typeof crons;
  device: typeof device;
  entries: typeof entries;
  experiments: typeof experiments;
  factors: typeof factors;
  govee: typeof govee;
  goveeState: typeof goveeState;
  http: typeof http;
  push: typeof push;
  pushSubs: typeof pushSubs;
  settings: typeof settings;
  zoned: typeof zoned;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
