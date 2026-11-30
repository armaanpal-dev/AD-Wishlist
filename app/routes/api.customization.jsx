import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { roadmapForShop } from "../utils/rollout.server";
export async function loader({ request }) {
  const { shop } = await authenticateStorefront(request);
  const customization = await db.customization.findUnique({ where: { shop } });
  return data({ ...customization, roadmapFeaturesEnabled: roadmapForShop(shop) }, { headers: privateHeaders });
}
