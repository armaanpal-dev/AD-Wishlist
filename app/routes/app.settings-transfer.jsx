import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { useState } from "react";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { buildSettingsExport, importSettings } from "../utils/settings-transfer.server";

const MAX_FILE_BYTES = 256_000;

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const [settings, customization] = await Promise.all([
    db.settings.findUnique({ where: { shop: session.shop } }),
    db.customization.findUnique({ where: { shop: session.shop } }),
  ]);
  return { settingsFile: buildSettingsExport({ settings, customization }) };
}

export async function action({ request }) {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const raw = String(form.get("settingsFile") || "");
  if (!raw || new TextEncoder().encode(raw).byteLength > MAX_FILE_BYTES) return { error: "Choose a settings file smaller than 256 KB." };
  let value;
  try { value = JSON.parse(raw); }
  catch { return { error: "The selected file is not valid JSON." }; }
  try {
    const result = await importSettings({ db, shop: session.shop, value });
    return { success: true, ...result };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not import this settings file." };
  }
}

export default function SettingsTransfer() {
  const { settingsFile } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const [fileContents, setFileContents] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");

  const exportSettings = () => {
    const blob = new Blob([JSON.stringify(settingsFile, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "ad-wishlist-settings.json";
    link.click();
    URL.revokeObjectURL(url);
  };

  const readFile = async event => {
    const file = event.target.files?.[0];
    setFileError("");
    setFileName(file?.name || "");
    setFileContents("");
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) { setFileError("Choose a settings file smaller than 256 KB."); return; }
    try { setFileContents(await file.text()); }
    catch { setFileError("Could not read the selected file. Choose a JSON settings export."); }
  };

  return <s-page heading="Import / Export Settings">
    {actionData?.error && <s-section><s-banner tone="critical">{actionData.error}</s-banner></s-section>}
    {fileError && <s-section><s-banner tone="critical">{fileError}</s-banner></s-section>}
    {actionData?.success && <s-section><s-banner tone="success">Imported {actionData.customizationFields} storefront appearance and {actionData.settingsFields} store preference values.</s-banner></s-section>}
    <s-section heading="Export settings">
      <s-paragraph>Download a JSON backup of your storefront appearance, customer experience options, and transferable store preferences. You can import it into another AD Wishlist installation.</s-paragraph>
      <s-paragraph>Credentials, external account IDs, customer data, wishlists, analytics, billing, and shop identity are excluded.</s-paragraph>
      <s-button variant="primary" onClick={exportSettings}>Export settings</s-button>
    </s-section>
    <s-section heading="Import settings">
      <s-paragraph>Importing replaces only the included preference values for this store. Credentials and external account connections remain untouched; reconnect services separately where needed.</s-paragraph>
      <Form method="post">
        <label htmlFor="settings-transfer-file">Choose an AD Wishlist JSON backup</label>
        <input id="settings-transfer-file" type="file" accept="application/json,.json" onChange={readFile} />
        {fileName && <s-text>{fileName}</s-text>}
        <input type="hidden" name="settingsFile" value={fileContents} />
        <s-button type="submit" variant="primary" disabled={!fileContents || Boolean(fileError) || navigation.state !== "idle"}>
          {navigation.state !== "idle" ? "Importing…" : "Import settings"}
        </s-button>
      </Form>
    </s-section>
  </s-page>;
}
