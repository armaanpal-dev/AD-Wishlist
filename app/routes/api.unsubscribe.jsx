import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";

function tokenFrom(request) {
  const token = new URL(request.url).searchParams.get("token");
  if (!/^[a-f0-9]{48}$/.test(token || "")) throw new Response("Invalid unsubscribe link", { status: 400 });
  return token;
}
export async function loader({ request }) {
  await authenticateStorefront(request);
  const token = tokenFrom(request);
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Wishlist email preferences</title><body><main><h1>Stop wishlist emails</h1><p>Confirm below to stop this store’s wishlist emails, such as reminders and back-in-stock alerts.</p><form method="post" action="?token=${token}"><button type="submit">Unsubscribe</button></form></main></body></html>`, { headers: { ...privateHeaders, "Content-Type": "text/html; charset=utf-8", "Referrer-Policy": "no-referrer" } });
}
export async function action({ request }) {
  const { shop } = await authenticateStorefront(request);
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const token = tokenFrom(request);
  await db.emailPreference.updateMany({ where: { unsubscribeToken: token, wishlist: { shop } }, data: { subscribed: false } });
  return new Response("You are unsubscribed from this store’s wishlist emails.", { headers: { ...privateHeaders, "Content-Type": "text/plain; charset=utf-8" } });
}
