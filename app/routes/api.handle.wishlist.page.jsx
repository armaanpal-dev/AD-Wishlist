
import { data } from "react-router";
import db from "../db.server";
import { unauthenticated } from "../shopify.server";
import { CREATE_PAGE } from "../graphQl/mutations";
import { GET_WISHLIST_PAGE } from "../graphQl/query";

export async function loader({ request }) {
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");
  const pageHandle = url.searchParams.get("handle") ?? "wishlist";
  const requestOrigin = request.headers.get("Origin");

  // 1. CORS Preflight/Check
  const isAllowed = shop && (requestOrigin === shop || requestOrigin === `https://${shop}`);
  const currentAllowedOrigin = isAllowed ? requestOrigin : "";
  const commonHeaders = {
    "Access-Control-Allow-Origin": currentAllowedOrigin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: commonHeaders });
  }

  if (!shop) {
    return data({ error: "Missing shop parameter" }, { status: 400, headers: commonHeaders });
  }

  // 2. Verify Session
  const validateSession = await db.session.findFirst({
    where: { shop }
  });

  if (!validateSession) {
    return data({ error: "Shop session not found", shop }, { status: 404, headers: commonHeaders });
  }

  // 3. Get Admin Context
  let adminContext;
  try {
    adminContext = await unauthenticated.admin(shop);
  } catch (err) {
    return data({ error: "Admin API failed", message: err.message }, { status: 500, headers: commonHeaders });
  }

  const { admin } = adminContext;

  // 4. Get page record
  const pageRecord = await db.wishlistPage.findUnique({ where: { pageHandle } }).catch(() => null);


  try {
    let finalPageRecord = pageRecord;
    let pageExistsOnShopify = false;

    // 2. Check Shopify existence only if we have a local record
    if (pageRecord) {
      const response = await admin.graphql(GET_WISHLIST_PAGE, {
        variables: { id: pageRecord.pageId },
      });
      const result = await response.json();
      if (result.data?.page) {
        pageExistsOnShopify = true;
      }
    }

    // 3. Create the page if it doesn't exist locally or on Shopify
    if (!pageExistsOnShopify) {
      const createResponse = await admin.graphql(CREATE_PAGE, {
        variables: {
          page: {
            title: "My Wishlist",
            handle: pageHandle,
            body: "ad some text here",
            templateSuffix: "wishlist"
          },
        },
      });

      const createResult = await createResponse.json();
      const createdPage = createResult.data?.pageCreate?.page;

      if (createdPage) {
        // Sync back to DB
        finalPageRecord = await db.wishlistPage.upsert({
          where: { pageHandle },
          update: {
            pageId: createdPage.id,
            pageName: createdPage.title,
            shop: shop,
            active: true,
          },
          create: {
            pageHandle: createdPage.handle,
            pageId: createdPage.id,
            pageName: createdPage.title,
            shop: shop,
            active: true,
          },
        });
      }
    }

    return data(
      {
        success: true,
        page: finalPageRecord,
        message: pageExistsOnShopify ? "Page exists" : "Page created",
        timestamp: Date.now(),
      },
      { headers: commonHeaders }
    );
  } catch (error) {
    console.error("Optimized loader error:", error);
    return data(
      { error: "Server error", message: error.message },
      { status: 500, headers: commonHeaders }
    );
  }
}

// This route only serves JSON; no UI.
