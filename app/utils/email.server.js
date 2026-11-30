export function validEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
}

export async function sendBrevoEmail(settings, { to, subject, text, uniqueId }, transport = fetch) {
  if (!settings.brevoApiKey || !validEmail(settings.emailSender) || !validEmail(to) || !subject || !text) return false;
  try {
    const response = await transport("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "api-key": settings.brevoApiKey, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { email: settings.emailSender, name: settings.emailSenderName || "Wishlist Growth" }, to: [{ email: to }], subject, textContent: text, ...(uniqueId ? { headers: { IdempotencyKey: uniqueId } } : {}) }),
    });
    // Never log provider response bodies, recipient email, or credentials.
    return response.ok;
  } catch { return false; }
}

export function recoveryEmail({ shop, item, hours, unsubscribeToken, discountCode, discountPercent, discountExpiresAt, discountUrl }) {
  const title = String(item.variantItem?.product_title || "Your saved product");
  const url = `https://${shop}/products/${encodeURIComponent(item.variantItem?.product_handle || "")}?variant=${item.variantId}`;
  const unsubscribe = `https://${shop}/apps/wishlist/unsubscribe?token=${unsubscribeToken}`;
  return {
    subject: hours === 168 ? "Still thinking about your wishlist?" : "Your wishlist is waiting for you",
    text: `${title} is still on your wishlist.\n\nTake another look: ${url}${discountCode ? `\n\nYour saved-variant offer: ${discountPercent}% off with ${discountCode}. Expires ${discountExpiresAt}. Eligible customer only, one use; cannot combine with other discounts.\n${discountUrl}` : ""}\n\nYou received this reminder because you subscribed and saved this product.\nStop wishlist reminder emails: ${unsubscribe}`,
  };
}
