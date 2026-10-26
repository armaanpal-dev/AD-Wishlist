import { authenticate } from "../shopify.server";
import { redactShop } from "../utils/privacy.server";
export async function action({ request }) {
  const { shop } = await authenticate.webhook(request);
  await redactShop(shop);
  return new Response(null, { status: 200 });
}
