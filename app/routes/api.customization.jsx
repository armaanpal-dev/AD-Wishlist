import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { roadmapForShop } from "../utils/rollout.server";
import { hasIntegrationAccess } from "../utils/planLimit.server";
import { loyaltyProgram, storefrontConfig } from "../utils/loyalty.server";
export async function loader({ request }) {
  const { shop } = await authenticateStorefront(request);
  const [customization, loyaltyRow] = await Promise.all([db.customization.findUnique({ where: { shop } }), db.loyaltyProgram.findUnique({ where: { shop } })]);
  // Loyalty display rides on this existing per-page request, so stores without the
  // program (or with it set to customer accounts only) load no loyalty code at all.
  const program = loyaltyProgram(loyaltyRow);
  const wanted = program.enabled && program.storefrontDisplay !== "none";
  const loyalty = wanted ? storefrontConfig(program, await hasIntegrationAccess(shop).catch(() => false)) : null;
  return data({ ...customization, roadmapFeaturesEnabled: roadmapForShop(shop), loyalty }, { headers: privateHeaders });
}
