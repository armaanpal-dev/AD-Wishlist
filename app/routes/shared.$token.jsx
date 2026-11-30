import { useLoaderData } from "react-router";
import db from "../db.server";
import { activePortal } from "../utils/branding.server";
import { giftProgress } from "../utils/gifts.server";
import styles from "../styles/settings.css?url";
export const links = () => [{ rel: "stylesheet", href: styles }];
export async function loader({ request, params }) {
  const domain = new URL(request.url).hostname.toLowerCase();
  if (!/^[a-f0-9]{48}$/.test(params.token || "")) throw new Response("Not found", { status: 404 });
  const portal = await db.brandPortal.findUnique({ where: { domain } });
  if (!activePortal(portal)) throw new Response("Public sharing domain is unavailable", { status: 404 });
  const list = await db.savedList.findFirst({ where: { shareToken: params.token, visibility: "public", wishlist: { shop: portal.shop } }, select: { name: true, kind: true, creator: { select: { publicName: true, active: true, campaign: { select: { active: true, linkToken: true } } } }, entries: { take: 100, select: { id: true, desired: true, giftPurchases: { where: { order: { shop: portal.shop } }, select: { quantity: true } }, item: { select: { variantId: true, variantItem: true } } } } } });
  if (!list) throw new Response("Not found", { status: 404 });
  const campaign = list.kind === "favorites" && list.creator?.active && list.creator.campaign?.active ? list.creator.campaign.linkToken : null;
  return { brand: { name: portal.name, logoUrl: portal.logoUrl, accent: portal.accent }, name: list.name, kind: list.kind, creator: campaign ? list.creator.publicName : null,
    storeUrl: `https://${portal.shop}/pages/wishlist?list_token=${params.token}${campaign ? `&wg_campaign=${campaign}` : ""}`,
    items: list.entries.map(entry => { const progress = giftProgress(entry); return { id: entry.id, title: entry.item.variantItem?.product_title || "Saved product", variant: entry.item.variantItem?.variant_title || "", desired: entry.desired, purchased: progress.purchased, url: `https://${portal.shop}/products/${encodeURIComponent(entry.item.variantItem?.product_handle || "")}?variant=${encodeURIComponent(entry.item.variantId)}${campaign ? `&wg_campaign=${campaign}` : ""}` }; }) };
}
export const headers = () => ({ "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" });
export default function Shared() {
  const value = useLoaderData();
  return <main className="settings-dashboard-container"><div className="settings-header">{value.brand.logoUrl && <img src={value.brand.logoUrl} alt={value.brand.name} width="120" height="80" style={{ objectFit: "contain" }} referrerPolicy="no-referrer" />}<p>{value.brand.name}</p><h1 className="settings-title" style={{ color: value.brand.accent }}>{value.name}</h1>{value.creator && <p>Curated by {value.creator}. This creator may earn a commission from eligible purchases.</p>}</div><s-section heading="Shared products"><p>Prices and availability are confirmed in the store. For gift lists, open the registry in the store before adding gifts so purchase progress can be tracked.</p><p><a href={value.storeUrl} rel="nofollow noreferrer">Open this list in the store</a></p>{value.items.map(item => <article className="config-card" key={item.id}><h2>{item.title}</h2><p>{item.variant}</p>{value.kind !== "favorites" && <p>Purchased through this list: {item.purchased} of {item.desired} requested.</p>}<a href={item.url} rel="nofollow noreferrer">View product in the store</a></article>)}</s-section></main>;
}
