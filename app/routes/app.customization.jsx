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
      cardIconPosition: "top-right",
      headerIconColor: "#ffffff",
      headerCountBgColor: "#ff4d4d",
      headerCountTextColor: "#ffffff",
      headerCountOffsetX: 0,
      headerCountOffsetY: 3,
      pdpBtnLabel: "ADD TO WISHLIST",
      pdpBtnAddedLabel: "ADDED TO WISHLIST",
      pdpBtnBgColor: "#000000",
      pdpBtnTextColor: "#ffffff",
      wishlistPageTitle: "My Wishlist",
      wishlistPageTitleAlignment: "center",
      wishlistPageFont: "inherit",
      wishlistPageBtnLabel: "Add to Cart",
      wishlistPageAddedBtnLabel: "Added to Cart",
      wishlistPageBtnBgColor: "#000000",
      wishlistPageBtnTextColor: "#ffffff",
      wishlistPageRemoveIconColor: "#ff4d4d",
      emptyWishlistText: "Your wishlist is empty.",
      emptyWishlistTextColor: "#555555",
      shopNowBtnText: "Shop Now",
      shopNowBtnUrl: "/collections/all",
      shopNowBtnBgColor: "#000000",
      shopNowBtnTextColor: "#ffffff",
      shareBtnBgColor: "#000000",
      shareBtnIconColor: "#ffffff",
      shareBtnPosition: "bottom-right",
      shareBtnOffsetX: 30,
      shareBtnOffsetY: 30,
      productCardGridGap: 5,
      productCardGridMobile: 2,
      productCardGridTablet: 3,
      productCardGridDesktop: 4,
      productCardBorderColor: "#e8e8e8",
      productCardBorderStyle: "solid",
      productCardBorderWidth: 1,
      productCardBorderRadius: 8,
      storeType: "retail",
      allowCustomer: "",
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
      cardIconPosition: data.cardIconPosition || "top-right",
      headerIconColor: data.headerIconColor,
      headerCountBgColor: data.headerCountBgColor,
      headerCountTextColor: data.headerCountTextColor,
      headerCountOffsetX: parseInt(data.headerCountOffsetX, 10) || 0,
      headerCountOffsetY: parseInt(data.headerCountOffsetY, 10) || 0,
      pdpBtnLabel: data.pdpBtnLabel,
      pdpBtnAddedLabel: data.pdpBtnAddedLabel,
      pdpBtnBgColor: data.pdpBtnBgColor,
      pdpBtnTextColor: data.pdpBtnTextColor,
      pdpBtnIconColor: data.pdpBtnIconColor || "#ffffff",
      wishlistPageTitle: data.wishlistPageTitle,
      wishlistPageTitleAlignment: data.wishlistPageTitleAlignment,
      wishlistPageFont: data.wishlistPageFont,
      wishlistPageBtnLabel: data.wishlistPageBtnLabel,
      wishlistPageAddedBtnLabel: data.wishlistPageAddedBtnLabel,
      wishlistPageBtnBgColor: data.wishlistPageBtnBgColor,
      wishlistPageBtnTextColor: data.wishlistPageBtnTextColor,
      wishlistPageRemoveIconColor: data.wishlistPageRemoveIconColor,
      emptyWishlistText: data.emptyWishlistText,
      emptyWishlistTextColor: data.emptyWishlistTextColor,
      shopNowBtnText: data.shopNowBtnText,
      shopNowBtnUrl: data.shopNowBtnUrl,
      shopNowBtnBgColor: data.shopNowBtnBgColor,
      shopNowBtnTextColor: data.shopNowBtnTextColor,
      shareBtnBgColor: data.shareBtnBgColor,
      shareBtnIconColor: data.shareBtnIconColor,
      shareBtnPosition: data.shareBtnPosition,
      shareBtnOffsetX: parseInt(data.shareBtnOffsetX, 10) || 30,
      shareBtnOffsetY: parseInt(data.shareBtnOffsetY, 10) || 30,
      productCardGridGap: parseInt(data.productCardGridGap, 10) || 5,
      productCardGridMobile: parseInt(data.productCardGridMobile, 10) || 2,
      productCardGridTablet: parseInt(data.productCardGridTablet, 10) || 3,
      productCardGridDesktop: parseInt(data.productCardGridDesktop, 10) || 4,
      productCardBorderColor: data.productCardBorderColor,
      productCardBorderStyle: data.productCardBorderStyle,
      productCardBorderWidth: parseInt(data.productCardBorderWidth, 10) || 0,
      productCardBorderRadius: parseInt(data.productCardBorderRadius, 10) || 0,
      storeType: data.storeType || "retail",
      allowCustomer: data.allowCustomer || "",
      showToast: data.showToast === 'on' || data.showToast === 'true' || data.showToast === true,
      toastSavedText: data.toastSavedText || "Item Saved",
      toastRemovedText: data.toastRemovedText || "Item Removed",
      toastBgColor: data.toastBgColor || "#ffffff",
      toastTextColor: data.toastTextColor || "#333333",
    },
    create: {
      shop: session.shop,
      cardIconColor: data.cardIconColor,
      cardIconPosition: data.cardIconPosition || "top-right",
      headerIconColor: data.headerIconColor,
      headerCountBgColor: data.headerCountBgColor,
      headerCountTextColor: data.headerCountTextColor,
      headerCountOffsetX: parseInt(data.headerCountOffsetX, 10) || 0,
      headerCountOffsetY: parseInt(data.headerCountOffsetY, 10) || 0,
      pdpBtnLabel: data.pdpBtnLabel,
      pdpBtnAddedLabel: data.pdpBtnAddedLabel,
      pdpBtnBgColor: data.pdpBtnBgColor,
      pdpBtnTextColor: data.pdpBtnTextColor,
      pdpBtnIconColor: data.pdpBtnIconColor || "#ffffff",
      wishlistPageTitle: data.wishlistPageTitle,
      wishlistPageTitleAlignment: data.wishlistPageTitleAlignment,
      wishlistPageFont: data.wishlistPageFont,
      wishlistPageBtnLabel: data.wishlistPageBtnLabel,
      wishlistPageAddedBtnLabel: data.wishlistPageAddedBtnLabel,
      wishlistPageBtnBgColor: data.wishlistPageBtnBgColor,
      wishlistPageBtnTextColor: data.wishlistPageBtnTextColor,
      wishlistPageRemoveIconColor: data.wishlistPageRemoveIconColor,
      emptyWishlistText: data.emptyWishlistText,
      emptyWishlistTextColor: data.emptyWishlistTextColor,
      shopNowBtnText: data.shopNowBtnText,
      shopNowBtnUrl: data.shopNowBtnUrl,
      shopNowBtnBgColor: data.shopNowBtnBgColor,
      shopNowBtnTextColor: data.shopNowBtnTextColor,
      shareBtnBgColor: data.shareBtnBgColor,
      shareBtnIconColor: data.shareBtnIconColor,
      shareBtnPosition: data.shareBtnPosition || "bottom-right",
      shareBtnOffsetX: parseInt(data.shareBtnOffsetX, 10) || 30,
      shareBtnOffsetY: parseInt(data.shareBtnOffsetY, 10) || 30,
      productCardGridGap: parseInt(data.productCardGridGap, 10) || 5,
      productCardGridMobile: parseInt(data.productCardGridMobile, 10) || 2,
      productCardGridTablet: parseInt(data.productCardGridTablet, 10) || 3,
      productCardGridDesktop: parseInt(data.productCardGridDesktop, 10) || 4,
      productCardBorderColor: data.productCardBorderColor || "#e8e8e8",
      productCardBorderStyle: data.productCardBorderStyle || "solid",
      productCardBorderWidth: parseInt(data.productCardBorderWidth, 10) || 0,
      productCardBorderRadius: parseInt(data.productCardBorderRadius, 10) || 0,
      storeType: data.storeType || "retail",
      allowCustomer: data.allowCustomer || "",
      showToast: data.showToast === 'on' || data.showToast === 'true' || data.showToast === true,
      toastSavedText: data.toastSavedText || "Item Saved",
      toastRemovedText: data.toastRemovedText || "Item Removed",
      toastBgColor: data.toastBgColor || "#ffffff",
      toastTextColor: data.toastTextColor || "#333333",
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
      cardIconPosition: "top-right",
      headerIconColor: "#ffffff",
      headerCountBgColor: "#ff4d4d",
      headerCountTextColor: "#ffffff",
      pdpBtnLabel: "ADD TO WISHLIST",
      pdpBtnAddedLabel: "ADDED TO WISHLIST",
      pdpBtnBgColor: "#000000",
      pdpBtnTextColor: "#ffffff",
      pdpBtnIconColor: "#ffffff",
      wishlistPageTitle: "My Wishlist",
      wishlistPageTitleAlignment: "center",
      wishlistPageFont: "inherit",
      wishlistPageBtnLabel: "Add to Cart",
      wishlistPageAddedBtnLabel: "Added to Cart",
      wishlistPageBtnBgColor: "#000000",
      wishlistPageBtnTextColor: "#ffffff",
      wishlistPageRemoveIconColor: "#ff4d4d",
      emptyWishlistText: "Your wishlist is empty.",
      emptyWishlistTextColor: "#555555",
      shopNowBtnText: "Shop Now",
      shopNowBtnUrl: "/collections/all",
      shopNowBtnBgColor: "#000000",
      shopNowBtnTextColor: "#ffffff",
      shareBtnBgColor: "#000000",
      shareBtnIconColor: "#ffffff",
      shareBtnPosition: "bottom-right",
      shareBtnOffsetX: 30,
      shareBtnOffsetY: 30,
      productCardGridGap: 5,
      productCardGridMobile: 2,
      productCardGridTablet: 3,
      productCardGridDesktop: 4,
      showToast: true,
      toastSavedText: "Item Saved",
      toastRemovedText: "Item Removed",
      toastBgColor: "#ffffff",
      toastTextColor: "#333333",
    });
    shopify.modal.hide("reset-modal");
    shopify.toast.show("Defaults applied. Click save to persist.");
  };

  const handleFieldChange = (name, value) => {
    setFormState((prev) => ({ ...prev, [name]: value }));
  };

  return (
    <s-page heading="Customization Settings">
      <PremiumStyles />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '32px' }}>

        {/* --- 1. Theme App Extension Section --- */}
        <s-section heading="🚀 Theme App Extension Setup">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <s-box padding="base" background="surface" borderWidth="base" borderRadius="base" className="premium-card">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <s-text weight="bold" variant="body-md">1. Enable Heart Icons (App Embed)</s-text>
                <s-text color="subdued">This enables the wishlist heart icons on your product cards and product pages.</s-text>
                
                <div>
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
                </div>

                <s-divider />

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <s-text variant="body-sm" weight="bold">Quick Steps:</s-text>
                  <s-text variant="body-sm">1. Click the button above to open the editor.</s-text>
                  <s-text variant="body-sm">2. Find <b>"Wishlist Auto-Inject"</b> and toggle it <b>ON</b>.</s-text>
                  <s-text variant="body-sm">3. Click <b>Save</b> (top right).</s-text>
                </div>
              </div>
            </s-box>

            <s-box padding="base" background="surface" borderWidth="base" borderRadius="base" className="premium-card">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <s-text weight="bold" variant="body-md">2. Setup Wishlist Page</s-text>
                <s-text color="subdued">Ensure the dedicated wishlist page is correctly displayed in your theme.</s-text>
                
                <div>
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
                </div>

                <s-divider />

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <s-text variant="body-sm" weight="bold">Quick Steps:</s-text>
                  <s-text variant="body-sm">1. Click the button to go to the Wishlist page preview.</s-text>
                  <s-text variant="body-sm">2. In the <b>"Template"</b> section, click <b>"Add block"</b>.</s-text>
                  <s-text variant="body-sm">3. Select the <b>"Wishlist Page"</b> app block from the list.</s-text>
                  <s-text variant="body-sm">4. Click <b>Save</b> (top right).</s-text>
                </div>
              </div>
            </s-box>

            {/* Manual Setup for Advanced Users */}
            <s-box padding="base" background="subdued" borderRadius="base">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <s-text weight="bold">Manual Setup (Alternative):</s-text>
                <s-text variant="body-sm">Go to <b>Online Store &gt; Themes</b>, click <b>Customize</b> on your live theme. Then navigate to <b>App Embeds</b> icon on the left sidebar to find and enable "Wishlist Auto-Inject".</s-text>
              </div>
            </s-box>
          </div>
        </s-section>

        {/* --- 2. Styling Customization Sections --- */}
        <Form method="POST">
          <div className="customization-grid">
            
            {/* Left Column */}
            <div className="column-stack">
              {/* 0. General Settings Section */}
              <s-section heading="⚙️ General Settings">
                <s-box padding="base" background="surface" borderWidth="base" borderRadius="base" className="premium-card">
                  <s-stack direction="block" gap="base">
                    <SelectField 
                      label="Type of Store" 
                      name="storeType" 
                      value={formState.storeType || "retail"} 
                      onChange={handleFieldChange} 
                      options={[{ label: 'Retail', value: 'retail' }, { label: 'Wholesale (B2B)', value: 'wholesale' }]} 
                    />
                    {formState.storeType === 'wholesale' && (
                      <>
                        <s-text color="subdued" variant="body-sm">If Wholesale is selected, users who are not logged in will be prompted to "LogIn to add to cart" on the wishlist page.</s-text>
                        <TagsField 
                          label="Customer Tags" 
                          name="allowCustomer" 
                          value={formState.allowCustomer || "[]"} 
                          onChange={handleFieldChange} 
                        />
                      </>
                    )}
                  </s-stack>
                </s-box>
              </s-section>

              {/* 2. Header Section */}
              <s-section heading="🔝 Header Customization">
                <s-box padding="base" background="surface" borderWidth="base" borderRadius="base" className="premium-card">
                  <s-stack direction="inline" gap="base" wrap="true">
                    <ColorField label="Header Icon Color" name="headerIconColor" value={formState.headerIconColor} onChange={handleFieldChange} />
                    <ColorField label="Badge Background Color" name="headerCountBgColor" value={formState.headerCountBgColor} onChange={handleFieldChange} />
                    <ColorField label="Badge Text Color" name="headerCountTextColor" value={formState.headerCountTextColor} onChange={handleFieldChange} />
                  </s-stack>
                  <s-divider />
                  <s-text weight="bold">Badge Position (Offset)</s-text>
                  <s-stack direction="inline" gap="base" wrap="true">
                    <TextField label="Offset X (Pixels)" name="headerCountOffsetX" type="number" value={formState.headerCountOffsetX} onChange={handleFieldChange} />
                    <TextField label="Offset Y (Pixels)" name="headerCountOffsetY" type="number" value={formState.headerCountOffsetY} onChange={handleFieldChange} />
                  </s-stack>
                </s-box>
              </s-section>

              {/* 1. Product Cards Section */}
              <s-section heading="🎨 Product Cards Customization">
                <s-box padding="base" background="surface" borderWidth="base" borderRadius="base" className="premium-card">
                  <s-stack direction="block" gap="base">
                    <ColorField label="Heart Icon Color" name="cardIconColor" value={formState.cardIconColor} onChange={handleFieldChange} />
                    <s-stack direction="inline" gap="base" wrap="true">
                      <SelectField
                        label="Button Position"
                        name="cardIconPosition"
                        options={[
                          {label: 'Top Right', value: 'top-right'},
                          {label: 'Top Left', value: 'top-left'},
                          {label: 'Bottom Right', value: 'bottom-right'},
                          {label: 'Bottom Left', value: 'bottom-left'}
                        ]}
                        onChange={handleFieldChange}
                        value={formState.cardIconPosition}
                      />
                    </s-stack>
                    
                    <s-divider />
                    <s-text weight="bold">Card Border</s-text>
                    <s-stack direction="inline" gap="base" wrap="true">
                      <ColorField label="Border Color" name="productCardBorderColor" value={formState.productCardBorderColor} onChange={handleFieldChange} />
                      <SelectField 
                        label="Border Style" 
                        name="productCardBorderStyle" 
                        value={formState.productCardBorderStyle} 
                        onChange={handleFieldChange} 
                        options={[{ label: 'Solid', value: 'solid' }, { label: 'Dashed', value: 'dashed' }, { label: 'Dotted', value: 'dotted' }, { label: 'None', value: 'none' }]} 
                      />
                      <TextField label="Border Width (px)" name="productCardBorderWidth" type="number" value={formState.productCardBorderWidth} onChange={handleFieldChange} />
                      <TextField label="Border Radius (px)" name="productCardBorderRadius" type="number" value={formState.productCardBorderRadius} onChange={handleFieldChange} />
                    </s-stack>

                    <s-divider />
                    <s-text weight="bold">Grid Layout (Columns)</s-text>
                    <TextField label="Grid Gap (px)" name="productCardGridGap" type="number" value={formState.productCardGridGap} onChange={handleFieldChange} />
                    <s-stack direction="inline" gap="base" wrap="true">
                      <SelectField 
                        label="Mobile" 
                        name="productCardGridMobile" 
                        value={formState.productCardGridMobile} 
                        onChange={handleFieldChange} 
                        options={[{ label: '1 Column', value: 1 }, { label: '2 Columns', value: 2 }]} 
                      />
                      <SelectField 
                        label="Tablet" 
                        name="productCardGridTablet" 
                        value={formState.productCardGridTablet} 
                        onChange={handleFieldChange} 
                        options={[{ label: '2 Columns', value: 2 }, { label: '3 Columns', value: 3 }, { label: '4 Columns', value: 4 }]} 
                      />
                      <SelectField 
                        label="Desktop" 
                        name="productCardGridDesktop" 
                        value={formState.productCardGridDesktop} 
                        onChange={handleFieldChange} 
                        options={[{ label: '3 Columns', value: 3 }, { label: '4 Columns', value: 4 }, { label: '5 Columns', value: 5 }]} 
                      />
                    </s-stack>
                  </s-stack>
                </s-box>
              </s-section>

              {/* 4. Notification / Toast Section */}
              <s-section heading="🔔 Notification Settings (Toast)">
                <s-box padding="base" background="surface" borderWidth="base" borderRadius="base" className="premium-card">
                  <s-stack direction="block" gap="base">
                    <div style={{ marginBottom: '16px' }}>
                      <label className="premium-label" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          name="showToast"
                          checked={formState.showToast !== false}
                          onChange={(e) => handleFieldChange("showToast", e.target.checked)}
                          style={{ width: '18px', height: '18px' }}
                        />
                        Enable Notification Toasts
                      </label>
                      <s-text color="subdued">Show a small popup message when an item is added or removed from the wishlist.</s-text>
                    </div>
                    {formState.showToast !== false && (
                      <>
                        <s-stack direction="inline" gap="base" wrap="true">
                          <TextField label="Text (Item Saved)" name="toastSavedText" value={formState.toastSavedText} onChange={handleFieldChange} />
                          <TextField label="Text (Item Removed)" name="toastRemovedText" value={formState.toastRemovedText} onChange={handleFieldChange} />
                        </s-stack>
                        <s-stack direction="inline" gap="base" wrap="true">
                          <ColorField label="Background Color" name="toastBgColor" value={formState.toastBgColor} onChange={handleFieldChange} />
                          <ColorField label="Text Color" name="toastTextColor" value={formState.toastTextColor} onChange={handleFieldChange} />
                        </s-stack>
                      </>
                    )}
                  </s-stack>
                </s-box>
              </s-section>
            </div>

            {/* Right Column */}
            <div className="column-stack">
              {/* 4. Wishlist Page Section */}
              <s-section heading="🛒 Wishlist Page Customization">
                <s-box padding="base" background="surface" borderWidth="base" borderRadius="base" className="premium-card">
                  <s-stack direction="block" gap="base">
                    <TextField label="Wishlist Page Title" name="wishlistPageTitle" value={formState.wishlistPageTitle} onChange={handleFieldChange} />
                    <SelectField
                      label="Title Alignment"
                      name="wishlistPageTitleAlignment"
                      options={[
                        {label: 'Left', value: 'left'},
                        {label: 'Center', value: 'center'},
                        {label: 'Right', value: 'right'}
                      ]}
                      onChange={handleFieldChange}
                      value={formState.wishlistPageTitleAlignment}
                    />
                    <SelectField 
                      label="Wishlist Page Font" 
                      name="wishlistPageFont" 
                      value={formState.wishlistPageFont} 
                      onChange={handleFieldChange} 
                      options={[
                        { label: 'Inherit (Theme Default)', value: 'inherit' },
                        { label: 'Arial, sans-serif', value: 'Arial, sans-serif' },
                        { label: 'Helvetica, sans-serif', value: 'Helvetica, sans-serif' },
                        { label: 'Georgia, serif', value: 'Georgia, serif' },
                        { label: 'Times New Roman, serif', value: 'Times New Roman, serif' },
                        { label: 'Courier New, monospace', value: 'Courier New, monospace' },
                        { label: 'Inter, sans-serif', value: 'Inter, sans-serif' },
                        { label: 'Roboto, sans-serif', value: 'Roboto, sans-serif' }
                      ]} 
                    />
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
                    
                    <s-text weight="bold">Empty Wishlist State</s-text>
                    <s-stack direction="inline" gap="base" wrap="true">
                      <TextField label="Empty Wishlist Message" name="emptyWishlistText" value={formState.emptyWishlistText} onChange={handleFieldChange} />
                      <ColorField label="Message Text Color" name="emptyWishlistTextColor" value={formState.emptyWishlistTextColor} onChange={handleFieldChange} />
                    </s-stack>
                    
                    <s-stack direction="inline" gap="base" wrap="true">
                      <TextField label="Shop Now Button Text" name="shopNowBtnText" value={formState.shopNowBtnText} onChange={handleFieldChange} />
                      <TextField label="Shop Now Button URL" name="shopNowBtnUrl" value={formState.shopNowBtnUrl} onChange={handleFieldChange} />
                    </s-stack>
                    
                    <s-stack direction="inline" gap="base" wrap="true">
                      <ColorField label="Shop Now Button Background" name="shopNowBtnBgColor" value={formState.shopNowBtnBgColor} onChange={handleFieldChange} />
                      <ColorField label="Shop Now Button Text Color" name="shopNowBtnTextColor" value={formState.shopNowBtnTextColor} onChange={handleFieldChange} />
                    </s-stack>

                    <s-divider />
                    
                    <s-text weight="bold">Floating Share Button</s-text>
                    <s-stack direction="inline" gap="base" wrap="true">
                      <ColorField label="Share Button Background" name="shareBtnBgColor" value={formState.shareBtnBgColor} onChange={handleFieldChange} />
                      <ColorField label="Share Icon Color" name="shareBtnIconColor" value={formState.shareBtnIconColor} onChange={handleFieldChange} />
                    </s-stack>
                    <s-stack direction="inline" gap="base" wrap="true">
                      <SelectField
                        label="Button Position"
                        name="shareBtnPosition"
                        options={[
                          {label: 'Bottom Right', value: 'bottom-right'},
                          {label: 'Bottom Left', value: 'bottom-left'},
                          {label: 'Top Right', value: 'top-right'},
                          {label: 'Top Left', value: 'top-left'}
                        ]}
                        onChange={handleFieldChange}
                        value={formState.shareBtnPosition}
                      />
                      <TextField type="number" label="Horizontal Margin (px)" name="shareBtnOffsetX" value={formState.shareBtnOffsetX.toString()} onChange={handleFieldChange} />
                      <TextField type="number" label="Vertical Margin (px)" name="shareBtnOffsetY" value={formState.shareBtnOffsetY.toString()} onChange={handleFieldChange} />
                    </s-stack>
                  </s-stack>
                </s-box>
              </s-section>

              {/* 3. Product Page Section */}
              <s-section heading="🛍️ Product Details Page (PDP)">
                <s-box padding="base" background="surface" borderWidth="base" borderRadius="base" className="premium-card">
                  <s-stack direction="block" gap="base">
                    <s-stack direction="inline" gap="base" wrap="true">
                      <TextField label="Button Label (Add)" name="pdpBtnLabel" value={formState.pdpBtnLabel} onChange={handleFieldChange} />
                      <TextField label="Button Label (Added)" name="pdpBtnAddedLabel" value={formState.pdpBtnAddedLabel} onChange={handleFieldChange} />
                    </s-stack>
                    <s-stack direction="inline" gap="base" wrap="true">
                      <ColorField label="Button Background Color" name="pdpBtnBgColor" value={formState.pdpBtnBgColor} onChange={handleFieldChange} />
                      <ColorField label="Button Text Color" name="pdpBtnTextColor" value={formState.pdpBtnTextColor} onChange={handleFieldChange} />
                      <ColorField label="Heart Icon Color" name="pdpBtnIconColor" value={formState.pdpBtnIconColor} onChange={handleFieldChange} />
                    </s-stack>
                  </s-stack>
                </s-box>
              </s-section>
            </div>

          </div>
          <s-stack direction="inline" gap="base">
            <s-button type="submit" variant="primary" disabled={isSaving}>
              {isSaving ? "Saving..." : "Save Customization"}
            </s-button>
            <s-button type="button" variant="secondary" onClick={handleReset}>
              Reset to Defaults
            </s-button>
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
      </div>
    </s-page>
  );
}

// --- Helper Components (Moved outside for better performance & no lint warnings) ---

const ColorField = ({ label, name, value, onChange }) => (
  <div style={{ marginBottom: '16px' }}>
    <label className="premium-label" htmlFor={name}>{label}</label>
    <div className="color-swatch-wrapper">
      <div className="color-swatch" style={{ backgroundColor: value }}>
        <input
          type="color"
          id={name}
          name={name}
          value={value}
          onChange={(e) => onChange(name, e.target.value)}
        />
      </div>
      <input
        type="text"
        className="premium-input hex-input"
        value={value}
        onChange={(e) => onChange(name, e.target.value)}
        maxLength={7}
      />
    </div>
  </div>
);

const TextField = ({ label, name, value, onChange, type = "text" }) => (
  <div style={{ marginBottom: '16px' }}>
    <label className="premium-label" htmlFor={name}>{label}</label>
    <input
      type={type}
      id={name}
      name={name}
      className="premium-input"
      value={value}
      onChange={(e) => onChange(name, e.target.value)}
    />
  </div>
);

const SelectField = ({ label, name, value, options, onChange }) => (
  <div style={{ marginBottom: '16px' }}>
    <label className="premium-label" htmlFor={name}>{label}</label>
    <select
      id={name}
      name={name}
      className="premium-input"
      value={value}
      onChange={(e) => onChange(name, e.target.value)}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>{opt.label}</option>
      ))}
    </select>
  </div>
);

const TagsField = ({ label, name, value, onChange }) => {
  const [inputValue, setInputValue] = useState("");
  
  let tags = [];
  try {
    tags = (value && value.startsWith('[')) ? JSON.parse(value) : (value ? value.split(',').filter(Boolean) : []);
  } catch(e) {
    tags = [];
  }

  const handleAddTag = () => {
    const newTag = inputValue.trim();
    if (newTag && !tags.includes(newTag)) {
      const newTags = [...tags, newTag];
      onChange(name, JSON.stringify(newTags));
    }
    setInputValue("");
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      handleAddTag();
    }
  };

  const removeTag = (tagToRemove) => {
    const newTags = tags.filter(tag => tag !== tagToRemove);
    onChange(name, JSON.stringify(newTags));
  };

  return (
    <div style={{ marginBottom: '16px' }}>
      <label className="premium-label" htmlFor={name}>{label}</label>
      <div style={{ position: 'relative', width: '250px' }}>
        <input 
          type="text" 
          className="premium-input" 
          value={inputValue} 
          onChange={(e) => setInputValue(e.target.value)} 
          onKeyDown={handleKeyDown}
          style={{ width: '100%' }}
        />
        {inputValue.trim() !== "" && (
          <div style={{
            position: 'absolute', top: '100%', left: 0, right: 0, marginTop: '4px',
            background: 'white', border: '1px solid #c9cccf', borderRadius: '6px', 
            boxShadow: '0 4px 12px rgba(0,0,0,0.1)', zIndex: 10, padding: '4px'
          }}>
            <button 
              type="button" 
              onClick={handleAddTag}
              style={{
                width: '100%', textAlign: 'left', padding: '8px 12px', background: '#f4f6f8',
                border: 'none', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px'
              }}
            >
              <span style={{ fontSize: '18px', color: '#5c5f62', fontWeight: 'bold' }}>+</span>
              <span style={{ fontSize: '14px' }}>Add <strong style={{color: '#202223'}}>{inputValue.trim()}</strong></span>
            </button>
          </div>
        )}
      </div>
      <input type="hidden" name={name} value={value} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
        {tags.map(tag => (
          <span key={tag} style={{ background: '#e3e3e3', padding: '4px 10px', borderRadius: '16px', display: 'flex', alignItems: 'center', fontSize: '13px' }}>
            {tag} 
            <button 
              type="button" 
              onClick={() => removeTag(tag)} 
              style={{ background: 'none', border: 'none', marginLeft: '6px', cursor: 'pointer', padding: '0', fontSize: '14px', color: '#666' }}
            >
              &times;
            </button>
          </span>
        ))}
      </div>
    </div>
  );
};

const PremiumStyles = () => (
  <style dangerouslySetInnerHTML={{__html: `
    .premium-input {
      padding: 8px 12px;
      border-radius: 6px;
      border: 1px solid #c9cccf;
      width: 250px;
      background: #ffffff;
      font-size: 14px;
      color: #202223;
      transition: all 0.2s ease;
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.05);
    }
    .premium-input:focus {
      outline: none;
      border-color: #2c6ecb;
      box-shadow: 0 0 0 2px rgba(44, 110, 203, 0.2), inset 0 1px 2px rgba(0, 0, 0, 0.05);
    }
    .premium-label {
      font-size: 13px;
      font-weight: 600;
      color: #45474b;
      margin-bottom: 4px;
      display: block;
    }
    .color-swatch-wrapper {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 12px;
    }
    .color-swatch {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      border: 2px solid #fff;
      box-shadow: 0 2px 5px rgba(0,0,0,0.15);
      cursor: pointer;
      overflow: hidden;
      display: flex;
      justify-content: center;
      align-items: center;
      transition: transform 0.2s ease, box-shadow 0.2s ease;
    }
    .color-swatch:hover {
      transform: scale(1.05);
      box-shadow: 0 3px 8px rgba(0,0,0,0.2);
    }
    .color-swatch input[type="color"] {
      width: 200%;
      height: 200%;
      padding: 0;
      border: none;
      background: none;
      cursor: pointer;
      -webkit-appearance: none;
    }
    .color-swatch input[type="color"]::-webkit-color-swatch-wrapper {
      padding: 0;
    }
    .color-swatch input[type="color"]::-webkit-color-swatch {
      border: none;
    }
    .color-swatch input[type="color"]::-moz-color-swatch {
      border: none;
    }
    .hex-input {
      width: 90px;
      font-family: monospace;
      text-transform: uppercase;
    }
    .customization-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(400px, 1fr));
      gap: 24px;
      align-items: start;
      margin-bottom: 24px;
    }
    .column-stack {
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    s-box {
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    }
  `}} />
);
