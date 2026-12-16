// What the "Create a list" form shows: the rules in plain words, and ready-made starting
// points. Safe for the browser. The server checks every rule again (customer-lists.server.js),
// so the keys here must match DEFAULT_RULES there.
export const RULES = {
  minSavedNow: { label: "Items saved now", before: "Saved at least", after: "items now", start: 3, max: 10000 },
  minEverSaved: { label: "Items ever saved", before: "Has ever saved at least", after: "items, including removed ones", start: 3, max: 10000 },
  bought: { label: "Bought or not", start: "yes" },
  savedWithinDays: { label: "Active recently", before: "Saved something in the last", after: "days", start: 30, max: 3650 },
  notSavedWithinDays: { label: "Gone quiet", before: "Saved nothing in the last", after: "days", start: 60, max: 3650 },
  productIds: { label: "Saved certain products", start: [] },
};

// rules: null means a list filled by hand only.
export const LIST_STARTS = [
  { id: "savers", title: "Saved 3+ items", text: "Your keenest wishlist shoppers.", rules: { minSavedNow: 3 } },
  { id: "undecided", title: "Saved, never bought", text: "Still have saved items and haven’t bought through the wishlist.", rules: { minSavedNow: 1, bought: "no" } },
  { id: "recent", title: "Active recently", text: "Saved something in the last 30 days.", rules: { savedWithinDays: 30 } },
  { id: "quiet", title: "Gone quiet", text: "Saved nothing in the last 60 days.", rules: { notSavedWithinDays: 60 } },
  { id: "buyers", title: "Wishlist buyers", text: "Bought something through the wishlist.", rules: { bought: "yes" } },
  { id: "product", title: "Saved a product", text: "Saved any of the products you choose.", rules: { productIds: [] } },
  { id: "manual", title: "Pick customers myself", text: "Select people from your customers. Nobody joins automatically.", rules: null },
];

// The groups a merchant can narrow the customer picker to: the ready-made choices that need no setup.
export const PICK_GROUPS = LIST_STARTS.filter(option => option.rules && option.id !== "product");
// The most customers one form can add to a list.
export const MAX_PICKED = 500;

const inUse = (key, value) => key === "bought" ? value === "yes" || value === "no" : key === "productIds" ? Boolean(value?.length) : value != null;

// A saved list stores every rule; only the ones in use belong in the form.
export function activeRules(rules) {
  return Object.fromEntries(Object.keys(RULES).filter(key => inUse(key, rules?.[key])).map(key => [key, rules[key]]));
}

// The server ignores a rule it cannot read, which would quietly widen the list to everyone.
export function ruleProblem(rules) {
  for (const [key, value] of Object.entries(rules)) {
    if (key === "productIds" && !value?.length) return "Choose at least one product.";
    const { max } = RULES[key];
    if (max && !(/^\d+$/.test(String(value ?? "")) && Number(value) <= max)) return `Enter a whole number from 0 to ${max.toLocaleString("en")} in each rule.`;
  }
  return "";
}

const NAMES = {
  minSavedNow: value => String(value) === "1" ? "Has saved items" : `Saved ${value}+ items`,
  minEverSaved: value => `Ever saved ${value}+ items`,
  bought: value => value === "yes" ? "Wishlist buyers" : "Never bought",
  savedWithinDays: value => `Saved in the last ${value} days`,
  notSavedWithinDays: value => `No saves in the last ${value} days`,
  productIds: value => value.length ? `Saved ${value[0].title || `product ${value[0].id}`}${value.length > 1 ? ` or ${value.length - 1} more` : ""}` : "Saved certain products",
};

export function suggestedName(rules) {
  if (!rules) return "Hand-picked customers";
  const parts = Object.entries(rules).map(([key, value]) => NAMES[key](value));
  if (!parts.length) return "All wishlist customers";
  return parts.map((part, index) => index ? part[0].toLowerCase() + part.slice(1) : part).join(", ").slice(0, 80);
}

export function uniqueName(name, taken) {
  const used = new Set(taken.map(entry => entry.trim().toLowerCase()));
  let result = name;
  for (let number = 2; used.has(result.toLowerCase()); number++) result = `${name.slice(0, 80 - ` (${number})`.length)} (${number})`;
  return result;
}
