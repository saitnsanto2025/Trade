/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as adviser from "../adviser.js";
import type * as auth from "../auth.js";
import type * as brief from "../brief.js";
import type * as candles from "../candles.js";
import type * as crons from "../crons.js";
import type * as cycle from "../cycle.js";
import type * as fx from "../fx.js";
import type * as http from "../http.js";
import type * as ingest from "../ingest.js";
import type * as lib_access from "../lib/access.js";
import type * as maintenance from "../maintenance.js";
import type * as markets from "../markets.js";
import type * as notifications from "../notifications.js";
import type * as plans from "../plans.js";
import type * as push from "../push.js";
import type * as pushData from "../pushData.js";
import type * as signals from "../signals.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  adviser: typeof adviser;
  auth: typeof auth;
  brief: typeof brief;
  candles: typeof candles;
  crons: typeof crons;
  cycle: typeof cycle;
  fx: typeof fx;
  http: typeof http;
  ingest: typeof ingest;
  "lib/access": typeof lib_access;
  maintenance: typeof maintenance;
  markets: typeof markets;
  notifications: typeof notifications;
  plans: typeof plans;
  push: typeof push;
  pushData: typeof pushData;
  signals: typeof signals;
  users: typeof users;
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
