import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }) => {
  const { shop,  topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  // Webhook requests can trigger multiple times and after an app has already been uninstalled.
  // We delete based on shop parameter regardless of whether a session object is returned.
  if (shop) {
    // Delete all data associated with this shop
    await Promise.all([
      db.session.deleteMany({ where: { shop } }),
      db.plan.deleteMany({ where: { shop } }),
      // db.wishlistPage.deleteMany({ where: { shop } }),
      // db.wishlist.deleteMany({ where: { shop } }),
      // db.analytics.deleteMany({ where: { shop } }),
      // db.settings.deleteMany({ where: { shop } }),
      // db.customization.deleteMany({ where: { shop } }),
    ]);

    console.log(`[Uninstall] Successfully deleted all data for ${shop}`);
  }

  return new Response();
};
