import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { creatorSummaries } from "../utils/affiliates.server";
export async function loader({ request }) {
  const { shop, customerId } = await authenticateStorefront(request);
  if (!customerId) return data({ error: "Sign in to view your creator earnings." }, { status: 401, headers: privateHeaders });
  return data({ creators: await creatorSummaries(db, shop, customerId) }, { headers: privateHeaders });
}
