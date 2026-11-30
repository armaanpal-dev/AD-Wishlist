# Branded public sharing host

The app's White-label Branding screen configures a public brand name, logo, accent
and an owned domain. It serves only explicitly public saved lists under
`/shared/<random-share-token>`. Private customer access, checkout and Shopify Admin
remain Shopify authenticated surfaces. Shared pages send buyers to the store for
current prices, gift-registry cart controls and checkout. Creator disclosures remain.

The app operator configures `WHITELABEL_CNAME_TARGET` as the platform's public routing
hostname. Each merchant configures its own CNAME and a `_wishlist-growth` TXT record
using the challenge shown in the app. Both records must match before verification.
Proof expires after seven days, and changing the domain revokes the previous proof.
Never treat DNS ownership as proof that TLS/hosting is already configured.

For each approved domain, provision an HTTPS certificate and route it to the app
server, preserving the original Host header. Restrict the public host to shared
pages and static assets. Do not expose internal job URLs or advertise a different
domain as the Shopify app OAuth/application URL. Example reverse proxy structure:

```nginx
server {
    listen 443 ssl;
    server_name YOUR_APPROVED_SHARING_DOMAIN;
    ssl_certificate YOUR_FULL_CHAIN_PATH;
    ssl_certificate_key YOUR_PRIVATE_KEY_PATH;
    location /shared/ {
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_pass http://127.0.0.1:3000;
    }
    location /assets/ {
        proxy_set_header Host $host;
        proxy_pass http://127.0.0.1:3000;
    }
    location / { return 404; }
}
```

Replace placeholders only in private hosting configuration. Do not commit keys,
certificates, credentials or private environment values. Verify deployment-specific
React Router static asset paths and proxy trust settings before use.

Before enabling links, verify the actual CNAME, ownership TXT, HTTPS certificate,
public-list lookup, private-list denial, domain expiry/revocation, long labels and
mobile rendering. Keep existing Shopify links until hosting works. Customer public
tokens can be rotated/made private using normal wishlist controls. Renew DNS proof
through the app before expiry; expired/unverified domain requests return unavailable.

Agency client/service records are independent from Shopify billing. They do not
create invoices, reseller charges or grant another merchant's data access. Each
client store requires its own installation and current verified staff permissions.
