import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { CREATE_PAGE } from "../graphQl/mutations";
import { GET_WISHLIST_PAGE } from "../graphQl/query";

export async function loader({ request }) {
  const { shop } = await authenticateStorefront(request);
  const page = await db.wishlistPage.findUnique({ where: { shop_pageHandle: { shop, pageHandle: "wishlist" } } });
  return data({ page }, { headers: privateHeaders });
}
export async function action({ request }) {
  const { shop, admin } = await authenticateStorefront(request);
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  // Storefront callers may provision only the app's fixed page.
  const pageHandle = "wishlist";
  const where = { shop_pageHandle: { shop, pageHandle } };
  let page = await db.wishlistPage.findUnique({ where });
  if (page) {
    const result = await (await admin.graphql(GET_WISHLIST_PAGE, { variables: { id: page.pageId } })).json();
    if (result.errors) return data({ error: "Unable to verify wishlist page" }, { status: 502 });
    if (result.data?.page) return data({ success: true, page }, { headers: privateHeaders });
  }
  const existing = await (await admin.graphql('query { pages(first: 1, query: "handle:wishlist") { nodes { id title handle } } }')).json();
  if (existing.errors) return data({ error: "Unable to find wishlist page" }, { status: 502 });
  let remote = existing.data?.pages?.nodes?.find(node => node.handle === pageHandle);
  if (!remote) {
    const result = await (await admin.graphql(CREATE_PAGE, { variables: { page: {
      title: "My Wishlist", handle: pageHandle, body: "", templateSuffix: "wishlist",
    } } })).json();
    remote = result.data?.pageCreate?.page;
    if (!remote || result.errors || result.data?.pageCreate?.userErrors?.length) return data({ error: "Unable to create wishlist page" }, { status: 502 });
  }
  page = await db.wishlistPage.upsert({ where, update: { pageId: remote.id, pageName: remote.title, active: true }, create: { shop, pageHandle, pageId: remote.id, pageName: remote.title, active: true } });
  return data({ success: true, page }, { headers: privateHeaders });
}
