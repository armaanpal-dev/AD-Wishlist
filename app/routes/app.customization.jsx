import { useActionData, useLoaderData, Form, useNavigation } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { useEffect, useState } from "react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { GET_MAIN_THEME } from "../graphQl/query";

export const loader = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const url = new URL(request.url);
  const shopParam = url.searchParams.get("shop");
  const shop = session.shop;

  const themeResponse = await admin.graphql(GET_MAIN_THEME);
  const jsonRes = await themeResponse.json();
  const themeId = jsonRes.data.themes.edges[0]?.node.id.split('/').pop();
  const storeName = shop.replace(".myshopify.com", "");
  const editThemeUrl = `https://admin.shopify.com/store/${storeName}/themes/${themeId}/editor`;

  // Verify shop match if param is provided
  if (shopParam && shopParam !== shop) {
    throw new Response("Unauthorized shop", { status: 401 });
  }

  const customization = await db.customization.findUnique({
    where: { shop },
  });

  return {
    editThemeUrl,
    customization: customization || {
      cardIconColor: "#ff4d4d",
      headerIconColor: "#ffffff",
      headerCountBgColor: "#ff4d4d",
      headerCountTextColor: "#ffffff",
      pdpBtnLabel: "ADD TO WISHLIST",
      pdpBtnAddedLabel: "ADDED TO WISHLIST",
      pdpBtnBgColor: "#000000",
      pdpBtnTextColor: "#ffffff",
      wishlistPageBtnLabel: "Add to Cart",
      wishlistPageAddedBtnLabel: "Added to Cart",
      wishlistPageBtnBgColor: "#000000",
      wishlistPageAddedBtnBgColor: "#4CAF50",
      wishlistPageBtnTextColor: "#ffffff",
      wishlistPageRemoveIconColor: "#ff4d4d",
      shareBtnBgColor: "#000000",
      shareBtnIconColor: "#ffffff",
    },
  };
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const data = Object.fromEntries(formData);
  const shop = session.shop;
  const shopParam = new URL(request.url).searchParams.get("shop");

  if (shopParam && shopParam !== shop) {
    return data({ error: "Unauthorized shop" }, { status: 401 });
  }

  const updatedCustomization = await db.customization.upsert({
    where: { shop: session.shop },
    update: {
      cardIconColor: data.cardIconColor,
      headerIconColor: data.headerIconColor,
      headerCountBgColor: data.headerCountBgColor,
      headerCountTextColor: data.headerCountTextColor,
      pdpBtnLabel: data.pdpBtnLabel,
      pdpBtnAddedLabel: data.pdpBtnAddedLabel,
      pdpBtnBgColor: data.pdpBtnBgColor,
      pdpBtnTextColor: data.pdpBtnTextColor,
      wishlistPageBtnLabel: data.wishlistPageBtnLabel,
      wishlistPageAddedBtnLabel: data.wishlistPageAddedBtnLabel,
      wishlistPageBtnBgColor: data.wishlistPageBtnBgColor,
      wishlistPageAddedBtnBgColor: data.wishlistPageAddedBtnBgColor,
      wishlistPageBtnTextColor: data.wishlistPageBtnTextColor,
      wishlistPageRemoveIconColor: data.wishlistPageRemoveIconColor,
      shareBtnBgColor: data.shareBtnBgColor,
      shareBtnIconColor: data.shareBtnIconColor,
    },
    create: {
      shop: session.shop,
      cardIconColor: data.cardIconColor,
      headerIconColor: data.headerIconColor,
      headerCountBgColor: data.headerCountBgColor,
      headerCountTextColor: data.headerCountTextColor,
      pdpBtnLabel: data.pdpBtnLabel,
      pdpBtnAddedLabel: data.pdpBtnAddedLabel,
      pdpBtnBgColor: data.pdpBtnBgColor,
      pdpBtnTextColor: data.pdpBtnTextColor,
      wishlistPageBtnLabel: data.wishlistPageBtnLabel,
      wishlistPageAddedBtnLabel: data.wishlistPageAddedBtnLabel,
      wishlistPageBtnBgColor: data.wishlistPageBtnBgColor,
      wishlistPageAddedBtnBgColor: data.wishlistPageAddedBtnBgColor,
      wishlistPageBtnTextColor: data.wishlistPageBtnTextColor,
      wishlistPageRemoveIconColor: data.wishlistPageRemoveIconColor,
      shareBtnBgColor: data.shareBtnBgColor,
      shareBtnIconColor: data.shareBtnIconColor,
    },
  });

  return { success: true, customization: updatedCustomization };
};

export default function Customization() {
  const { customization, editThemeUrl } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const shopify = useAppBridge();

  console.log(editThemeUrl, "Edit Theme URL from Loader");

  const isSaving = navigation.state === "submitting";

  const [formState, setFormState] = useState(customization);

  useEffect(() => {
    if (actionData?.success) {
      shopify.toast.show("Customization saved!");
    }
  }, [actionData, shopify]);

  const handleReset = () => {
    shopify.modal.show("reset-modal");
  };

  const confirmReset = () => {
    setFormState({
      cardIconColor: "#ff4d4d",
      headerIconColor: "#ffffff",
      headerCountBgColor: "#ff4d4d",
      headerCountTextColor: "#ffffff",
      pdpBtnLabel: "ADD TO WISHLIST",
      pdpBtnAddedLabel: "ADDED TO WISHLIST",
      pdpBtnBgColor: "#000000",
      pdpBtnTextColor: "#ffffff",
      wishlistPageBtnLabel: "Add to Cart",
      wishlistPageAddedBtnLabel: "Added to Cart",
      wishlistPageBtnBgColor: "#000000",
      wishlistPageAddedBtnBgColor: "#4CAF50",
      wishlistPageBtnTextColor: "#ffffff",
      wishlistPageRemoveIconColor: "#ff4d4d",
      shareBtnBgColor: "#000000",
      shareBtnIconColor: "#ffffff",
    });
    shopify.modal.hide("reset-modal");
    shopify.toast.show("Defaults applied. Click save to persist.");
  };

  const handleFieldChange = (name, value) => {
    setFormState((prev) => ({ ...prev, [name]: value }));
  };

  return (
    <s-page heading="Customization Settings">
      <s-stack direction="block" gap="loose">

        {/* --- 1. Theme App Extension Section --- */}
        <s-section heading="Theme App Extension Setup">
          <s-stack direction="block" gap="loose">
            <s-box padding="base" background="surface" borderWidth="base" borderRadius="base">
              <s-stack direction="block" gap="base">
                <s-text weight="bold" variant="body-md">1. Enable Heart Icons (App Embed)</s-text>
                <s-text color="subdued">This enables the wishlist heart icons on your product cards and product pages.</s-text>
                
                <s-stack direction="inline" gap="base">
                  <s-button
                    variant="primary"
                    onClick={() =>
                      window.open(
                        `${editThemeUrl}?context=apps`,
                        "_blank",
                      )
                    }
                  >
                    Enable Wishlist App Embed
                  </s-button>
                </s-stack>

                <s-divider />

                <s-stack direction="block" gap="extra-tight">
                  <s-text variant="body-sm" weight="bold">Quick Steps:</s-text>
                  <s-text variant="body-sm">1. Click the button above to open the editor.</s-text>
                  <s-text variant="body-sm">2. Find <b>"Wishlist Auto-Inject"</b> and toggle it <b>ON</b>.</s-text>
                  <s-text variant="body-sm">3. Click <b>Save</b> (top right).</s-text>
                </s-stack>
              </s-stack>
            </s-box>

            <s-box padding="base" background="surface" borderWidth="base" borderRadius="base">
              <s-stack direction="block" gap="base">
                <s-text weight="bold" variant="body-md">2. Setup Wishlist Page</s-text>
                <s-text color="subdued">Ensure the dedicated wishlist page is correctly displayed in your theme.</s-text>
                
                <s-stack direction="inline" gap="base">
                  <s-button
                    variant="primary"
                    onClick={() =>
                      window.open(
                        `${editThemeUrl}?previewPath=%2Fpages%2Fwishlist`,
                        "_blank",
                      )
                    }
                  >
                    Customize Wishlist Page
                  </s-button>
                </s-stack>

                <s-divider />

                <s-stack direction="block" gap="extra-tight">
                  <s-text variant="body-sm" weight="bold">Quick Steps:</s-text>
                  <s-text variant="body-sm">1. Click the button to go to the Wishlist page preview.</s-text>
                  <s-text variant="body-sm">2. In the <b>"Template"</b> section, click <b>"Add block"</b>.</s-text>
                  <s-text variant="body-sm">3. Select the <b>"Wishlist Page"</b> app block from the list.</s-text>
                  <s-text variant="body-sm">4. Click <b>Save</b> (top right).</s-text>
                </s-stack>
              </s-stack>
            </s-box>

            {/* Manual Setup for Advanced Users */}
            <s-box padding="base" background="subdued" borderRadius="base">
              <s-stack direction="block" gap="tight">
                <s-text weight="bold">Manual Setup (Alternative):</s-text>
                <s-text variant="body-sm">Go to <b>Online Store &gt; Themes</b>, click <b>Customize</b> on your live theme. Then navigate to <b>App Embeds</b> icon on the left sidebar to find and enable "Wishlist Auto-Inject".</s-text>
              </s-stack>
            </s-box>
          </s-stack>
        </s-section>

        {/* --- 2. Styling Customization Sections --- */}
        <Form method="POST">
          <s-stack direction="block" gap="loose">

            {/* 1. Product Cards Section */}
            <s-section heading="Product Cards Customization">
              <s-box padding="base" background="surface" borderWidth="base" borderRadius="base">
                <s-stack direction="block" gap="base">
                  <ColorField label="Heart Icon Color" name="cardIconColor" value={formState.cardIconColor} onChange={handleFieldChange} />
                </s-stack>
              </s-box>
            </s-section>

            {/* 2. Header Section */}
            <s-section heading="Header Customization">
              <s-box padding="base" background="surface" borderWidth="base" borderRadius="base">
                <s-stack direction="inline" gap="base" wrap="true">
                  <ColorField label="Header Icon Color" name="headerIconColor" value={formState.headerIconColor} onChange={handleFieldChange} />
                  <ColorField label="Badge Background Color" name="headerCountBgColor" value={formState.headerCountBgColor} onChange={handleFieldChange} />
                  <ColorField label="Badge Text Color" name="headerCountTextColor" value={formState.headerCountTextColor} onChange={handleFieldChange} />
                </s-stack>
              </s-box>
            </s-section>

            {/* 3. Product Page Section */}
            <s-section heading="Product Details Page (PDP)">
              <s-box padding="base" background="surface" borderWidth="base" borderRadius="base">
                <s-stack direction="block" gap="base">
                  <s-stack direction="inline" gap="base" wrap="true">
                    <TextField label="Button Label (Add)" name="pdpBtnLabel" value={formState.pdpBtnLabel} onChange={handleFieldChange} />
                    <TextField label="Button Label (Added)" name="pdpBtnAddedLabel" value={formState.pdpBtnAddedLabel} onChange={handleFieldChange} />
                  </s-stack>
                  <s-stack direction="inline" gap="base" wrap="true">
                    <ColorField label="Button Background Color" name="pdpBtnBgColor" value={formState.pdpBtnBgColor} onChange={handleFieldChange} />
                    <ColorField label="Button Text Color" name="pdpBtnTextColor" value={formState.pdpBtnTextColor} onChange={handleFieldChange} />
                  </s-stack>
                </s-stack>
              </s-box>
            </s-section>

            {/* 4. Wishlist Page Section */}
            <s-section heading="Wishlist Page Customization">
              <s-box padding="base" background="surface" borderWidth="base" borderRadius="base">
                <s-stack direction="block" gap="base">
                  <TextField label="Wishlist Page Title" name="wishlistPageTitle" value={formState.wishlistPageTitle} onChange={handleFieldChange} />
                  <s-stack direction="inline" gap="base" wrap="true">
                    <TextField label="Add to Cart Label" name="wishlistPageBtnLabel" value={formState.wishlistPageBtnLabel} onChange={handleFieldChange} />
                    <TextField label="Added to Cart Label" name="wishlistPageAddedBtnLabel" value={formState.wishlistPageAddedBtnLabel} onChange={handleFieldChange} />
                  </s-stack>
                  <s-stack direction="inline" gap="base" wrap="true">
                    <ColorField label="Button Background Color" name="wishlistPageBtnBgColor" value={formState.wishlistPageBtnBgColor} onChange={handleFieldChange} />
                    <ColorField label="Added Button Background Color" name="wishlistPageAddedBtnBgColor" value={formState.wishlistPageAddedBtnBgColor} onChange={handleFieldChange} />
                    <ColorField label="Button Text Color" name="wishlistPageBtnTextColor" value={formState.wishlistPageBtnTextColor} onChange={handleFieldChange} />
                    <ColorField label="Remove (X) Icon Color" name="wishlistPageRemoveIconColor" value={formState.wishlistPageRemoveIconColor} onChange={handleFieldChange} />
                  </s-stack>
                  
                  <s-divider />
                  
                  <s-text weight="bold">Floating Share Button</s-text>
                  <s-stack direction="inline" gap="base" wrap="true">
                    <ColorField label="Share Button Background" name="shareBtnBgColor" value={formState.shareBtnBgColor} onChange={handleFieldChange} />
                    <ColorField label="Share Icon Color" name="shareBtnIconColor" value={formState.shareBtnIconColor} onChange={handleFieldChange} />
                  </s-stack>
                </s-stack>
              </s-box>
            </s-section>

            <s-stack direction="inline" gap="base">
              <s-button type="submit" variant="primary" disabled={isSaving}>
                {isSaving ? "Saving..." : "Save Customization"}
              </s-button>
              <s-button type="button" variant="secondary" onClick={handleReset}>
                Reset to Defaults
              </s-button>
            </s-stack>
          </s-stack>
        </Form>

        {/* Reset Confirmation Modal */}
        <s-modal id="reset-modal">
          <span slot="heading">Reset to Defaults?</span>
          <s-box padding="base">
            <s-text>This will revert all colors and labels to their original settings. You will need to click "Save Customization" to apply these changes permanently.</s-text>
          </s-box>
          <s-button slot="primary-action" onClick={confirmReset} variant="primary">Reset</s-button>
          <s-button slot="secondary-action" onClick={() => shopify.modal.hide("reset-modal")}>Cancel</s-button>
        </s-modal>
      </s-stack>
    </s-page>
  );
}

// --- Helper Components (Moved outside for better performance & no lint warnings) ---

const ColorField = ({ label, name, value, onChange }) => (
  <s-stack direction="block" gap="extra-tight">
    <label htmlFor={name} style={{ fontSize: '13px', fontWeight: '500' }}>{label}</label>
    <s-stack direction="inline" align="center" gap="tight">
      <input
        type="color"
        id={name}
        name={name}
        value={value}
        onChange={(e) => onChange(name, e.target.value)}
        style={{ width: '40px', height: '40px', padding: '0', border: 'none', background: 'none', cursor: 'pointer' }}
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(name, e.target.value)}
        style={{ padding: '8px', borderRadius: '4px', border: '1px solid #ccc', width: '100px' }}
      />
    </s-stack>
  </s-stack>
);

const TextField = ({ label, name, value, onChange }) => (
  <s-stack direction="block" gap="extra-tight">
    <label htmlFor={name} style={{ fontSize: '13px', fontWeight: '500' }}>{label}</label>
    <input
      id={name}
      name={name}
      value={value}
      onChange={(e) => onChange(name, e.target.value)}
      style={{ padding: '8px 12px', borderRadius: '4px', border: '1px solid #ccc', width: '250px' }}
    />
  </s-stack>
);
