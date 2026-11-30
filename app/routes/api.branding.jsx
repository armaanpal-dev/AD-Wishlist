import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { activePortal } from "../utils/branding.server";
export async function loader({ request }) {
  const { shop } = await authenticateStorefront(request);
  const portal = await db.brandPortal.findUnique({ where: { shop } });
  return data({ shareOrigin: activePortal(portal) ? `https://${portal.domain}` : null }, { headers: privateHeaders });
}
