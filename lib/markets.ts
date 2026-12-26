/*
 * Markets kept off the platform. Their bots still send signals and results,
 * and these are still recorded; they are just not shown, and send no alerts.
 *
 * Deriv: hidden on 26 December 2026. Replayed over five years its signals won
 * no more often than on random prices, and lost money after costs. See
 * Data-collector, stock-ai/docs/DERIV_CONFIDENCE_CHECK.md.
 *
 * To bring a market back, take it out of this list.
 */
export const HIDDEN_MARKETS: string[] = ["deriv"];

export const isHidden = (market: string) => HIDDEN_MARKETS.includes(market);

/** A saved or linked market, or all markets if that one is hidden. */
export const visibleMarket = (market: string) => (isHidden(market) ? "all" : market);
