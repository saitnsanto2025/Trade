import { STRATEGY } from "./cycle/signal";

/*
 * Models whose score was tested and found not to work. Their number is never
 * shown, sorted by, or used to filter alerts.
 *   NSE 60-session model: failed on 26 December 2026. High scores beat low ones
 *   only from 2023 on, and the number was wrong as a probability. Details are in
 *   Data-collector, stock-ai/docs/NSE_CONFIDENCE_CHECK.md.
 *   US 5-day model: failed on 26 December 2026. Signals scoring 60 or more said
 *   70% on average and won 42%. See US_CONFIDENCE_CHECK.md in the same place.
 *   Deriv bot: failed on 26 December 2026. It said 77% on average and won 27%,
 *   and higher numbers won less often. See DERIV_CONFIDENCE_CHECK.md.
 * DCA scores say how cheap or dear a price is.
 */
export const scoreFailed = (market: string, strategy: string) => ["nse", "us", "deriv"].includes(market) && strategy !== STRATEGY;

export const FAILED_NOTE = "No confidence number: this model's score was tested on past signals and wasn't reliable enough to show.";
