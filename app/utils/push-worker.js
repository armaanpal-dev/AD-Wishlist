// No fetch handler, page cache, or root scope. Shopify strips Service-Worker-Allowed;
// this worker stays inside the existing app proxy's directory.
export const PUSH_WORKER = `
self.addEventListener("push", event => {
  let value; try { value = event.data.json(); } catch { return; }
  if (!value || typeof value.title !== "string" || typeof value.body !== "string") return;
  let url; try { url = new URL(value.url, self.location.origin); } catch { return; }
  if (url.origin !== self.location.origin || !url.pathname.startsWith("/products/")) return;
  event.waitUntil(self.registration.showNotification(value.title.slice(0, 80), { body: value.body.slice(0, 240), tag: "wishlist-reminder", data: { url: url.href } }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  let url; try { url = new URL(event.notification.data.url); } catch { return; }
  if (url.origin !== self.location.origin || !url.pathname.startsWith("/products/")) return;
  event.waitUntil(self.clients.openWindow(url.href));
});
`;
