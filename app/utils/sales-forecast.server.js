import { forecastWindow, summarizeSalesForecast } from "./sales-forecast.js";

const HISTORY = `query ForecastOrders($query: String!, $after: String) {
  shop { createdAt }
  orders(first: 5, after: $after, query: $query, sortKey: CREATED_AT) {
    nodes { id createdAt test cancelledAt displayFinancialStatus currentSubtotalPriceSet { shopMoney { amount currencyCode } }
      lineItems(first: 50) { nodes { currentQuantity variant { id } } pageInfo { hasNextPage } }
    } pageInfo { hasNextPage endCursor }
  }
}`;
export async function loadSalesForecast(admin, now = new Date()) {
  const { start, end } = forecastWindow(now), orders = [], seen = new Set(), cursors = new Set();
  const query = `created_at:>='${start.toISOString()}' created_at:<'${end.toISOString()}'`;
  const deadline = Date.now() + 30000;
  try {
    let after = null, complete = false;
    for (let page = 0; page < 100; page++) {
      if (Date.now() > deadline) throw new Error();
      const response = await admin.graphql(HISTORY, { variables: { query, after } });
      const json = await response.json(), data = json.data;
      const created = new Date(data?.shop?.createdAt).getTime();
      if (json.errors?.length || !Number.isFinite(created) || created > start.getTime() || !Array.isArray(data?.orders?.nodes) || typeof data.orders.pageInfo?.hasNextPage !== "boolean") throw new Error();
      for (const order of data.orders.nodes) {
        if (!/^gid:\/\/shopify\/Order\/[1-9]\d*$/.test(order?.id || "") || seen.has(order.id)) throw new Error();
        seen.add(order.id); orders.push(order);
      }
      if (!data.orders.pageInfo.hasNextPage) { complete = true; break; }
      after = data.orders.pageInfo.endCursor;
      if (!after || cursors.has(after) || !data.orders.nodes.length) throw new Error();
      cursors.add(after);
    }
    if (!complete) throw new Error();
    const ids = [...new Set(orders.flatMap(order => order.lineItems?.nodes || []).map(line => line.variant?.id).filter(Boolean))];
    if (ids.length > 200) throw new Error();
    const inventory = await loadForecastStock(admin, ids);
    return summarizeSalesForecast(orders, inventory, now);
  } catch { return { available: false, reason: "A complete 56-day Shopify history could not be verified. Check order permissions and store age. The interactive limit is 500 orders, 50 lines per order and 200 variants; larger histories require background processing. No estimates are shown from partial history." }; }
}

export async function loadForecastStock(admin, ids) {
  const inventory = new Map();
  for (let offset = 0; offset < ids.length; offset += 50) {
    const batch = ids.slice(offset, offset + 50);
    try {
      const response = await admin.graphql(`query ForecastStock($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id displayName inventoryQuantity inventoryPolicy inventoryItem { tracked } } } }`, { variables: { ids: batch } });
      const json = await response.json();
      // Sales history remains useful when stock access is unavailable; never invent a stock gap.
      if (json.errors?.length || !Array.isArray(json.data?.nodes) || json.data.nodes.length !== batch.length) continue;
      json.data.nodes.forEach((node, i) => { if (node?.id === batch[i]) inventory.set(node.id, node); });
    } catch { /* Missing stock never becomes an invented replenishment quantity. */ }
  }
  return inventory;
}
