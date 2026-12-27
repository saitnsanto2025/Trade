/**
 * NSE companies whose price can't be judged by its own past: they no longer
 * trade, have no business left, or are insolvent. The engine reads only prices,
 * so a collapse looks to it like a bargain.
 *
 * suspended: can't be bought or sold on the exchange, so no signal at all.
 * otherwise: buy signals are held back; sell and stay-out signals still show.
 *
 * Checked by hand on CHECKED against the sources below. Review it every few
 * months, and when a company here recovers, resumes trading or is delisted.
 */
export const CHECKED = "27 December 2026";

export type Troubled = { suspended?: true; why: string; source: string };
export const TROUBLED: Record<string, Troubled> = {
  UMME: { why: "Umeme lost its licence to distribute power in Uganda in March 2025 and has no operating business. What it is worth depends on a compensation claim against the Ugandan government", source: "https://www.billionaires.africa/2026/08/05/umeme-ugandas-former-power-monopoly-chaired-by-patrick-bitature-has-lost-85-of-its-value/" },
  UCHM: { why: "Uchumi is insolvent and working through an arrangement with the people it owes. Its shares move on speculation", source: "https://kenyanstocks.com/stock/nse/UCHM" },
  MSC: { suspended: true, why: "Mumias Sugar is in receivership and its shares have been suspended since 2019", source: "https://www.businessdailyafrica.com/bd/markets/capital-markets/long-drawn-receiverships-spook-investors-in-suspended-nse-stocks-5581834" },
  ARM: { suspended: true, why: "ARM Cement is insolvent and its shares have been suspended for years", source: "https://www.businessdailyafrica.com/bd/markets/capital-markets/long-drawn-receiverships-spook-investors-in-suspended-nse-stocks-5581834" },
  DCON: { suspended: true, why: "Deacons is under administration and its shares have been suspended for years", source: "https://www.businessdailyafrica.com/bd/markets/capital-markets/long-drawn-receiverships-spook-investors-in-suspended-nse-stocks-5581834" },
  TCL: { suspended: true, why: "TransCentury is in receivership and its shares have been suspended since June 2025", source: "https://tukio.co.ke/nse-suspends-troubled-transcentury-and-ea-cables-from-trading/" },
  CABL: { suspended: true, why: "East African Cables is under administration and its shares have been suspended since June 2025. A buyer is taking it over", source: "https://nation.africa/kenya/business/companies/east-african-cables-set-to-rise-from-insolvency-after-getting-new-investor-5467402" },
  BAMB: { suspended: true, why: "Bamburi has been bought by Amsons and its shares have been suspended since 2025, ahead of leaving the exchange", source: "https://kenyanwallstreet.com/bamburi-h1-2026" },
};

export const troubled = (market: string, symbol: string): Troubled | undefined => (market === "nse" ? TROUBLED[symbol] : undefined);
