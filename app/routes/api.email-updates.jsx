import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { emailUpdates, setEmailUpdates } from "../utils/email-updates.server";

// "Email me about my saved items" on the storefront, through the app proxy at
// /apps/wishlist/email-updates. Shopify signs the shop and the signed-in customer, so a
// shopper can only ever change their own choice.
const reply = (value, status = 200) => data(value, { status, headers: privateHeaders });

export async function loader({ request }) {
  const { shop, customerId, admin } = await authenticateStorefront(request);
  try {
    const { show, on, ask, signup } = await emailUpdates({ client: db, admin, shop, customerId });
    return reply(show ? { show, on, ask, signup } : { show: false });
  } catch (error) {
    console.error("Email updates could not be read", error?.name || "Error");
    return reply({ show: false }, 503);
  }
}

export async function action({ request }) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: privateHeaders });
  const { shop, customerId, admin } = await authenticateStorefront(request);
  // Other websites cannot send JSON here, so they cannot change a shopper's choice.
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) return reply({ error: "JSON required" }, 415);
  if (!customerId) return reply({ error: "Sign in first." }, 401);
  let on;
  try { on = (await request.json())?.on; } catch { /* Handled below. */ }
  if (typeof on !== "boolean") return reply({ error: "Invalid choice" }, 400);
  try {
    const result = await setEmailUpdates({ client: db, admin, shop, customerId, on });
    return reply(result, result.error ? 409 : 200);
  } catch (error) {
    console.error("Email updates could not be saved", error?.name || "Error");
    return reply({ error: "Could not be saved" }, 502);
  }
}
