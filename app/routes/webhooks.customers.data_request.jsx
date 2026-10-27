import { authenticate } from "../shopify.server";
import db from "../db.server";
import { exportCustomer } from "../utils/privacy.server";
export async function action({ request }) {
  const { shop, payload } = await authenticate.webhook(request);
  const customerId = String(payload.customer.id);
  const requestId = String(payload.data_request.id);
  const exported = JSON.parse(JSON.stringify(await exportCustomer(shop, customerId, payload.orders_requested || [])));
  await db.dataRequest.upsert({
    where: { shop_requestId: { shop, requestId } },
    update: { data: exported },
    create: { shop, requestId, customerId, data: exported },
  });
  return new Response(null, { status: 200 });
}
