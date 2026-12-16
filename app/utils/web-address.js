// A merchant-typed web address as a full http(s) URL, "" when it is empty, or null when it is
// not one. "instagram.com/brand" gains https:// because Shopify rejects URLs without it.
export function webAddress(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text.replace(/^\/\//, "")}`;
  try {
    const url = new URL(candidate);
    return ["http:", "https:"].includes(url.protocol) && /^[^\s.]+(\.[^\s.]+)+$/.test(url.hostname) && !/\s/.test(text) && !url.username ? candidate : null;
  } catch { return null; }
}

// Menu links are paths inside the store ("/collections/sale"): the email templates put the
// store's address in front, so a full address would come out broken. Null when it is one.
export function storePath(value) {
  const text = String(value ?? "").trim();
  if (!text || /^[/#?](?!\/)/.test(text)) return text;
  return /^[a-z][a-z0-9+.-]*:|^\/\/|\s|^[^/]+\.[a-z]{2,}(\/|$)/i.test(text) ? null : `/${text}`;
}
