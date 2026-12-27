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
import type * as candles from "../candles.js";
import type * as crons from "../crons.js";
import type * as cycle from "../cycle.js";
import type * as http from "../http.js";
import type * as ingest from "../ingest.js";
import type * as maintenance from "../maintenance.js";
import type * as markets from "../markets.js";
import type * as pushData from "../pushData.js";
import type * as plans from "../plans.js";
import type * as push from "../push.js";
import type * as notifications from "../notifications.js";
import type * as signals from "../signals.js";
import type * as users from "../users.js";
import type * as lib_access from "../lib/access.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "adviser": typeof adviser;
  "auth": typeof auth;
  "candles": typeof candles;
  "crons": typeof crons;
  "cycle": typeof cycle;
  "http": typeof http;
  "ingest": typeof ingest;
  "maintenance": typeof maintenance;
  "markets": typeof markets;
  "pushData": typeof pushData;
  "plans": typeof plans;
  "push": typeof push;
  "notifications": typeof notifications;
  "signals": typeof signals;
  "users": typeof users;
  "lib/access": typeof lib_access;
}>;

export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
