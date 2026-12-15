import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type Me = NonNullable<FunctionReturnType<typeof api.users.me>>;
export type Signal = NonNullable<FunctionReturnType<typeof api.signals.board>>[number];
export type MarketRow = NonNullable<FunctionReturnType<typeof api.markets.overview>>[number];
export type ChartData = NonNullable<FunctionReturnType<typeof api.candles.range>>;
export type Instrument = NonNullable<FunctionReturnType<typeof api.candles.instruments>>[number];
export type Performance = NonNullable<FunctionReturnType<typeof api.markets.performance>>;
