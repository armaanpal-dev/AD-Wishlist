import '@shopify/ui-extensions/preact';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { addSavedItemToPos } from './cart.mjs';
// Must match application_url in shopify.app.toml (UI extensions cannot read server env vars).
const APP = 'https://wishlist.YOUR-DOMAIN.com';
export default async () => { render(<Wishlist />, document.body); };
function Wishlist() {
  const [items, setItems] = useState([]), [wishlistId, setWishlistId] = useState(''), [message, setMessage] = useState('Load the selected customer’s wishlist.'), [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    try {
      const token = await shopify.session.getSessionToken(); if (!token) throw new Error('This authenticated POS user does not have app access.');
      const response = await fetch(`${APP}/api/pos-wishlist?customerId=${encodeURIComponent(shopify.customer.id)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error(`Wishlist access returned HTTP ${response.status}. Ask an app administrator to approve this POS user.`);
      const value = await response.json(); setItems(value.items); setWishlistId(value.wishlistId || ''); setMessage(value.truncated ? 'Showing the first 100 saved products.' : `${value.items.length} saved products.`);
    } catch (error) { setItems([]); setWishlistId(''); setMessage(error.message); } finally { setBusy(false); }
  }
  async function add(item) {
    setBusy(true);
    try {
      const result = await addSavedItemToPos(shopify.cart, shopify.customer.id, wishlistId, item);
      setMessage(!result.added ? 'Cart addition was cancelled.' : result.tracked ? 'Saved product added to the cart. POS determines the actual price and availability.' : 'Product added, but wishlist tracking was unavailable. Check the cart before checkout.');
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  return <s-page heading="Customer Wishlist"><s-scroll-box><s-stack gap="base"><s-text>{message}</s-text><s-button onClick={load} disabled={busy}>Load wishlist</s-button>{items.map(item => <s-section key={item.id} heading={item.variantItem?.product_title || 'Saved product'}><s-text>{item.variantItem?.variant_title || item.variantId}</s-text><s-button disabled={busy || !wishlistId} onClick={() => add(item)}>Add to POS cart</s-button></s-section>)}</s-stack></s-scroll-box></s-page>;
}
