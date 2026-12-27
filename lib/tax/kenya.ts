/**
 * Kenyan tax rules and arithmetic behind the super admin's money adviser.
 * Every rate below was read from the source beside it on CHECKED. The adviser
 * quotes these and the calculator uses them; the AI never does its own sums.
 */
export const CHECKED = Date.UTC(2026, 11, 27);

const ITA = "https://www.kra.go.ke/images/publications/Income-Tax-Act-2026.pdf";
const TPA = "https://www.kra.go.ke/images/publications/Tax-Procedures-Act--2026.pdf";
const PWC = "https://taxsummaries.pwc.com/kenya";
const TRUSTS = "https://cms.law/en/ken/news-information/kenya-s-trust-administration-act-2026-key-changes-for-trusts-trustees-and-families";

export const COMPANY_TAX = 0.3;
export const DIVIDEND_TAX = 0.05;
export const VAT = 0.16;
export const CAR_CAP = 3_000_000;
export const CAR_BENEFIT = 0.24; // 2% of cost a month
const SHIF = 0.0275;
const HOUSING = 0.015; // employee, and the same again from the employer
const RELIEF = 28_800;
const BANDS: [number, number][] = [
  [288_000, 0.1],
  [100_000, 0.25],
  [5_612_000, 0.3],
  [3_600_000, 0.325],
  [Infinity, 0.35],
];

export type Rule = { title: string; text: string; source: string; url: string };
export const RULES: Rule[] = [
  { title: "Company tax", text: "A Kenyan company pays 30% on its profit. Costs count only if they were wholly for the business and backed by an electronic (eTIMS) invoice, unless exempted. Family and personal costs never count.", source: "Income Tax Act, s.16 and Third Schedule", url: ITA },
  { title: "Dividends", text: "5% withheld when a Kenyan resident is paid, and that is the final tax. 15% for non-residents. Nothing when the receiver is a Kenyan company holding at least 12.5% of the votes.", source: "PwC Kenya, Income determination", url: `${PWC}/corporate/income-determination` },
  { title: "Company money or property used by an owner", text: "Cash or assets passed to a shareholder or relative, a debt cancelled for them, or a bill paid for them is treated as a dividend and taxed.", source: "Income Tax Act, s.7(1)(b)", url: ITA },
  { title: "Profits left in the company", text: "KRA can treat profits kept back as paid out if they could have been distributed without harming the business. A fixed 60% minimum was proposed in 2026 and dropped. Keep a written reason for holding cash.", source: "Income Tax Act, s.24", url: ITA },
  { title: "Tax on pay", text: "10% on the first KES 288,000 a year, 25% on the next 100,000, 30% on the next 5,612,000, 32.5% on the next 3,600,000, then 35%. Relief of KES 2,400 a month.", source: "PwC Kenya, Personal income", url: `${PWC}/individual/taxes-on-personal-income` },
  { title: "Deductions from pay", text: "SHIF 2.75%. Housing levy 1.5% from the employee and 1.5% from the employer. NSSF 6% each, on pay up to KES 108,000 a month.", source: "PwC Kenya, Other taxes", url: `${PWC}/corporate/other-taxes` },
  { title: "Company car used privately", text: "Taxed as pay at 2% of the car's cost each month, or KRA's own rate if higher. If private use is limited and proven, KRA can accept less.", source: "Income Tax Act, s.5(2B)", url: ITA },
  { title: "Writing off what the company buys", text: "Vehicles, computers and software 25% a year. Furniture and commercial buildings 10% a year. For a car that isn't a commercial vehicle, only the first KES 3 million counts.", source: "Income Tax Act, Second Schedule", url: ITA },
  { title: "VAT", text: "16%. Registration is required from KES 5 million of taxable sales in 12 months. VAT on business purchases can be claimed back, but not on passenger cars, their repairs, restaurants or entertainment, unless that is the business itself.", source: "PwC Kenya, Other taxes; VAT Act, s.17(4)", url: "https://www.kra.go.ke/images/publications/Value-Added-Tax-Act-2026.pdf" },
  { title: "Selling property or shares", text: "15% of the gain. Shares listed on the Nairobi exchange are exempt. So is your own home if you lived in it for the three years before selling.", source: "PwC Kenya, Other taxes; Income Tax Act, First Schedule para 36", url: `${PWC}/corporate/other-taxes` },
  { title: "Owning part of a company", text: "Dividends normally follow the shares, so paying one owner means paying the others too. Ordinary decisions pass with more than half the votes. Major ones, a special resolution, need 75%, so an owner with more than 25% can block those but can't push anything through alone.", source: "Chambers, Corporate Governance 2026; Companies Act 2015", url: "https://gpg-pdf.chambers.com/corporate-governance-2026/410/" },
  { title: "Dealing with your own company", text: "The other shareholders must approve loans to a director and large sales of property between the company and a director. A director must declare any personal interest in a deal.", source: "Companies Act 2015, s.151, s.158 and s.164", url: "https://www.sheriaplex.com/kenya-acts/3244-section-164-loans-to-directors-to-be-approved-by-members" },
  { title: "Moving property to a spouse, family or your own company", text: "A transfer to a spouse, immediate family, or a company owned 100% by you or your family isn't treated as a sale for capital gains tax. Stamp duty is a separate question.", source: "Income Tax Act, Eighth Schedule para 6(2)", url: ITA },
  { title: "Stamp duty", text: "4% on property in towns, 2% in rural areas, 1% on unlisted shares. Listed shares are exempt.", source: "PwC Kenya, Other taxes", url: `${PWC}/corporate/other-taxes` },
  { title: "Rent from homes", text: "Up to KES 15 million of rent a year can be taxed at a flat 7.5% of the rent, with no costs deducted. The return is due by the 20th of the next month.", source: "PwC Kenya, Personal income", url: `${PWC}/individual/taxes-on-personal-income` },
  { title: "Family trusts", text: "A family trust can hold property for the family but can't trade. It must be registered, with its real beneficiaries listed, and file every year. Trusts that existed on 25 September 2026 have 24 months to comply. Moving property into a registered family trust is free of capital gains tax and stamp duty.", source: "CMS Kenya on the Trust Administration Act 2026; Income Tax Act, First Schedule", url: TRUSTS },
  { title: "Income inside a trust", text: "The trustee is taxed on the trust's income. Beneficiaries aren't taxed on it again. A trust doesn't make income tax-free.", source: "Income Tax Act, s.11", url: ITA },
  { title: "Offshore companies", text: "A company managed and controlled from Kenya is tax resident in Kenya wherever it was registered.", source: "Deloitte, Kenya Highlights 2026", url: "https://www.deloitte.com/content/dam/assets-shared/docs/services/tax/2026/dttl-tax-kenyahighlights-2026.pdf" },
  { title: "Schemes set up only to avoid tax", text: "KRA can ignore a scheme whose purpose was the tax benefit, going back five years, and charge a penalty of double the tax avoided. You can ask for a private ruling before a complex deal.", source: "Tax Procedures Act, s.18A and s.85", url: TPA },
  { title: "Evasion", text: "Leaving out income, false invoices and false records are crimes: a fine of up to KES 10 million or double the tax evaded, whichever is higher, up to 10 years in prison, or both. Anyone who helps faces the same.", source: "Tax Procedures Act, s.97, s.101 and s.104", url: TPA },
  { title: "Filing dates from 1 January 2027", text: "Individuals: end of the fourth month after the year. Companies: end of the sixth month after their year ends.", source: "PwC Kenya, Finance Act 2026", url: "https://www.pwc.com/ke/en/assets/pdf/tax-alert-finance-act-2026.pdf" },
];

/** KRA's 2026 amnesty; shown only while it runs (ends 31 December 2026, Nairobi time). */
export const AMNESTY = {
  until: Date.UTC(2026, 11, 31, 21),
  text: "KRA's tax amnesty ends on 31 December 2026. If you or your company owe tax for any period up to 31 December 2025, paying all of the tax itself by then clears the penalties, interest and fines on it.",
  url: "https://www.kra.go.ke/individual/2389-taxpayer-guidelines-on-the-implementation-of-tax-amnesty-2026",
};

/** Income tax for a year on taxable pay, after personal relief. */
export function payTax(yearly: number) {
  let left = Math.max(0, yearly);
  let tax = 0;
  for (const [width, rate] of BANDS) {
    const slice = Math.min(left, width);
    tax += slice * rate;
    left -= slice;
  }
  return Math.max(0, tax - RELIEF);
}

/** What the company must earn to put `net` in your hand as extra pay, on top of `pay` a year. */
export function viaPay(net: number, pay: number) {
  const inHand = (s: number) => {
    const taxable = s * (1 - SHIF - HOUSING);
    return taxable - (payTax(pay + taxable) - payTax(pay));
  };
  let lo = net;
  let hi = net * 3 + 1;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (inHand(mid) < net) lo = mid;
    else hi = mid;
  }
  return hi * (1 + HOUSING);
}

/** The same through a dividend from taxed profit. */
export const viaDividend = (net: number) => net / (1 - DIVIDEND_TAX) / (1 - COMPANY_TAX);

export const ITEMS = {
  car: { label: "Car", rate: 0.25, vat: false, land: false },
  van: { label: "Van, pickup or lorry", rate: 0.25, vat: true, land: false },
  computer: { label: "Computers or software", rate: 0.25, vat: true, land: false },
  furniture: { label: "Furniture or fittings", rate: 0.1, vat: true, land: false },
  commercial: { label: "Shop, office or warehouse", rate: 0.1, vat: false, land: true },
  rental: { label: "House to rent out", rate: 0, vat: false, land: true },
  land: { label: "Land", rate: 0, vat: false, land: true },
  home: { label: "Home to live in", rate: 0, vat: false, land: true },
} as const;
export type Item = keyof typeof ITEMS;

export type Purchase = {
  item: Item;
  price: number; // what you pay the seller, VAT included if any
  privateUse: boolean; // you or your family would also use it
  vatRegistered: boolean;
  pay: number; // your taxable pay a year now
  years: number; // how long it is kept
  rural: boolean;
  share?: number; // your part of the company, 0 to 1; left out means all of it
};
export type Route = { key: "company" | "dividend" | "pay"; title: string; profit: number; tax: number; steps: { label: string; amount: number }[] };
export type Comparison = { routes: Route[]; best: Route["key"]; gap: number; notes: string[]; payout: number | null };

/**
 * How much company profit, before tax, each way of paying uses up. Relief is
 * counted only for the years the thing is kept, with no resale value.
 */
export function comparePurchase(p: Purchase): Comparison {
  const item = ITEMS[p.item];
  const share = p.share ?? 1;
  if (!(share > 0 && share <= 1)) throw new Error("Your share must be between 0 and 100%.");
  if (!(p.price > 0) || !(p.years > 0) || p.pay < 0) throw new Error("Enter a price and how long you'd keep it.");
  const duty = item.land ? p.price * (p.rural ? 0.02 : 0.04) : 0;
  const cost = p.price + duty;
  const privately = p.item === "home" || (p.privateUse && p.item !== "rental");
  const vehicle = p.item === "car" || p.item === "van";
  const notes: string[] = [];

  let company: Route;
  if (privately && !vehicle) {
    // Bought for an owner's own use: treated as a payout, with no business relief.
    const profit = viaDividend(cost);
    company = { key: "company", title: "The company buys it", profit, tax: profit - p.price, steps: [
      { label: "Price", amount: p.price },
      ...(duty ? [{ label: "Stamp duty", amount: duty }] : []),
      { label: "Company tax and dividend tax, as it's treated as a payout to you", amount: profit - cost },
    ] };
    notes.push("Putting something for your own use in the company's name doesn't save tax. KRA treats it as a payment to you.");
  } else {
    const vatBack = item.vat && p.vatRegistered && !privately ? (p.price * VAT) / (1 + VAT) : 0;
    const net = cost - vatBack;
    const written = Math.min(p.item === "car" ? CAR_CAP : Infinity, net - duty) * Math.min(1, item.rate * p.years);
    const profitForPrice = (net - COMPANY_TAX * written) / (1 - COMPANY_TAX);
    const benefit = privately ? (payTax(p.pay + p.price * CAR_BENEFIT) - payTax(p.pay)) * p.years : 0;
    const benefitCost = benefit ? Math.min(viaDividend(benefit), viaPay(benefit / p.years, p.pay + p.price * CAR_BENEFIT) * p.years) : 0;
    const profit = profitForPrice + benefitCost;
    company = { key: "company", title: "The company buys it", profit, tax: profit - p.price + vatBack, steps: [
      { label: "Price", amount: p.price },
      ...(duty ? [{ label: "Stamp duty", amount: duty }] : []),
      ...(vatBack ? [{ label: "VAT claimed back", amount: -vatBack }] : []),
      { label: "Company tax that can't be written off", amount: profitForPrice - net },
      ...(benefitCost ? [{ label: `Tax on your private use, over ${p.years} year${p.years === 1 ? "" : "s"}`, amount: benefitCost }] : []),
    ] };
    if (p.item === "car") notes.push("VAT on a passenger car can't be claimed back, and only the first KES 3 million of its cost can be written off.");
    if (privately) notes.push("If you hardly use it privately, keep a mileage log. KRA can accept a lower figure, but only with proof.");
    if (!privately) notes.push("This only holds if it's truly for the business, the company pays, the invoice is in the company's name and it's an eTIMS invoice.");
  }
  if (p.item === "home") notes.push("Own the home you live in yourself: after three years there you can sell it with no capital gains tax. A company loses that.");
  if (p.item === "rental" || p.item === "land" || p.item === "commercial") notes.push("If the company owns it, getting the sale money out to you later costs another 5% dividend tax. Compare that with the protection a company gives.");
  if (p.item === "commercial") notes.push("A commercial building can carry 16% VAT. Ask the seller before you agree a price; it isn't in these figures.");

  // Dividends follow the shares: to pay you, the company pays every owner.
  const payout = share < 1 ? cost / (1 - DIVIDEND_TAX) / share : null;
  if (payout) {
    const others = Math.round((1 - share) * 1000) / 10;
    notes.push(`The other owners get ${others}% of any dividend, so the company would have to pay out KES ${Math.round(payout).toLocaleString("en-US")} in all for you to afford this.`);
    if (privately) notes.push("The company's money is partly the other owners'. Get their written agreement before it pays for anything you or your family will use.");
    else notes.push(`If the company buys it, the company owns it. Your part of its value is ${Math.round(share * 1000) / 10}%, not all of it.`);
    notes.push("Extra salary goes only to you, so the other owners or directors need to agree, and it has to be fair pay for the work you do.");
  }

  const own = (key: "dividend" | "pay", title: string, profit: number, label: string): Route => ({
    key, title, profit, tax: profit - p.price,
    steps: [{ label: "Price", amount: p.price }, ...(duty ? [{ label: "Stamp duty", amount: duty }] : []), { label, amount: profit - cost }],
  });
  const routes = [
    company,
    own("dividend", "Pay yourself a dividend, then buy it", viaDividend(cost), "Company tax and dividend tax"),
    own("pay", "Pay yourself more salary, then buy it", viaPay(cost, p.pay), "Tax on pay, SHIF and housing levy"),
  ];
  const low = Math.min(...routes.map((r) => r.profit));
  // On a tie, keep it in your own name: simpler, and yours to sell.
  const best = [...routes.slice(1), routes[0]].find((r) => r.profit <= low * 1.005)!;
  const others = routes.filter((r) => r.key !== best.key).map((r) => r.profit);
  return { routes, best: best.key, gap: Math.max(0, Math.min(...others) - best.profit), notes, payout };
}

export type Snapshot = {
  business: string;
  etims: boolean;
  asOf: number;
  outstanding: number;
  months: { month: string; received: number; invoiced: number; vat: number; spent: { category: string; amount: number }[] }[];
};

const OWNER_SPEND = ["Personal", "Family & Support", "Savings & Investments"];
export const VAT_THRESHOLD = 5_000_000;

/** The last 12 months of the company's books, and what needs attention in them. */
export function readBooks(s: Snapshot, share = 1) {
  const year = s.months.slice(-12);
  const sum = (f: (m: Snapshot["months"][number]) => number) => year.reduce((a, m) => a + f(m), 0);
  const spent = new Map<string, number>();
  for (const m of year) for (const e of m.spent) spent.set(e.category, (spent.get(e.category) ?? 0) + e.amount);
  const of = (names: string[]) => names.reduce((a, n) => a + (spent.get(n) ?? 0), 0);
  const all = [...spent.values()].reduce((a, b) => a + b, 0);
  const owner = of(OWNER_SPEND);
  const taxes = of(["Taxes & Compliance"]);
  const equipment = of(["Equipment"]);
  const invoiced = sum((m) => m.invoiced);
  const costs = all - owner - taxes - equipment;
  const profit = invoiced - costs;
  const vat = sum((m) => m.vat);
  const flags: string[] = [];
  if (owner > 0) flags.push("Personal, family and savings spending is recorded in the company's books. It can't be claimed as a cost, and if the company paid it KRA can tax it as a dividend. Pay it from your own salary or dividends.");
  if (invoiced >= VAT_THRESHOLD && vat <= 0) flags.push("Sales passed KES 5 million in 12 months with no VAT on the invoices. If those sales are taxable, the company must register for VAT.");
  if (!s.etims) flags.push("eTIMS is switched off in the company's settings. Without electronic invoices, your customers can't claim what they pay you.");
  if (invoiced > 0 && costs <= 0) flags.push("Almost no costs are recorded. Any missing cost means paying tax you don't owe.");
  if (invoiced <= 0 && all <= 0) flags.push("The company's books have no invoices or costs for the last 12 months, so nothing can be worked out from them yet.");
  const afterTax = Math.max(0, profit) * (1 - COMPANY_TAX);
  return {
    yours: afterTax * share, yoursInHand: afterTax * share * (1 - DIVIDEND_TAX),
    invoiced, received: sum((m) => m.received), costs, equipment, owner, taxes, vat, profit,
    tax: Math.max(0, profit) * COMPANY_TAX,
    top: [...spent].filter(([k]) => !OWNER_SPEND.includes(k)).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([category, amount]) => ({ category, amount })),
    flags,
  };
}
