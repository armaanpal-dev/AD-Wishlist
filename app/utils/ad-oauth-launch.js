// The short-lived Shopify token stays in a same-origin POST body, never a URL.
export async function launchAdvertisingOAuth(startUrl, bridge, browser = window) {
  const url = new URL(startUrl, browser.location.origin);
  if (url.origin !== browser.location.origin || !/^\/oauth\/advertising\/(google|pinterest|meta|tiktok)\/start$/.test(url.pathname)) throw new Error("Invalid advertising destination.");
  const token = await bridge.idToken();
  if (typeof token !== "string" || token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new Error("Reopen the app and try again.");
  const form = browser.document.createElement("form");
  form.method = "POST"; form.action = url.pathname; form.target = "_top"; form.hidden = true;
  for (const [name, value] of [["sessionToken", token], ...["accountId", "audienceId", "segment", "apiVersion"].filter(name => url.searchParams.has(name)).map(name => [name, url.searchParams.get(name)])]) {
    const input = browser.document.createElement("input"); input.type = "hidden"; input.name = name; input.value = value; form.append(input);
  }
  browser.document.body.append(form);
  try { form.submit(); } finally { form.remove(); }
}
