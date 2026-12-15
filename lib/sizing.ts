export type TraderSettings = {
  capitalUsd: number;
  capitalKes: number;
  riskPct: number;
  maxPositionPct: number;
  derivMultiplier: number;
  defaultMarket: string;
  defaultTimeframe: string;
};

export type SizingInput = {
  market: string;
  side: "buy" | "sell" | "neutral";
  action: string;
  entry: number;
  stop: number | null;
  target1: number | null;
  target2: number | null;
};

export type Sizing =
  | { ok: false; reason: string }
  | {
      ok: true;
      capital: number;
      currency: string;
      units: number;
      unitLabel: string;
      notional: number; // amount to enter with
      stake: number | null; // Deriv multiplier stake, if a multiplier is set
      riskAmount: number; // loss if the stop is hit
      riskPctOfCapital: number;
      reward1: number | null;
      reward2: number | null;
      rr1: number | null;
      rr2: number | null;
      stopDistancePct: number;
      capped: boolean;
    };

export function capitalFor(market: string, s: TraderSettings) {
  return market === "nse"
    ? { capital: s.capitalKes, currency: "KES" }
    : { capital: s.capitalUsd, currency: market === "crypto" ? "USDT" : "USD" };
}

/**
 * Position size so that a stop-out loses at most riskPct of capital, and the
 * position never exceeds maxPositionPct of capital. Stocks round down to
 * whole shares; crypto and Deriv allow fractions.
 */
export function sizePosition(sig: SizingInput, s: TraderSettings): Sizing {
  if (sig.action !== "BUY" && sig.action !== "SELL" && sig.action !== "HOLD") {
    return { ok: false, reason: "No new position: this signal says to exit or stay out." };
  }
  if (sig.stop == null || !(sig.entry > 0)) {
    return { ok: false, reason: "This signal has no stop loss, so it can't be sized safely." };
  }
  const perUnit = Math.abs(sig.entry - sig.stop);
  if (!(perUnit > 0)) return { ok: false, reason: "Entry and stop are the same price." };
  const wrongSide =
    (sig.side === "buy" && sig.stop >= sig.entry) || (sig.side === "sell" && sig.stop <= sig.entry);
  if (wrongSide) return { ok: false, reason: "The stop is on the wrong side of the entry." };

  const { capital, currency } = capitalFor(sig.market, s);
  if (!(capital > 0)) return { ok: false, reason: "Set your capital in Settings to see position sizes." };

  const riskBudget = (capital * s.riskPct) / 100;
  const maxNotional = (capital * s.maxPositionPct) / 100;
  let units = riskBudget / perUnit;
  let capped = false;
  if (units * sig.entry > maxNotional) {
    units = maxNotional / sig.entry;
    capped = true;
  }
  const wholeShares = sig.market === "us" || sig.market === "nse";
  if (wholeShares) {
    units = Math.floor(units);
    if (units < 1) {
      return { ok: false, reason: `Your ${currency} capital and risk limit are too small for one share at this stop.` };
    }
  }
  const notional = units * sig.entry;
  const riskAmount = units * perUnit;
  const reward = (t: number | null) => (t == null ? null : units * Math.abs(t - sig.entry));
  const rr = (t: number | null) => (t == null ? null : Math.abs(t - sig.entry) / perUnit);
  const multiplier = sig.market === "deriv" && s.derivMultiplier > 1 ? s.derivMultiplier : null;

  return {
    ok: true,
    capital,
    currency,
    units,
    unitLabel: wholeShares ? "shares" : "units",
    notional,
    stake: multiplier ? notional / multiplier : null,
    riskAmount,
    riskPctOfCapital: (riskAmount / capital) * 100,
    reward1: reward(sig.target1),
    reward2: reward(sig.target2),
    rr1: rr(sig.target1),
    rr2: rr(sig.target2),
    stopDistancePct: (perUnit / sig.entry) * 100,
    capped,
  };
}
