import { authenticateStorefront } from "../utils/storefront.server";
import { PUSH_WORKER } from "../utils/push-worker";
export async function loader({ request }) {
  await authenticateStorefront(request);
  return new Response(PUSH_WORKER, { headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" } });
}
