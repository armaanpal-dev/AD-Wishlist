import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { guestRecoveryAvailable, requestGuestRecovery, confirmGuestRecovery } from "../utils/guest-recovery.server";
export async function loader({ request }) {
  const { shop } = await authenticateStorefront(request);
  return data({ enabled: guestRecoveryAvailable(await db.settings.findUnique({ where: { shop } })) }, { headers: privateHeaders });
}
export async function action({ request }) {
  const { shop, customerId, admin } = await authenticateStorefront(request);
  if (request.method !== "POST") throw new Response("Method not allowed", { status: 405 });
  const raw = await request.text(); if (raw.length > 3000) throw new Response("Request too large", { status: 413 });
  let body; try { body = JSON.parse(raw); } catch { throw new Response("Invalid JSON", { status: 400 }); }
  if (body?.intent === "confirm") return data(await confirmGuestRecovery(shop, admin, body.token, customerId), { headers: privateHeaders });
  if (body?.intent !== "request" || customerId) throw new Response("Use guest email recovery or sign in through Shopify", { status: 400 });
  await requestGuestRecovery(shop, admin, body.sessionId, body.email);
  return data({ success: true, message: "If this email is subscribed and the list is eligible, a confirmation link will arrive. Requests are limited to one per email per day and ten per store per day." }, { headers: privateHeaders });
}
