import { STRATEGY } from "./cycle/signal";

/*
 * Models whose score was tested and found not to work. Their number is never
 * shown, sorted by, or used to filter alerts.
 *   NSE 60-session model: failed on 26 December 2026. High scores beat low ones
 *   only from 2023 on, and the number was wrong as a probability. Details are in
 *   Data-collector, stock-ai/docs/NSE_CONFIDENCE_CHECK.md.
 */
export const scoreFailed = (market: string, strategy: string) => market === "nse" && strategy !== STRATEGY;

export const FAILED_NOTE = "No confidence number: this model's score was tested on past signals and wasn't reliable enough to show.";
