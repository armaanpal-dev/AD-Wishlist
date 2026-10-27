import { authenticate } from "../shopify.server";
import { redactCustomer } from "../utils/privacy.server";
export async function action({ request }) {
  const { shop, payload } = await authenticate.webhook(request);
  await redactCustomer(shop, payload.customer.id, payload.orders_to_redact || []);
  return new Response(null, { status: 200 });
}
