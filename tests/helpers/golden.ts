// Golden examples from ARCHITECTURE §8.2, checked by hand. Every expected value is written
// literally here; the tests import these and must never compute their own expectations.

export const G01 = {
  baseDoughG: "600",
  cookies: 12,
  cookieWeightG: "50",
  totalDoughG: "600",
  factor: "1.0000",
};
export const G02 = {
  baseDoughG: "600",
  cookies: 12,
  cookieWeightG: "70",
  totalDoughG: "840",
  factor: "1.4000",
};
export const G03 = {
  eggQty: "1",
  baseDoughG: "600",
  cookies: 12,
  cookieWeightG: "70", // factor 1.4
  eggWac: "60.00",
  displayQty: "1.4",
  costQty: "2",
  lineCost: "Rs. 120.00",
};
export const G04 = {
  before: { stockQty: "500", avgUnitCost: "2.00" },
  purchase: { packs: 2, packSize: "500", pricePerPack: "1100.00" },
  stockAfter: "1500",
  purchaseTotal: "Rs. 2,200.00",
  /** Stored at 8 dp. */
  wacAfter: "2.13333333",
  value: "Rs. 3,200.00",
};
export const G05 = {
  consumeQty: "300",
  cost: "Rs. 640.00",
  wacAfter: "2.13333333",
  stockAfter: "1200",
};
export const G06 = {
  small: {
    eggs: "3",
    baseDoughG: "900",
    cookies: 1,
    cookieWeightG: "300",
    scaled: "1.0000",
    costQty: "1",
  },
  large: {
    eggs: "3",
    baseDoughG: "600",
    cookies: 10,
    cookieWeightG: "120",
    scaled: "6",
    costQty: "6",
  },
};
export const G07 = {
  ovenMinutes: 90,
  ovenRate: "150",
  ovenCost: "225.0000",
  doughsG: ["600", "900"],
  shares: ["90.0000", "135.0000"],
};
export const G08 = {
  ovenCost: "100.00",
  doughsG: ["500", "500", "500"],
  shares: ["33.3334", "33.3333", "33.3333"],
  sum: "100.0000",
};
export const G09 = { ovenMinutes: 45, ovenRate: "150", doughsG: ["840"], shares: ["112.5000"] };
export const G10 = {
  lines: [
    { name: "flour", qty: "300", gramsPerUnit: "1" },
    { name: "butter", qty: "200", gramsPerUnit: "1" },
    { name: "milk", qty: "50", gramsPerUnit: "1.03" },
    { name: "eggs", qty: "2", gramsPerUnit: "50" },
  ],
  estimatedDoughG: "651.5",
};
export const G11 = {
  ingredientCost: "1000.00",
  ovenCost: "225.00",
  cookiesProduced: 24,
  wasteCount: 2,
  costPerCookie: "Rs. 51.04",
  costPerCookieExactPrefix: "51.0416",
  saleable: 22,
  costPerSaleable: "Rs. 55.68",
};
export const G12 = {
  before: { stockQty: "0", avgUnitCost: "1.80" },
  purchase: { packs: 1, packSize: "1000", pricePerPack: "2100" },
  wacAfter: "2.10",
};
export const G13 = {
  before: { stockQty: "100", avgUnitCost: "2.00" },
  consumeQty: "100.0001",
  code: "INSUFFICIENT_STOCK",
};
export const G14 = [
  { input: "1234.5", expected: "Rs. 1,234.50" },
  { input: "0.005", expected: "Rs. 0.01" },
];
export const G15 = {
  options: [
    { packSize: "500", latestPrice: "900" },
    { packSize: "1000", latestPrice: "1700" },
  ],
  value: "1.70",
  source: "LATEST_PRICE",
};
