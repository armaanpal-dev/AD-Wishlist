import assert from "node:assert/strict";
import test from "node:test";
import { buildSettingsExport, importSettings, parseSettingsImport } from "../app/utils/settings-transfer.server.js";

const payload = () => ({
  format: "ad-wishlist-settings",
  version: 1,
  exportedAt: "2026-12-13T00:00:00.000Z",
  settings: { recoveryEnabled: true, recoveryProvider: "shopify", emailSenderName: "AD Wishlist" },
  customization: { pdpBtnBgColor: "#112233", customCss: ".wishlist-page-wrapper { color: #111111; }", floatingLauncher: true },
});

test("settings export includes transferable preferences but omits shop identity and credentials", () => {
  const backup = buildSettingsExport({
    exportedAt: new Date("2026-12-13T00:00:00.000Z"),
    settings: { shop: "source.myshopify.com", klaviyoPrivateKey: "secret", brevoApiKey: "secret", recoveryEnabled: true, recoveryProvider: "shopify" },
    customization: { shop: "source.myshopify.com", id: 4, cardIconColor: "#ff4d4d", customCss: ".wishlist-page-wrapper {}", allowCustomer: "private@example.test" },
  });
  assert.equal(backup.format, "ad-wishlist-settings");
  assert.equal(backup.settings.recoveryEnabled, true);
  assert.equal(backup.customization.cardIconColor, "#ff4d4d");
  assert.equal(Object.hasOwn(backup.settings, "shop"), false);
  assert.equal(Object.hasOwn(backup.settings, "klaviyoPrivateKey"), false);
  assert.equal(Object.hasOwn(backup.settings, "brevoApiKey"), false);
  assert.equal(Object.hasOwn(backup.customization, "allowCustomer"), false);
  assert.equal(Object.hasOwn(backup.customization, "id"), false);
});

test("settings import validates version and rejects credentials, unsafe CSS and unsafe URLs", () => {
  assert.deepEqual(parseSettingsImport(payload()).settings, payload().settings);
  assert.throws(() => parseSettingsImport({ ...payload(), settings: { klaviyoPrivateKey: "secret" } }), /credentials and customer data/);
  assert.throws(() => parseSettingsImport({ ...payload(), version: 2 }), /version 1/);
  assert.throws(() => parseSettingsImport({ ...payload(), customization: { customCss: "@import url(https://example.test/x.css)" } }), /disallowed CSS/);
  assert.throws(() => parseSettingsImport({ ...payload(), customization: { shopNowBtnUrl: "javascript:alert(1)" } }), /safe https/);
});

test("settings import writes only allowlisted fields to the authenticated destination shop", async () => {
  const writes = [];
  const db = { $transaction: async operation => operation({
    settings: { upsert: async input => writes.push(["settings", input]) },
    customization: { upsert: async input => writes.push(["customization", input]) },
  }) };
  const result = await importSettings({ db, shop: "destination.myshopify.com", value: payload() });
  assert.deepEqual(result, { settingsFields: 3, customizationFields: 3 });
  assert.equal(writes.length, 2);
  assert.equal(writes[0][1].where.shop, "destination.myshopify.com");
  assert.equal(writes[0][1].create.shop, "destination.myshopify.com");
  assert.equal(Object.hasOwn(writes[0][1].update, "klaviyoPrivateKey"), false);
  assert.equal(writes[1][1].update.pdpBtnBgColor, "#112233");
});
