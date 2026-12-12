import PropTypes from "prop-types";
import { useActionData, useLoaderData, Form, useNavigation } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { useEffect, useRef, useState } from "react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { GET_MAIN_THEME } from "../graphQl/query";

const pageCardImageRatios = new Set(["square", "portrait", "landscape"]);
const pageCardImageFits = new Set(["contain", "cover"]);
const boundedInteger = (value, fallback, minimum, maximum) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback;
};
const safeColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(String(value || "")) ? value : fallback;
const wishlistPageCardSettings = data => ({
  wishlistPageCardMaxWidth: boundedInteger(data.wishlistPageCardMaxWidth, 320, 220, 420),
  wishlistPageImageRatio: pageCardImageRatios.has(data.wishlistPageImageRatio) ? data.wishlistPageImageRatio : "square",
  wishlistPageImageFit: pageCardImageFits.has(data.wishlistPageImageFit) ? data.wishlistPageImageFit : "contain",
  wishlistPageCardBgColor: safeColor(data.wishlistPageCardBgColor, "#ffffff"),
  wishlistPageCardTextColor: safeColor(data.wishlistPageCardTextColor, "#202223"),
  wishlistPageBgColor: safeColor(data.wishlistPageBgColor, "#ffffff"),
  wishlistPageTitleFontSize: boundedInteger(data.wishlistPageTitleFontSize, 32, 18, 56),
  wishlistPageTitleFontWeight: boundedInteger(data.wishlistPageTitleFontWeight, 600, 300, 800),
  wishlistPageTextFontSize: boundedInteger(data.wishlistPageTextFontSize, 14, 10, 24),
  wishlistPageTextFontWeight: boundedInteger(data.wishlistPageTextFontWeight, 400, 300, 700),
  pdpBtnFontSize: boundedInteger(data.pdpBtnFontSize, 14, 10, 24),
  pdpBtnFontWeight: boundedInteger(data.pdpBtnFontWeight, 600, 300, 800),
  shareDialogBgColor: safeColor(data.shareDialogBgColor, "#ffffff"),
  shareDialogTextColor: safeColor(data.shareDialogTextColor, "#202020"),
  shareDialogButtonBgColor: safeColor(data.shareDialogButtonBgColor, "#202020"),
  shareDialogButtonTextColor: safeColor(data.shareDialogButtonTextColor, "#ffffff"),
  cardIconBgColor: safeColor(data.cardIconBgColor, "#ffffff"),
  cardIconInactiveColor: safeColor(data.cardIconInactiveColor, "#555555"),
  cardIconSize: boundedInteger(data.cardIconSize, 22, 16, 40),
  customCss: String(data.customCss || "").slice(0, 20000),
});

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
      wishlistPageAddedBtnBgColor: "#4CAF50",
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
      cardIconBgColor: "#ffffff",
      cardIconInactiveColor: "#555555",
      cardIconSize: 22,
      pdpBtnFontSize: 14,
      pdpBtnFontWeight: 600,
      wishlistPageBgColor: "#ffffff",
      wishlistPageTitleFontSize: 32,
      wishlistPageTitleFontWeight: 600,
      wishlistPageTextFontSize: 14,
      wishlistPageTextFontWeight: 400,
      shareDialogBgColor: "#ffffff",
      shareDialogTextColor: "#202020",
      shareDialogButtonBgColor: "#202020",
      shareDialogButtonTextColor: "#ffffff",
      customCss: "",
      productCardBorderColor: "#e8e8e8",
      productCardBorderStyle: "solid",
      productCardBorderWidth: 1,
      productCardBorderRadius: 8,
      ...wishlistPageCardSettings({}),
      storeType: "retail",
      allowCustomer: "",
      hidePriceGuest: false,
    },
  };
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const data = Object.fromEntries(formData);
  const customCss = String(data.customCss || "");
  if (customCss.length > 20000 || /@import|url\s*\(|expression\s*\(|<\/?style\b/i.test(customCss)) {
    return { error: "Custom CSS is limited to 20,000 characters and cannot use @import, url(), expression(), or style tags." };
  }
  const pageCardSettings = wishlistPageCardSettings(data);
  const shop = session.shop;
  const shopParam = new URL(request.url).searchParams.get("shop");

  if (shopParam && shopParam !== shop) {
    throw new Response("Unauthorized shop", { status: 401 });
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
      wishlistPageAddedBtnBgColor: data.wishlistPageAddedBtnBgColor,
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
      shareIconStyle: data.shareIconStyle,
      fixedShareIconColor: data.fixedShareIconColor,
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
      ...pageCardSettings,
      storeType: data.storeType || "retail",
      allowCustomer: data.allowCustomer || "",
      hidePriceGuest: data.hidePriceGuest === 'on' || data.hidePriceGuest === 'true' || data.hidePriceGuest === true,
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
      wishlistPageAddedBtnBgColor: data.wishlistPageAddedBtnBgColor || "#4CAF50",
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
      shareIconStyle: data.shareIconStyle || "nodes",
      fixedShareIconColor: data.fixedShareIconColor || "#000000",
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
      ...pageCardSettings,
      storeType: data.storeType || "retail",
      allowCustomer: data.allowCustomer || "",
      hidePriceGuest: data.hidePriceGuest === 'on' || data.hidePriceGuest === 'true' || data.hidePriceGuest === true,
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
  const resetModalRef = useRef(null);

  const isSaving = navigation.state === "submitting";

  const [formState, setFormState] = useState(customization);
  const [activeTab, setActiveTab] = useState('cards');
  
  // Interactive preview states
  const [previewMode, setPreviewMode] = useState('grid');
  const [pdpAdded, setPdpAdded] = useState(false);
  const [gridItems, setGridItems] = useState([
    { id: 1, name: 'Silk Slip Dress', price: '$240.00', added: true, image: '👗' },
    { id: 2, name: 'Gold Statement Ring', price: '$180.00', added: false, image: '💍' },
    { id: 3, name: 'Cashmere Knit Sweater', price: '$320.00', added: false, image: '🧥' }
  ]);
  const [wishlistItems, setWishlistItems] = useState([
    { id: 1, name: 'Silk Slip Dress', price: '$240.00', image: '👗' },
    { id: 2, name: 'Gold Statement Ring', price: '$180.00', image: '💍' }
  ]);
  const [toastActive, setToastActive] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [showEmptyWishlist, setShowEmptyWishlist] = useState(false);

  useEffect(() => {
    if (actionData?.success) {
      shopify.toast.show("Customization saved successfully!");
    }
  }, [actionData, shopify]);

  // Sync preview mode with active customizer tab
  useEffect(() => {
    if (activeTab === 'cards') {
      setPreviewMode('grid');
    } else if (activeTab === 'buttons') {
      setPreviewMode('pdp');
    } else if (activeTab === 'page') {
      setPreviewMode('wishlist');
    }
  }, [activeTab]);

  const handleReset = () => {
    resetModalRef.current?.showOverlay();
  };

  const confirmReset = () => {
    setFormState({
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
      shareIconStyle: "nodes",
      fixedShareIconColor: "#000000",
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
      ...wishlistPageCardSettings({}),
      storeType: "retail",
      allowCustomer: "",
      hidePriceGuest: false,
      showToast: true,
      toastSavedText: "Item Saved",
      toastRemovedText: "Item Removed",
      toastBgColor: "#ffffff",
      toastTextColor: "#333333",
    });
    resetModalRef.current?.hideOverlay();
    shopify.toast.show("Defaults applied. Click save to persist.");
  };

  const handleFieldChange = (name, value) => {
    setFormState((prev) => ({ ...prev, [name]: value }));
  };

  const triggerToast = (msg) => {
    if (formState.showToast !== false) {
      setToastMessage(msg);
      setToastActive(true);
      setTimeout(() => setToastActive(false), 2500);
    }
  };

  const handlePdpHeartClick = () => {
    const willAdd = !pdpAdded;
    setPdpAdded(willAdd);
    triggerToast(willAdd ? (formState.toastSavedText || "Item Saved") : (formState.toastRemovedText || "Item Removed"));
  };

  const handleGridHeartClick = (itemId) => {
    setGridItems(prev => prev.map(item => {
      if (item.id === itemId) {
        const nextState = !item.added;
        triggerToast(nextState ? (formState.toastSavedText || "Item Saved") : (formState.toastRemovedText || "Item Removed"));
        return { ...item, added: nextState };
      }
      return item;
    }));
  };

  const handleWishlistRemove = (itemId) => {
    setWishlistItems(prev => prev.filter(item => item.id !== itemId));
    triggerToast(formState.toastRemovedText || "Item Removed");
  };

  // Safe defaults for forms
  const showToast = formState.showToast !== false;
  const toastSavedText = formState.toastSavedText || "Item Saved";
  const toastRemovedText = formState.toastRemovedText || "Item Removed";
  const toastBgColor = formState.toastBgColor || "#ffffff";
  const toastTextColor = formState.toastTextColor || "#333333";
  const pdpBtnIconColor = formState.pdpBtnIconColor || "#ffffff";

  // Calculate wishlist count inside preview
  const activeGridItemsCount = gridItems.filter(i => i.added).length;
  const activeWishlistItemsCount = wishlistItems.length;
  const activePdpItemCount = pdpAdded ? 1 : 0;
  const totalPreviewWishCount = activeGridItemsCount + activeWishlistItemsCount + activePdpItemCount;

  const getShareBtnStyle = () => {
    const pos = formState.shareBtnPosition || 'bottom-right';
    const style = {
      position: 'absolute',
      backgroundColor: formState.shareBtnBgColor,
      color: formState.shareBtnIconColor,
      zIndex: 10,
      width: '40px',
      height: '40px',
      borderRadius: '50%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
      cursor: 'pointer',
      transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)'
    };

    const offsetX = parseInt(formState.shareBtnOffsetX, 10) || 30;
    const offsetY = parseInt(formState.shareBtnOffsetY, 10) || 30;

    const ox = `${offsetX}px`;
    const oy = pos.includes('top')
      ? `${offsetY + 70}px`
      : `${offsetY}px`;

    if (pos.includes('top')) style.top = oy;
    else style.bottom = oy;

    if (pos.includes('left')) style.left = ox;
    else style.right = ox;

    return style;
  };

  return (
    <s-page heading="Customization Settings" >
      <PremiumStyles />
      
      <div className="customizer-main-wrap">
        {/* Theme App Extension Setup (Always Visible, Full Width) */}
        <div className="premium-card setup-onboarding-card">
        <h2 className="setup-onboarding-title" style={{ fontFamily: 'var(--luxury-font-display)', fontSize: '22px', fontWeight: '500', color: 'var(--luxury-primary)', marginBottom: '16px', borderBottom: '1px solid var(--luxury-border)', paddingBottom: '20px' }}><PremiumIcon name="rocket" size={20} /> Theme App Extension Setup</h2>
        <div className="setup-grid-cols">
          <div className="setup-col">
            <div className="step-badge">01</div>
            <h3 className="step-heading">Enable Heart Icons (App Embed)</h3>
            <p className="step-desc">This enables the wishlist heart icons on your product cards and product pages.</p>
            <div className="setup-btn-wrapper">
              <button
                type="button"
                className="luxury-setup-btn"
                onClick={() => window.open(`${editThemeUrl}?context=apps`, "_blank")}
              >
                Enable Wishlist App Embed
              </button>
            </div>
            <div className="step-bullets">
              <span>1. Click the button above to open the editor.</span>
              <span>2. Find <strong>&quot;Wishlist Auto-Inject&quot;</strong> and toggle it <strong>ON</strong>.</span>
              <span>3. Click <strong>Save</strong> (top right).</span>
            </div>
          </div>

          <div className="setup-col">
            <div className="step-badge">02</div>
            <h3 className="step-heading">Setup Wishlist Page</h3>
            <p className="step-desc">Ensure the dedicated wishlist page is correctly displayed in your theme.</p>
            <div className="setup-btn-wrapper">
              <button
                type="button"
                className="luxury-setup-btn"
                onClick={() => window.open(`${editThemeUrl}?previewPath=%2Fpages%2Fwishlist`, "_blank")}
              >
                Customize Wishlist Page
              </button>
            </div>
            <div className="step-bullets">
              <span>1. Click the button to go to the Wishlist page preview.</span>
              <span>2. In the <strong>&quot;Template&quot;</strong> section, click <strong>&quot;Add block&quot;</strong>.</span>
              <span>3. Select the <strong>&quot;Wishlist Page&quot;</strong> app block from the list.</span>
              <span>4. Click <strong>Save</strong> (top right).</span>
            </div>
          </div>
        </div>
        <div className="setup-alternative-note">
          <strong>Manual Setup (Alternative):</strong> Go to <strong>Online Store &gt; Themes</strong>, click <strong>Customize</strong> on your live theme. Then navigate to the <strong>App Embeds</strong> icon on the left sidebar to find and enable &quot;Wishlist Auto-Inject&quot;.
        </div>
        <div className="setup-alternative-note">
          <strong>Customer account wishlist:</strong> In Shopify&apos;s checkout and customer account editor, open the <strong>Profile</strong> page, add the <strong>AD Wishlist</strong> app block, and save. The storefront app embed does not add this account block automatically.
        </div>
      </div>

      <div className="customization-layout">
        
        {/* Left Side: Settings Panel */}
        <div className="settings-panel">
          
          <div className="custom-tabs-container">
            <button 
              type="button" 
              className={`tab-button ${activeTab === 'cards' ? 'active' : ''}`} 
              onClick={() => setActiveTab('cards')}
            >
              <PremiumIcon name="grid" size={16} /> Cards & Grid
            </button>
            <button 
              type="button" 
              className={`tab-button ${activeTab === 'buttons' ? 'active' : ''}`} 
              onClick={() => setActiveTab('buttons')}
            >
              <PremiumIcon name="bag" size={16} /> Buttons & Badge
            </button>
            <button 
              type="button" 
              className={`tab-button ${activeTab === 'page' ? 'active' : ''}`} 
              onClick={() => setActiveTab('page')}
            >
              <PremiumIcon name="settings" size={16} /> Page & Toast
            </button>
          </div>

          <Form method="POST" className="settings-form">

            {/* Cards & Grid Tab */}
            <div style={{ display: activeTab === 'cards' ? 'block' : 'none' }}>
              <s-section heading="Card Icons & Styling">
                <div className="premium-card form-group-card">
                  <h3 className="form-group-title">Heart Overlay & Grid Layout</h3>
                  
                  <ColorField 
                    label="Heart Icon Color" 
                    name="cardIconColor" 
                    value={formState.cardIconColor} 
                    onChange={handleFieldChange} 
                  />

                  <SegmentedControlField
                    label="Heart Icon Position"
                    name="cardIconPosition"
                    options={[
                      { label: 'Top Right', value: 'top-right' },
                      { label: 'Top Left', value: 'top-left' },
                      { label: 'Bottom Right', value: 'bottom-right' },
                      { label: 'Bottom Left', value: 'bottom-left' }
                    ]}
                    value={formState.cardIconPosition}
                    onChange={handleFieldChange}
                  />
                  <div className="grid-2-col">
                    <SliderField label="Wishlist Heart Size (px)" name="cardIconSize" min={16} max={40} value={formState.cardIconSize ?? 22} onChange={handleFieldChange} />
                    <ColorField label="Wishlist Heart Backplate" name="cardIconBgColor" value={formState.cardIconBgColor || "#ffffff"} onChange={handleFieldChange} />
                  </div>
                  <ColorField label="Unselected Heart Color" name="cardIconInactiveColor" value={formState.cardIconInactiveColor || "#555555"} onChange={handleFieldChange} />

                  <s-divider />

                  <h4 className="sub-group-title">Product Card Borders</h4>
                  <div className="grid-2-col">
                    <ColorField 
                      label="Border Color" 
                      name="productCardBorderColor" 
                      value={formState.productCardBorderColor} 
                      onChange={handleFieldChange} 
                    />
                    <SelectField 
                      label="Border Style" 
                      name="productCardBorderStyle" 
                      value={formState.productCardBorderStyle} 
                      onChange={handleFieldChange} 
                      options={[
                        { label: 'Solid Line', value: 'solid' },
                        { label: 'Dashed Line', value: 'dashed' },
                        { label: 'Dotted Line', value: 'dotted' },
                        { label: 'No Border', value: 'none' }
                      ]} 
                    />
                  </div>
                  <div className="grid-2-col">
                    <SliderField 
                      label="Border Width (px)" 
                      name="productCardBorderWidth" 
                      min={0} max={6} 
                      value={formState.productCardBorderWidth} 
                      onChange={handleFieldChange} 
                    />
                    <SliderField 
                      label="Border Radius (px)" 
                      name="productCardBorderRadius" 
                      min={0} max={24} 
                      value={formState.productCardBorderRadius} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                  <s-divider />

                  <h4 className="sub-group-title">Grid Layout Columns</h4>
                  <SliderField 
                    label="Grid Gap spacing (px)" 
                    name="productCardGridGap" 
                    min={2} max={30} 
                    value={formState.productCardGridGap} 
                    onChange={handleFieldChange} 
                  />

                  <div className="grid-3-col">
                    <SelectField 
                      label="Mobile Cols" 
                      name="productCardGridMobile" 
                      value={formState.productCardGridMobile} 
                      onChange={handleFieldChange} 
                      options={[{ label: '1 Col', value: 1 }, { label: '2 Cols', value: 2 }]} 
                    />
                    <SelectField 
                      label="Tablet Cols" 
                      name="productCardGridTablet" 
                      value={formState.productCardGridTablet} 
                      onChange={handleFieldChange} 
                      options={[{ label: '2 Cols', value: 2 }, { label: '3 Cols', value: 3 }, { label: '4 Cols', value: 4 }]} 
                    />
                    <SelectField 
                      label="Desktop Cols" 
                      name="productCardGridDesktop" 
                      value={formState.productCardGridDesktop} 
                      onChange={handleFieldChange} 
                      options={[{ label: '3 Cols', value: 3 }, { label: '4 Cols', value: 4 }, { label: '5 Cols', value: 5 }]} 
                    />
                  </div>

                  <s-divider />

                  <h4 className="sub-group-title">Wishlist Product Cards</h4>
                  <p className="field-notes">Keep product images and cards a comfortable size even when the wishlist has only a few items.</p>
                  <SliderField
                    label="Maximum Card Width (px)"
                    name="wishlistPageCardMaxWidth"
                    min={220} max={420}
                    value={formState.wishlistPageCardMaxWidth ?? 320}
                    onChange={handleFieldChange}
                  />
                  <div className="grid-2-col">
                    <SelectField
                      label="Product Image Shape"
                      name="wishlistPageImageRatio"
                      value={formState.wishlistPageImageRatio || "square"}
                      onChange={handleFieldChange}
                      options={[
                        { label: "Square", value: "square" },
                        { label: "Portrait 4:5", value: "portrait" },
                        { label: "Landscape 4:3", value: "landscape" },
                      ]}
                    />
                    <SelectField
                      label="Fit Product Image"
                      name="wishlistPageImageFit"
                      value={formState.wishlistPageImageFit || "contain"}
                      onChange={handleFieldChange}
                      options={[
                        { label: "Show full image", value: "contain" },
                        { label: "Fill and crop", value: "cover" },
                      ]}
                    />
                  </div>
                  <div className="grid-2-col">
                    <ColorField
                      label="Card Background"
                      name="wishlistPageCardBgColor"
                      value={formState.wishlistPageCardBgColor || "#ffffff"}
                      onChange={handleFieldChange}
                    />
                    <ColorField
                      label="Card Text"
                      name="wishlistPageCardTextColor"
                      value={formState.wishlistPageCardTextColor || "#202223"}
                      onChange={handleFieldChange}
                    />
                  </div>

                </div>
              </s-section>
            </div>

            {/* Buttons & Badge Tab */}
            <div style={{ display: activeTab === 'buttons' ? 'block' : 'none' }}>
              <s-section heading="Interactive Detail Page Buttons">
                <div className="premium-card form-group-card">
                  <h3 className="form-group-title">PDP Add Button</h3>
                  
                  <div className="grid-2-col">
                    <TextField 
                      label="Button Label (Normal)" 
                      name="pdpBtnLabel" 
                      value={formState.pdpBtnLabel} 
                      onChange={handleFieldChange} 
                    />
                    <TextField 
                      label="Button Label (Added)" 
                      name="pdpBtnAddedLabel" 
                      value={formState.pdpBtnAddedLabel} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                  <div className="grid-3-col">
                    <ColorField 
                      label="Button Background" 
                      name="pdpBtnBgColor" 
                      value={formState.pdpBtnBgColor} 
                      onChange={handleFieldChange} 
                    />
                    <ColorField 
                      label="Button Text" 
                      name="pdpBtnTextColor" 
                      value={formState.pdpBtnTextColor} 
                      onChange={handleFieldChange} 
                    />
                    <ColorField 
                      label="Button Heart Icon" 
                      name="pdpBtnIconColor" 
                      value={formState.pdpBtnIconColor} 
                      onChange={handleFieldChange} 
                    />
                  </div>
                  <div className="grid-2-col">
                    <SliderField label="Wishlist Button Font Size (px)" name="pdpBtnFontSize" min={10} max={24} value={formState.pdpBtnFontSize ?? 14} onChange={handleFieldChange} />
                    <SelectField label="Wishlist Button Font Weight" name="pdpBtnFontWeight" value={formState.pdpBtnFontWeight ?? 600} onChange={handleFieldChange} options={[300,400,500,600,700,800].map(weight => ({ label: String(weight), value: weight }))} />
                  </div>
                </div>

                <div className="premium-card form-group-card" style={{ marginTop: '24px' }}>
                  <h3 className="form-group-title"><PremiumIcon name="arrowUp" size={18} /> Header Icon & Badge</h3>
                  
                  <div className="grid-3-col">
                    <ColorField 
                      label="Navbar Heart Color" 
                      name="headerIconColor" 
                      value={formState.headerIconColor} 
                      onChange={handleFieldChange} 
                    />
                    <ColorField 
                      label="Badge Background" 
                      name="headerCountBgColor" 
                      value={formState.headerCountBgColor} 
                      onChange={handleFieldChange} 
                    />
                    <ColorField 
                      label="Badge Text Color" 
                      name="headerCountTextColor" 
                      value={formState.headerCountTextColor} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                  <s-divider />

                  <h4 className="sub-group-title">Badge Position Offset</h4>
                  <div className="grid-2-col">
                    <SliderField 
                      label="Horizontal Offset X" 
                      name="headerCountOffsetX" 
                      min={-15} max={15} 
                      value={formState.headerCountOffsetX} 
                      onChange={handleFieldChange} 
                    />
                    <SliderField 
                      label="Vertical Offset Y" 
                      name="headerCountOffsetY" 
                      min={-15} max={15} 
                      value={formState.headerCountOffsetY} 
                      onChange={handleFieldChange} 
                    />
                  </div>
                </div>

              </s-section>
            </div>

            {/* Page & Toast Tab */}
            <div style={{ display: activeTab === 'page' ? 'block' : 'none' }}>
              <s-section heading="General & Wholesaler Settings">
                <div className="premium-card form-group-card">
                  <h3 className="form-group-title">Store Type Settings</h3>
                  
                  <SegmentedControlField 
                    label="Store Target Type" 
                    name="storeType" 
                    value={formState.storeType || "retail"} 
                    onChange={handleFieldChange} 
                    options={[
                      { label: 'Retail (General Store)', value: 'retail' },
                      { label: 'Wholesale (B2B Accounts)', value: 'wholesale' }
                    ]} 
                  />

                  {formState.storeType === 'wholesale' && (
                    <div className="wholesale-settings-box animate-fade-in">
                      <p className="field-notes">Non-logged-in wholesale clients will be redirected to Log In before they can save or view items.</p>
                      <TagsField 
                        label="Authorized Customer Tags" 
                        name="allowCustomer" 
                        value={formState.allowCustomer || "[]"} 
                        onChange={handleFieldChange} 
                      />
                      <div style={{ marginTop: '16px' }}>
                        <SwitchField 
                          label="Hide Prices for Guests"
                          description="Hide product prices on wishlist page for non-logged-in users."
                          name="hidePriceGuest"
                          checked={formState.hidePriceGuest === true || formState.hidePriceGuest === 'true'}
                          onChange={handleFieldChange}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="premium-card form-group-card" style={{ marginTop: '24px' }}>
                  <h3 className="form-group-title"><PremiumIcon name="file" size={18} /> Wishlist Sanctuary Page</h3>
                  
                  <div className="grid-2-col">
                    <TextField 
                      label="Page Header Title" 
                      name="wishlistPageTitle" 
                      value={formState.wishlistPageTitle} 
                      onChange={handleFieldChange} 
                    />
                    <SegmentedControlField
                      label="Title Alignment"
                      name="wishlistPageTitleAlignment"
                      options={[
                        { label: 'Align Left', value: 'left' },
                        { label: 'Align Center', value: 'center' },
                        { label: 'Align Right', value: 'right' }
                      ]}
                      value={formState.wishlistPageTitleAlignment}
                      onChange={handleFieldChange}
                    />
                  </div>

                  <div className="grid-2-col">
                    <SelectField 
                      label="Page Typography Font" 
                      name="wishlistPageFont" 
                      value={formState.wishlistPageFont} 
                      onChange={handleFieldChange} 
                      options={[
                        { label: 'Inherit (Theme Default)', value: 'inherit' },
                        { label: 'Baskerville, Georgia, serif', value: 'Georgia, serif' },
                        { label: 'Inter, sans-serif', value: 'Inter, sans-serif' },
                        { label: 'Outfit, sans-serif', value: 'Outfit, sans-serif' },
                        { label: 'Arial, sans-serif', value: 'Arial, sans-serif' },
                        { label: 'Helvetica, sans-serif', value: 'Helvetica, sans-serif' },
                        { label: 'Monospace Typo', value: 'Courier New, monospace' }
                      ]} 
                    />
                    <ColorField 
                      label="Remove Icon (X) Color" 
                      name="wishlistPageRemoveIconColor" 
                      value={formState.wishlistPageRemoveIconColor} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                  <s-divider />
                  <h4 className="sub-group-title">Wishlist Page Background & Typography</h4>
                  <div className="grid-2-col">
                    <ColorField label="Page Background" name="wishlistPageBgColor" value={formState.wishlistPageBgColor || "#ffffff"} onChange={handleFieldChange} />
                    <ColorField label="Card Text Color" name="wishlistPageCardTextColor" value={formState.wishlistPageCardTextColor || "#202223"} onChange={handleFieldChange} />
                  </div>
                  <div className="grid-2-col">
                    <SliderField label="Page Heading Size (px)" name="wishlistPageTitleFontSize" min={18} max={56} value={formState.wishlistPageTitleFontSize ?? 32} onChange={handleFieldChange} />
                    <SelectField label="Page Heading Weight" name="wishlistPageTitleFontWeight" value={formState.wishlistPageTitleFontWeight ?? 600} onChange={handleFieldChange} options={[300,400,500,600,700,800].map(weight => ({ label: String(weight), value: weight }))} />
                  </div>
                  <div className="grid-2-col">
                    <SliderField label="Product Text Size (px)" name="wishlistPageTextFontSize" min={10} max={24} value={formState.wishlistPageTextFontSize ?? 14} onChange={handleFieldChange} />
                    <SelectField label="Product Text Weight" name="wishlistPageTextFontWeight" value={formState.wishlistPageTextFontWeight ?? 400} onChange={handleFieldChange} options={[300,400,500,600,700].map(weight => ({ label: String(weight), value: weight }))} />
                  </div>

                  <s-divider />

                  <h4 className="sub-group-title">Wishlist Card Actions</h4>
                  <div className="grid-2-col">
                    <TextField 
                      label="Add to Cart Text" 
                      name="wishlistPageBtnLabel" 
                      value={formState.wishlistPageBtnLabel} 
                      onChange={handleFieldChange} 
                    />
                    <TextField 
                      label="Added to Cart Text" 
                      name="wishlistPageAddedBtnLabel" 
                      value={formState.wishlistPageAddedBtnLabel} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                  <div className="grid-3-col">
                    <ColorField 
                      label="Action Button Background" 
                      name="wishlistPageBtnBgColor" 
                      value={formState.wishlistPageBtnBgColor} 
                      onChange={handleFieldChange} 
                    />
                    <ColorField 
                      label="Added Button Background" 
                      name="wishlistPageAddedBtnBgColor" 
                      value={formState.wishlistPageAddedBtnBgColor} 
                      onChange={handleFieldChange} 
                    />
                    <ColorField 
                      label="Action Button Text Color" 
                      name="wishlistPageBtnTextColor" 
                      value={formState.wishlistPageBtnTextColor} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                  <s-divider />

                  <div className="wishlist-empty-state-header">
                    <h4 className="sub-group-title">Empty State Customization</h4>
                    <label className="checkbox-subtext-label" style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', cursor: 'pointer' }}>
                      <input 
                        type="checkbox" 
                        id="preview-empty-wishlist"
                        checked={showEmptyWishlist} 
                        onChange={(e) => setShowEmptyWishlist(e.target.checked)} 
                      />
                      <span>Preview empty state in mockup</span>
                    </label>
                  </div>

                  <div className="grid-2-col">
                    <TextField 
                      label="Empty Message" 
                      name="emptyWishlistText" 
                      value={formState.emptyWishlistText} 
                      onChange={handleFieldChange} 
                    />
                    <ColorField 
                      label="Empty Message Text Color" 
                      name="emptyWishlistTextColor" 
                      value={formState.emptyWishlistTextColor} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                  <div className="grid-2-col">
                    <TextField 
                      label="Shop Now Button text" 
                      name="shopNowBtnText" 
                      value={formState.shopNowBtnText} 
                      onChange={handleFieldChange} 
                    />
                    <TextField 
                      label="Shop Now Button URL link" 
                      name="shopNowBtnUrl" 
                      value={formState.shopNowBtnUrl} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                  <div className="grid-2-col">
                    <ColorField 
                      label="Shop Now Button Background" 
                      name="shopNowBtnBgColor" 
                      value={formState.shopNowBtnBgColor} 
                      onChange={handleFieldChange} 
                    />
                    <ColorField 
                      label="Shop Now Button Text Color" 
                      name="shopNowBtnTextColor" 
                      value={formState.shopNowBtnTextColor} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                  <s-divider />

                  <h4 className="sub-group-title">Floating Share Button</h4>
                  <div className="grid-2-col">
                    <ColorField 
                      label="Share Button Background" 
                      name="shareBtnBgColor" 
                      value={formState.shareBtnBgColor} 
                      onChange={handleFieldChange} 
                    />
                    <ColorField 
                      label="Share Button Icon Color" 
                      name="shareBtnIconColor" 
                      value={formState.shareBtnIconColor} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                  <s-divider />
                  <h4 className="sub-group-title">Share Popup Style</h4>
                  <div className="grid-2-col">
                    <ColorField label="Popup Background" name="shareDialogBgColor" value={formState.shareDialogBgColor || "#ffffff"} onChange={handleFieldChange} />
                    <ColorField label="Popup Text" name="shareDialogTextColor" value={formState.shareDialogTextColor || "#202020"} onChange={handleFieldChange} />
                  </div>
                  <div className="grid-2-col">
                    <ColorField label="Popup Button Background" name="shareDialogButtonBgColor" value={formState.shareDialogButtonBgColor || "#202020"} onChange={handleFieldChange} />
                    <ColorField label="Popup Button Text" name="shareDialogButtonTextColor" value={formState.shareDialogButtonTextColor || "#ffffff"} onChange={handleFieldChange} />
                  </div>

                  <s-divider />
                  <h4 className="sub-group-title">Custom CSS</h4>
                  <p className="field-notes">Optional CSS for advanced styling. Start selectors with .wishlist-page-wrapper, .wishlist__item, .wishlist-toggle-btn, .wishlist-product-page-btn, or .wishlist__share-dialog to target app controls. Do not include &lt;style&gt; tags, @import, url(), or expression(). CSS is applied as written, so broad selectors can change the rest of the storefront. Maximum 20,000 characters.</p>
                  <textarea name="customCss" rows={10} maxLength={20000} value={formState.customCss || ""} onChange={event => handleFieldChange("customCss", event.target.value)} style={{ width: "100%", fontFamily: "monospace", boxSizing: "border-box" }} aria-label="Custom storefront CSS" />

                  <div className="grid-2-col" style={{ marginBottom: "16px" }}>
                    <SelectField
                      label="Share Icon Style"
                      name="shareIconStyle"
                      options={[
                        { label: 'Connected Nodes (Default)', value: 'nodes' },
                        { label: 'Arrow Up (iOS Style)', value: 'arrow_up' }
                      ]}
                      onChange={handleFieldChange}
                      value={formState.shareIconStyle}
                    />
                    {formState.shareIconStyle === 'arrow_up' && (
                      <ColorField
                        label="Fixed Icon Color"
                        name="fixedShareIconColor"
                        value={formState.fixedShareIconColor}
                        onChange={handleFieldChange}
                      />
                    )}
                  </div>

                  <div className="grid-3-col">
                    <SelectField
                      label="Float Position"
                      name="shareBtnPosition"
                      options={[
                        { label: 'Bottom Right', value: 'bottom-right' },
                        { label: 'Bottom Left', value: 'bottom-left' },
                        { label: 'Top Right', value: 'top-right' },
                        { label: 'Top Left', value: 'top-left' }
                      ]}
                      onChange={handleFieldChange}
                      value={formState.shareBtnPosition}
                    />
                    <TextField 
                      type="number" 
                      label="Margin X (px)" 
                      name="shareBtnOffsetX" 
                      value={formState.shareBtnOffsetX.toString()} 
                      onChange={handleFieldChange} 
                    />
                    <TextField 
                      type="number" 
                      label="Margin Y (px)" 
                      name="shareBtnOffsetY" 
                      value={formState.shareBtnOffsetY.toString()} 
                      onChange={handleFieldChange} 
                    />
                  </div>

                </div>

                <div className="premium-card form-group-card" style={{ marginTop: '24px' }}>
                  <h3 className="form-group-title"><PremiumIcon name="bell" size={18} /> Toast Alerts</h3>
                  
                  <SwitchField 
                    label="Enable Live Notification Toasts"
                    description="Provide shoppers with direct reassurance popups when items slide into or out of their wishlist."
                    name="showToast"
                    checked={showToast}
                    onChange={handleFieldChange}
                  />

                  {showToast && (
                    <div className="animate-fade-in">
                      <div className="grid-2-col">
                        <TextField 
                          label="Saved Message" 
                          name="toastSavedText" 
                          value={toastSavedText} 
                          onChange={handleFieldChange} 
                        />
                        <TextField 
                          label="Removed Message" 
                          name="toastRemovedText" 
                          value={toastRemovedText} 
                          onChange={handleFieldChange} 
                        />
                      </div>
                      
                      <div className="grid-2-col">
                        <ColorField 
                          label="Toast Box Background" 
                          name="toastBgColor" 
                          value={toastBgColor} 
                          onChange={handleFieldChange} 
                        />
                        <ColorField 
                          label="Toast Box Text Color" 
                          name="toastTextColor" 
                          value={toastTextColor} 
                          onChange={handleFieldChange} 
                        />
                      </div>
                    </div>
                  )}
                </div>
              </s-section>
            </div>

            {/* Bottom Actions Row */}
            <div className="bottom-actions-row">
              <s-button type="submit" variant="primary" disabled={isSaving}>
                {isSaving ? "Publishing design..." : "Publish Customization"}
              </s-button>
              <s-button type="button" variant="secondary" onClick={handleReset}>
                Reset to Default Design
              </s-button>
            </div>
          </Form>
        </div>

        {/* Right Side: Interactive Store Mockup (WOW component) */}
        <div className="preview-sidebar">
          <div className="preview-sticky-container">
            <div className="preview-header-meta">
              <div className="badge-live-dot">
                <span className="live-dot"></span>
                <span className="live-text">PREVIEW</span>
              </div>
              <p className="preview-subtitle-text">Click elements to preview add/remove actions, animations, and responsive components.</p>
            </div>

            <div className="preview-browser-frame">
              {/* Browser bar */}
              <div className="browser-top-bar">
                <div className="browser-circles">
                  <span className="circle"></span>
                  <span className="circle"></span>
                  <span className="circle"></span>
                </div>
                <div className="browser-address">
                  <span>your-luxury-boutique.myshopify.com</span>
                </div>
                <div className="browser-reload">↻</div>
              </div>

              {/* View selectors */}
              <div className="browser-preview-tabs">
                <button 
                  type="button" 
                  className={`preview-tab-btn ${previewMode === 'grid' ? 'active' : ''}`}
                  onClick={() => setPreviewMode('grid')}
                >
                  Collection Grid
                </button>
                <button 
                  type="button" 
                  className={`preview-tab-btn ${previewMode === 'pdp' ? 'active' : ''}`}
                  onClick={() => setPreviewMode('pdp')}
                >
                  Product PDP
                </button>
                <button 
                  type="button" 
                  className={`preview-tab-btn ${previewMode === 'wishlist' ? 'active' : ''}`}
                  onClick={() => setPreviewMode('wishlist')}
                >
                  Wishlist Sanctuary
                </button>
              </div>

              {/* Mock Shopify Store Canvas */}
              <div className="mock-store-canvas">
                
                {/* Store Header Navigation */}
                <header className="mock-header-nav">
                  <span className="mock-brand-logo">L A R O C H E</span>
                  <nav className="mock-nav-links">
                    <span>Shop</span>
                    <span>Exclusive</span>
                    <span>Curated</span>
                  </nav>
                  
                  <div className="mock-nav-actions">
                    {/* Header Heart Wishlist Icon */}
                    <div className="mock-nav-heart-wrapper">
                      <svg 
                        xmlns="http://www.w3.org/2000/svg" 
                        viewBox="0 0 24 24" 
                        width="20" 
                        height="20" 
                        fill={formState.headerIconColor || '#111111'}
                      >
                        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
                      </svg>
                      <span 
                        className="mock-nav-badge-bubble"
                        style={{
                          backgroundColor: formState.headerCountBgColor || '#ff4d4d',
                          color: formState.headerCountTextColor || '#ffffff',
                          transform: `translate(${formState.headerCountOffsetX || 0}px, ${-(formState.headerCountOffsetY || 3)}px)`
                        }}
                      >
                        {totalPreviewWishCount}
                      </span>
                    </div>
                    
                    {/* Mock Share Button */}
                    <div style={getShareBtnStyle()}>
                      {formState.shareIconStyle === 'arrow_up' ? (
                        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={formState.fixedShareIconColor || '#000000'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>
                      ) : (
                        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
                      )}
                    </div>
                    
                    {/* Mock Cart Bag */}
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="feather feather-shopping-bag" style={{color: '#111111'}}>
                      <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path>
                      <line x1="3" y1="6" x2="21" y2="6"></line>
                      <path d="M16 10a4 4 0 0 1-8 0"></path>
                    </svg>
                  </div>
                </header>

                {/* Main preview body */}
                <div className="preview-canvas-content" style={{ fontFamily: formState.wishlistPageFont === 'inherit' ? 'inherit' : formState.wishlistPageFont }}>
                  
                  {/* Mode 1: Product Grid */}
                  {previewMode === 'grid' && (
                    <div className="mock-grid-wrapper animate-fade-in">
                      <div className="mock-view-headline">Featured Collection</div>
                      <div className="mock-grid-layout" style={{ gap: `${formState.productCardGridGap || 5}px` }}>
                        {gridItems.map((item) => (
                          <div 
                            key={item.id} 
                            className="mock-product-card"
                            style={{
                              borderColor: formState.productCardBorderColor || '#e8e8e8',
                              borderStyle: formState.productCardBorderStyle || 'solid',
                              borderWidth: `${formState.productCardBorderWidth ?? 1}px`,
                              borderRadius: `${formState.productCardBorderRadius ?? 8}px`,
                              transition: 'all 0.3s ease'
                            }}
                          >
                            <div className="mock-card-img-container">
                              <span className="mock-product-emoji">{item.image}</span>
                              
                              {/* Customizable heart overlay button */}
                              <button 
                                type="button"
                                className={`mock-heart-overlay-btn ${formState.cardIconPosition || 'top-right'}`}
                                onClick={() => handleGridHeartClick(item.id)}
                                style={{
                                  transition: 'transform 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275)'
                                }}
                              >
                                <svg 
                                  xmlns="http://www.w3.org/2000/svg" 
                                  viewBox="0 0 24 24" 
                                  width="16" 
                                  height="16" 
                              fill={item.added ? (formState.cardIconColor || '#ff4d4d') : (formState.cardIconInactiveColor || '#555555')}
                              style={{ width: `${formState.cardIconSize || 22}px`, height: `${formState.cardIconSize || 22}px` }}
                                >
                                  <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
                                </svg>
                              </button>
                            </div>
                            <div className="mock-card-info">
                              <span className="mock-item-name">{item.name}</span>
                              <span className="mock-item-price">{item.price}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Mode 2: Product Detail Page */}
                  {previewMode === 'pdp' && (
                    <div className="mock-pdp-wrapper animate-fade-in">
                      <div className="mock-pdp-cols">
                        <div className="mock-pdp-img-col">
                          <div className="mock-pdp-large-img">
                            <span style={{ fontSize: '48px' }}>👗</span>
                          </div>
                        </div>
                        <div className="mock-pdp-meta-col">
                          <span className="mock-pdp-vendor">LA ROCHE EDITORIAL</span>
                          <h2 className="mock-pdp-title" style={{ fontSize: '16px', fontWeight: 'bold' }}>Silk Slip Dress</h2>
                          <div className="mock-pdp-price">$240.00</div>
                          
                          <div className="mock-pdp-sizes">
                            <span className="size-badge">XS</span>
                            <span className="size-badge active">S</span>
                            <span className="size-badge">M</span>
                            <span className="size-badge">L</span>
                          </div>

                          <div className="mock-pdp-actions">
                            <button type="button" className="mock-pdp-atc-btn">Add to Cart</button>
                            
                            {/* PDP Wishlist Button */}
                            <button 
                              type="button" 
                              className="mock-pdp-wish-btn"
                              onClick={handlePdpHeartClick}
                              style={{
                                backgroundColor: formState.pdpBtnBgColor || '#000000',
                                color: formState.pdpBtnTextColor || '#ffffff',
                                fontSize: `${formState.pdpBtnFontSize || 14}px`,
                                fontWeight: formState.pdpBtnFontWeight || 600
                              }}
                            >
                              <svg 
                                xmlns="http://www.w3.org/2000/svg" 
                                viewBox="0 0 24 24" 
                                width="15" 
                                height="15" 
                                fill={pdpBtnIconColor}
                                style={{
                                  marginRight: '8px',
                                  transition: 'transform 0.2s ease',
                                  transform: pdpAdded ? 'scale(1.15)' : 'scale(1)'
                                }}
                              >
                                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
                              </svg>
                              {pdpAdded ? (formState.pdpBtnAddedLabel || "ADDED TO WISHLIST") : (formState.pdpBtnLabel || "ADD TO WISHLIST")}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Mode 3: Wishlist Sanctuary Page */}
                  {previewMode === 'wishlist' && (
                    <div className="mock-wishlist-page-wrapper animate-fade-in" style={{ backgroundColor: formState.wishlistPageBgColor || '#ffffff' }}>
                      
                      {/* Title alignment */}
                      <h2 
                        className="mock-wishlist-page-title"
                        style={{
                          textAlign: formState.wishlistPageTitleAlignment || 'center',
                          color: '#111111',
                          fontSize: `${formState.wishlistPageTitleFontSize || 32}px`,
                          fontWeight: formState.wishlistPageTitleFontWeight || 600,
                          marginTop: '8px'
                        }}
                      >
                        {formState.wishlistPageTitle || "My Wishlist"}
                      </h2>

                      {/* Conditional display of empty state or grid */}
                      {showEmptyWishlist || wishlistItems.length === 0 ? (
                        <div className="mock-wishlist-empty-state">
                          <p 
                            className="mock-empty-text"
                            style={{ color: formState.emptyWishlistTextColor || '#555555' }}
                          >
                            {formState.emptyWishlistText || "Your wishlist is empty."}
                          </p>
                          <button 
                            type="button" 
                            className="mock-empty-cta"
                            onClick={() => triggerToast("Navigating to shop...")}
                            style={{
                              backgroundColor: formState.shopNowBtnBgColor || '#000000',
                              color: formState.shopNowBtnTextColor || '#ffffff'
                            }}
                          >
                            {formState.shopNowBtnText || "Shop Now"}
                          </button>
                        </div>
                      ) : (
                        <div className="mock-wishlist-grid" style={{
                          gridTemplateColumns: `repeat(${Math.min(Number(formState.productCardGridDesktop) || 4, wishlistItems.length)}, minmax(0, ${formState.wishlistPageCardMaxWidth || 320}px))`,
                          justifyContent: 'center',
                          gap: `${formState.productCardGridGap || 16}px`,
                        }}>
                          {wishlistItems.map((item) => (
                            <div key={item.id} className="mock-wishlist-card" style={{
                              background: formState.wishlistPageCardBgColor || '#ffffff',
                              color: formState.wishlistPageCardTextColor || '#202223',
                              borderRadius: `${formState.productCardBorderRadius ?? 8}px`,
                            }}>
                              
                              {/* Remove item button */}
                              <button 
                                type="button" 
                                className="mock-wishlist-remove"
                                onClick={() => handleWishlistRemove(item.id)}
                                style={{ color: formState.wishlistPageRemoveIconColor || '#ff4d4d' }}
                              >
                                ✕
                              </button>
                              
                              <div className="mock-wishlist-img-box" style={{
                                aspectRatio: ({ square: '1 / 1', portrait: '4 / 5', landscape: '4 / 3' })[formState.wishlistPageImageRatio || 'square'],
                                height: 'auto',
                                background: formState.wishlistPageCardBgColor || '#ffffff',
                              }}>
                                <span className="mock-wishlist-emoji" style={{ objectFit: formState.wishlistPageImageFit || 'contain' }}>{item.image}</span>
                              </div>
                              <div className="mock-wishlist-details">
                                <div className="mock-wishlist-name" style={{ fontSize: `${formState.wishlistPageTextFontSize || 14}px`, fontWeight: formState.wishlistPageTextFontWeight || 400 }}>{item.name}</div>
                                <div className="mock-wishlist-price" style={{ fontSize: `${formState.wishlistPageTextFontSize || 14}px`, fontWeight: formState.wishlistPageTextFontWeight || 400 }}>{item.price}</div>
                                
                                {/* Add to Cart button */}
                                <button 
                                  type="button" 
                                  className="mock-wishlist-atc"
                                  onClick={() => triggerToast("Added to Cart!")}
                                  style={{
                                    backgroundColor: formState.wishlistPageBtnBgColor || '#000000',
                                    color: formState.wishlistPageBtnTextColor || '#ffffff'
                                  }}
                                >
                                  {formState.wishlistPageBtnLabel || "Add to Cart"}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Mock Interactive Toast Alert Popup */}
                  <div 
                    className={`preview-toast-widget ${toastActive ? 'active' : ''}`}
                    style={{
                      backgroundColor: toastBgColor,
                      color: toastTextColor
                    }}
                  >
                    <svg 
                      xmlns="http://www.w3.org/2000/svg" 
                      viewBox="0 0 24 24" 
                      width="14" 
                      height="14" 
                      fill={toastTextColor} 
                      style={{ marginRight: '8px' }}
                    >
                      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
                    </svg>
                    <span>{toastMessage}</span>
                  </div>

                </div>
              </div>
              
              {/* Floating share button simulation */}
              {previewMode === 'wishlist' && (
                <button type="button" aria-label="Preview sharing wishlist" style={getShareBtnStyle()} onClick={() => triggerToast("Copied Wishlist Share Link!")}>
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="feather feather-share-2">
                    <circle cx="18" cy="5" r="3"></circle>
                    <circle cx="6" cy="12" r="3"></circle>
                    <circle cx="18" cy="19" r="3"></circle>
                    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
                  </svg>
                </button>
              )}
            </div>
            
            <div className="simulation-control-row">
              <span className="sim-helper-text">Trigger simulator action:</span>
              <button 
                type="button" 
                className="sim-action-btn"
                onClick={() => triggerToast(formState.toastSavedText || "Item Saved")}
              >
                Simulate Save Toast
              </button>
              <button 
                type="button" 
                className="sim-action-btn"
                onClick={() => triggerToast(formState.toastRemovedText || "Item Removed")}
              >
                Simulate Remove Toast
              </button>
            </div>
          </div>
        </div>

      </div>

      </div>

      {/* Reset Modal Overlay */}
      <s-modal ref={resetModalRef} id="reset-modal" heading="Reset Customizer Style?" accessibilityLabel="Reset customization styles to defaults">
        <s-box padding="base">
          <s-text>Revert all colors, label text, and offset metrics back to their original defaults. You must click &#39;Publish Customization&#39; to make these modifications permanent on your storefront.</s-text>
        </s-box>
        <s-button slot="primary-action" onClick={confirmReset} variant="primary">Reset to Defaults</s-button>
        <s-button slot="secondary-actions" onClick={() => resetModalRef.current?.hideOverlay()}>Cancel</s-button>
      </s-modal>
    </s-page>
  );
}

/* Helper Custom Form Controls */

const PremiumIcon = ({ name, size = 18, style = {} }) => {
  const icons = {
    rocket: <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>,
    grid: <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>,
    bag: <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path><line x1="3" y1="6" x2="21" y2="6"></line><path d="M16 10a4 4 0 0 1-8 0"></path></svg>,
    settings: <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>,
    bell: <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>,
    file: <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>,
    arrowUp: <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline></svg>
  };
  return <span style={{ display: 'inline-flex', alignItems: 'center', marginRight: '6px', verticalAlign: 'text-bottom', ...style }}>{icons[name] || icons.grid}</span>;
};

const ColorField = ({ label, name, value, onChange }) => (
  <div className="premium-field-wrapper">
    <label className="premium-label" htmlFor={name}>{label}</label>
    <div className="color-picker-container">
      <div className="color-swatch-circle" style={{ backgroundColor: value }}>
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
        className="premium-hex-input"
        id={`${name}-hex`}
        aria-label={`${label} hex value`}
        value={value}
        onChange={(e) => onChange(name, e.target.value)}
        maxLength={7}
      />
    </div>
  </div>
);

const TextField = ({ label, name, value, onChange, type = "text" }) => (
  <div className="premium-field-wrapper">
    <label className="premium-label" htmlFor={name}>{label}</label>
    <input
      type={type}
      id={name}
      name={name}
      className="premium-text-input"
      value={value}
      onChange={(e) => onChange(name, e.target.value)}
    />
  </div>
);

const SelectField = ({ label, name, value, options, onChange }) => (
  <div className="premium-field-wrapper">
    <label className="premium-label" htmlFor={name}>{label}</label>
    <div className="premium-select-wrapper">
      <select
        id={name}
        name={name}
        className="premium-select"
        value={value}
        onChange={(e) => onChange(name, e.target.value)}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
    </div>
  </div>
);

const SegmentedControlField = ({ label, name, value, options, onChange }) => (
  <div className="premium-field-wrapper">
    <span className="premium-label" id={`${name}-label`}>{label}</span>
    <div className="segmented-control" role="group" aria-labelledby={`${name}-label`}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className={`segmented-button ${value === opt.value ? 'active' : ''}`}
          onClick={() => onChange(name, opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
    <input type="hidden" name={name} value={value} />
  </div>
);

const SliderField = ({ label, name, min, max, value, onChange }) => (
  <div className="premium-field-wrapper">
    <label className="premium-label" htmlFor={name}>{label}</label>
    <div className="slider-row">
      <input
        type="range"
        id={name}
        name={name}
        min={min}
        max={max}
        className="premium-range-slider"
        value={value}
        onChange={(e) => onChange(name, parseInt(e.target.value, 10))}
      />
      <span className="slider-value-display">{value}px</span>
    </div>
  </div>
);

const SwitchField = ({ label, description, name, checked, onChange }) => (
  <div className="premium-field-wrapper">
    <div className="switch-row-container">
      <label className="ios-toggle-switch" aria-label={label}>
        <input
          type="checkbox"
          id={name}
          name={name}
          aria-label={label}
          checked={checked}
          onChange={(e) => onChange(name, e.target.checked)}
        />
        <span className="ios-toggle-slider"></span>
      </label>
      <div className="switch-label-meta">
        <span className="premium-label" style={{ margin: 0 }}>{label}</span>
        {description && <span className="premium-field-desc">{description}</span>}
      </div>
    </div>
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
    <div className="premium-field-wrapper">
      <label className="premium-label" htmlFor={name}>{label}</label>
      <div className="tags-input-container">
        <input 
          type="text" 
          id={name}
          className="premium-text-input tags-input" 
          value={inputValue} 
          onChange={(e) => setInputValue(e.target.value)} 
          onKeyDown={handleKeyDown}
          placeholder="Type tag and press Enter"
        />
        <button 
          type="button" 
          className="add-tag-pill-btn"
          onClick={handleAddTag}
          disabled={!inputValue.trim()}
        >
          Add
        </button>
      </div>
      
      <input type="hidden" name={name} value={value} />
      
      <div className="tags-pills-list">
        {tags.map(tag => (
          <span key={tag} className="tag-badge-pill">
            {tag} 
            <button 
              type="button" 
              className="remove-tag-btn"
              onClick={() => removeTag(tag)} 
            >
              ✕
            </button>
          </span>
        ))}
        {tags.length === 0 && <span className="no-tags-notice">No authorized tags defined. Anyone can add to cart.</span>}
      </div>
    </div>
  );
};

/* Unified Luxury Design CSS */

const PremiumStyles = () => (
  <style dangerouslySetInnerHTML={{__html: `
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=Playfair+Display:ital,wght@0,300..900;1,300..900&display=swap');

        /* Override Shopify Polaris default width limits for Visual Customizer */
        s-page,
        .Polaris-Page,
        .Polaris-Page-Content,
        .Polaris-Layout,
        .Polaris-Layout__Section,
        div[class*="Polaris-Page"],
        div[class*="Polaris-Layout"] {
          max-width: 100% !important;
          width: 100% !important;
          padding: 0 16px !important;
        }

        :root {
          --luxury-primary: #1e1b4b;
          --luxury-accent: #4f46e5;
          --luxury-accent-light: rgba(79, 70, 229, 0.06);
          --luxury-bg: #f8fafc;
          --luxury-text: #1e293b;
          --luxury-muted: #64748b;
          --luxury-border: rgba(226, 232, 240, 0.8);
          --luxury-shadow: 0 4px 20px rgba(0, 0, 0, 0.02);
          --luxury-shadow-hover: 0 10px 30px rgba(79, 70, 229, 0.08);
          --luxury-font-display: 'Playfair Display', serif;
          --luxury-font-sans: 'Outfit', sans-serif;
        }

        /* Layout Reset & Banner */
        .customizer-main-wrap,
        .customization-layout,
        .customization-layout * {
          box-sizing: border-box;
        }
        .customizer-main-wrap {
          display: flex;
          flex-direction: column;
          gap: 28px;
          width: 100% !important;
          max-width: 100% !important;
        }
        .customization-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
          gap: 20px;
          align-items: start;
          font-family: var(--luxury-font-sans);
          color: var(--luxury-text);
          background-color: var(--luxury-bg);
          padding: 14px;
          border-radius: 12px;
          max-width: 100% !important;
          width: 100% !important;
          margin: 0 auto;
        }
        @media (max-width: 1024px) {
          .customization-layout {
            grid-template-columns: 1fr;
          }
        }

    .customizer-header-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: linear-gradient(135deg, #1e1b4b 0%, #4f46e5 50%, #8b5cf6 100%);
      padding: 32px 40px;
      border-radius: 20px;
      margin-bottom: 32px;
      color: #ffffff;
      box-shadow: 0 10px 30px rgba(79, 70, 229, 0.15);
    }
    @media (max-width: 768px) {
      .customizer-header-banner {
        flex-direction: column;
        align-items: flex-start;
        gap: 20px;
        padding: 24px;
      }
    }
    .luxury-banner-btn {
      background: transparent;
      color: #ffffff;
      border: 1px solid var(--luxury-accent);
      padding: 10px 22px;
      font-family: var(--luxury-font-sans);
      font-size: 13px;
      font-weight: 500;
      border-radius: 30px;
      cursor: pointer;
      transition: all 0.25s ease;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      position: relative;
      overflow: hidden;
    }
    .luxury-banner-btn::before {
      content: '';
      position: absolute;
      top: 0;
      left: -100%;
      width: 100%;
      height: 100%;
      background: linear-gradient(
        90deg,
        transparent,
        rgba(255, 255, 255, 0.25),
        transparent
      );
      transition: 0.5s;
    }
    .luxury-banner-btn:hover::before {
      left: 100%;
      transition: 0.7s;
    }
    .luxury-banner-btn:hover {
      background: #25225e;
      color: #ffffff;
      border-color: #25225e;
      transform: translateY(-2px) scale(1.02);
      box-shadow: 0 4px 10px rgba(30, 27, 75, 0.12);
    }
    .luxury-title {
      font-family: var(--luxury-font-display);
      font-size: 32px;
      font-weight: 500;
      letter-spacing: 0.02em;
      margin: 0 0 8px 0;
      color: #ffffff;
    }
    .luxury-subtitle {
      font-size: 15px;
      color: #e2e8f0;
      max-width: 600px;
      margin: 0;
      line-height: 1.5;
    }

    /* Onboarding Card styling */
    .setup-onboarding-card {
      background: #ffffff !important;
      border: 1px solid rgba(79, 70, 229, 0.15) !important;
      border-radius: 16px !important;
      padding: 10px 20px !important;

    }
    .setup-grid-cols {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-bottom: 24px;
    }
    @media (max-width: 768px) {
      .setup-grid-cols {
        grid-template-columns: 1fr;
        gap: 32px;
      }
    }
    .setup-col {
      position: relative;
      padding-left: 40px;
      padding-right: 16px;
    }
    .setup-col:first-child {
      border-right: 1px solid var(--luxury-border);
    }
    @media (max-width: 768px) {
      .setup-col:first-child {
        border-right: none;
        border-bottom: 1px solid var(--luxury-border);
        padding-bottom: 32px;
        margin-bottom: 8px;
      }
      .setup-col {
        padding-right: 0;
      }
    }
    .setup-col .step-badge {
      position: absolute;
      left: 0;
      top: 0;
      font-family: var(--luxury-font-display);
      font-size: 28px;
      font-weight: 600;
      color: var(--luxury-accent);
      line-height: 1;
    }
    .setup-col .step-heading {
      font-size: 16px;
      font-weight: 600;
      margin: 0 0 8px 0;
      color: var(--luxury-primary);
    }
    .setup-col .step-desc {
      font-size: 14px;
      color: var(--luxury-muted);
      margin: 0 0 18px 0;
      line-height: 1.5;
    }
    .setup-col .step-bullets {
      margin-top: 18px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 13px;
      color: #4a5568;
      border-top: 1px solid var(--luxury-border);
      padding-top: 12px;
    }
    .setup-btn-wrapper {
      margin-bottom: 8px;
    }
    .luxury-setup-btn {
      background: var(--luxury-primary);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.1);
      padding: 10px 24px;
      font-family: var(--luxury-font-sans);
      font-size: 13px;
      font-weight: 500;
      border-radius: 30px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      box-shadow: 0 2px 6px rgba(0,0,0,0.05);
      position: relative;
      overflow: hidden;
    }
    .luxury-setup-btn::before {
      content: '';
      position: absolute;
      top: 0;
      left: -100%;
      width: 100%;
      height: 100%;
      background: linear-gradient(
        90deg,
        transparent,
        rgba(255, 255, 255, 0.25),
        transparent
      );
      transition: 0.5s;
    }
    .luxury-setup-btn:hover::before {
      left: 100%;
      transition: 0.7s;
    }
    .luxury-setup-btn:hover {
      background: #25225e;
      color: #ffffff;
      border-color: #25225e;
      transform: translateY(-2px) scale(1.02);
      box-shadow: 0 4px 10px rgba(30, 27, 75, 0.12);
    }
    .luxury-setup-btn:active {
      transform: translateY(0);
    }
    .setup-alternative-note {
      font-size: 13px;
      color: var(--luxury-muted);
      background: #f8fafc;
      padding: 14px 20px;
      border-radius: 10px;
      border: 1px dashed var(--luxury-border);
      line-height: 1.5;
    }

    /* Tab Controls */
    .custom-tabs-container {
      display: flex;
      background: #f1f5f9;
      padding: 6px;
      border-radius: 14px;
      gap: 6px;
      margin-bottom: 20px;
      overflow-x: auto;
      border: 1px solid rgba(0, 0, 0, 0.03);
    }
    .tab-button {
      flex: 1;
      padding: 10px 14px;
      font-size: 14px;
      font-weight: 500;
      color: var(--luxury-muted);
      background: transparent;
      border: none;
      cursor: pointer;
      border-radius: 10px;
      transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      white-space: nowrap;
    }
    .tab-button:hover {
      color: var(--luxury-primary);
      background: rgba(255, 255, 255, 0.4);
    }
    .tab-button.active {
      background: var(--luxury-primary);
      color: #ffffff;
      box-shadow: 0 4px 12px rgba(30, 27, 75, 0.15);
      font-weight: 600;
    }

    /* Cards & Components */
    .premium-card {
      background: #ffffff !important;
      border: 1px solid var(--luxury-border) !important;
      border-radius: 12px !important;
      padding: 12px !important;
      transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1) !important;
    }
    .premium-card:hover {
      border-color: rgba(79, 70, 229, 0.25) !important;
    }

    .form-group-title {
      font-family: var(--luxury-font-display);
      font-size: 20px;
      color: var(--luxury-primary);
      margin: 0 0 20px 0;
      border-bottom: 1px solid var(--luxury-border);
      padding-bottom: 12px;
      font-weight: 500;
    }
    .sub-group-title {
      font-family: var(--luxury-font-sans);
      font-size: 14px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--luxury-primary);
      margin: 24px 0 16px 0;
      font-weight: 600;
    }

    /* Grid helpers */
    .grid-2-col {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 20px;
    }
    .grid-3-col {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 12px;
    }
    @media (max-width: 600px) {
      .grid-2-col, .grid-3-col {
        grid-template-columns: 1fr;
        gap: 12px;
      }
    }

    /* Form Fields */
    .premium-field-wrapper {
      margin-bottom: 22px;
    }
    .premium-label {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--luxury-primary);
      margin-bottom: 8px;
      display: block;
    }
    .premium-text-input {
      padding: 12px 16px;
      border-radius: 10px;
      border: 1px solid var(--luxury-border);
      width: 100%;
      background: #ffffff;
      font-size: 14px;
      color: var(--luxury-primary);
      transition: all 0.25s ease;
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.01);
    }
    .premium-text-input:focus {
      outline: none;
      border-color: var(--luxury-accent);
      box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.15);
    }

    /* Color picker dropdown */
    .color-picker-container {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .color-swatch-circle {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      border: 1px solid rgba(0, 0, 0, 0.08);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.03);
      cursor: pointer;
      position: relative;
      overflow: hidden;
      transition: transform 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.15);
      flex-shrink: 0;
    }
    .color-swatch-circle:hover {
      transform: scale(1.08);
      box-shadow: 0 0px 4px rgba(0, 0, 0, 0.06);
    }
    .color-swatch-circle input[type="color"] {
      position: absolute;
      top: -50%;
      left: -50%;
      width: 200%;
      height: 200%;
      opacity: 0;
      cursor: pointer;
    }
    .premium-hex-input {
      font-family: monospace;
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      color: #333333;
      border: 1px solid var(--luxury-border);
      padding: 8px 10px;
      border-radius: 4px;
      width: 80px;
      text-align: center;
      background: #ffffff;
    }
    .premium-hex-input:focus {
      outline: none;
      border-color: var(--luxury-accent);
    }

    /* Select element */
    .premium-select-wrapper {
      position: relative;
      width: 100%;
    }
    .premium-select {
      padding: 12px 16px;
      border-radius: 10px;
      border: 1px solid var(--luxury-border);
      width: 100%;
      background: #ffffff;
      font-size: 14px;
      color: var(--luxury-primary);
      cursor: pointer;
      appearance: none;
      transition: all 0.25s ease;
    }
    .premium-select-wrapper:after {
      content: "▼";
      font-size: 10px;
      position: absolute;
      right: 16px;
      top: 50%;
      transform: translateY(-50%);
      color: var(--luxury-muted);
      pointer-events: none;
    }
    .premium-select:focus {
      outline: none;
      border-color: var(--luxury-accent);
    }

    /* Range slider styling */
    .slider-row {
      display: flex;
      align-items: center;
      gap: 16px;
    }
    .premium-range-slider {
      flex: 1;
      height: 4px;
      border-radius: 2px;
      background: #e2e8f0;
      outline: none;
      -webkit-appearance: none;
      cursor: pointer;
    }
    .premium-range-slider::-webkit-slider-thumb {
      -webkit-appearance: none;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: var(--luxury-primary);
      border: 2px solid #ffffff;
      box-shadow: 0 1px 4px rgba(0,0,0,0.08);
      transition: transform 0.15s ease;
    }
    .premium-range-slider::-webkit-slider-thumb:hover {
      transform: scale(1.2);
    }
    .slider-value-display {
      font-size: 13px;
      font-weight: 600;
      color: var(--luxury-primary);
      width: 48px;
      text-align: right;
    }

    /* Segmented Controls */
    .segmented-control {
      display: flex;
      background: #e2e8f0;
      padding: 4px;
      border-radius: 10px;
      gap: 2px;
      width: fit-content;
    }
    .segmented-button {
      padding: 6px 10px;
      font-size: 12px;
      font-weight: 500;
      color: var(--luxury-muted);
      background: transparent;
      border: none;
      cursor: pointer;
      border-radius: 8px;
      transition: all 0.25s ease;
    }
    .segmented-button:hover {
      color: var(--luxury-primary);
    }
    .segmented-button.active {
      background: #ffffff;
      color: var(--luxury-primary);
      box-shadow: 0 2px 4px rgba(0,0,0,0.02);
      font-weight: 600;
    }

    /* iOS Toggle Switch */
    .switch-row-container {
      display: flex;
      align-items: center;
      gap: 16px;
    }
    .ios-toggle-switch {
      position: relative;
      display: inline-block;
      width: 52px;
      height: 28px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .ios-toggle-switch input {
      opacity: 0;
      width: 0;
      height: 0;
    }
    .ios-toggle-slider {
      position: absolute;
      top: 0; left: 0; right: 0; bottom: 0;
      background-color: #e2e8f0;
      transition: 0.35s cubic-bezier(0.4, 0, 0.2, 1);
      border-radius: 34px;
    }
    .ios-toggle-slider:before {
      position: absolute;
      content: "";
      height: 22px;
      width: 22px;
      left: 3px;
      bottom: 3px;
      background-color: #ffffff;
      transition: 0.35s cubic-bezier(0.4, 0, 0.2, 1);
      border-radius: 50%;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
    }
    .ios-toggle-switch input:checked + .ios-toggle-slider {
      background-color: var(--luxury-primary);
    }
    .ios-toggle-switch input:checked + .ios-toggle-slider:before {
      transform: translateX(24px);
    }
    .switch-label-meta {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .premium-field-desc {
      font-size: 13px;
      color: var(--luxury-muted);
    }

    /* Tag badges for Wholesaler setting */
    .tags-input-container {
      display: flex;
      gap: 8px;
      margin-bottom: 12px;
    }
    .tags-input {
      max-width: 220px;
    }
    .add-tag-pill-btn {
      padding: 10px 16px;
      background: var(--luxury-primary);
      color: white;
      border: none;
      border-radius: 8px;
      font-weight: 500;
      cursor: pointer;
      transition: opacity 0.2s;
    }
    .add-tag-pill-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .tags-pills-list {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .tag-badge-pill {
      background: var(--luxury-accent-light);
      border: 1px solid rgba(79, 70, 229, 0.25);
      color: var(--luxury-primary);
      padding: 6px 12px;
      border-radius: 20px;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 500;
    }
    .remove-tag-btn {
      background: none;
      border: none;
      color: var(--luxury-muted);
      cursor: pointer;
      padding: 0;
      font-size: 12px;
    }
    .remove-tag-btn:hover {
      color: #ff4d4d;
    }
    .no-tags-notice, .field-notes {
      font-size: 13px;
      color: var(--luxury-muted);
      font-style: italic;
    }
    .wholesale-settings-box {
      margin-top: 16px;
      padding: 16px;
      background: #f8fafc;
      border-radius: 12px;
      border-left: 3px solid var(--luxury-accent);
    }

    /* Setup step cards */
    .setup-guide-grid {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .setup-step-card {
      position: relative;
      padding-left: 80px !important;
    }
    .step-badge {
      position: absolute;
      left: 24px;
      top: 28px;
      font-family: var(--luxury-font-display);
      font-size: 28px;
      font-weight: 600;
      color: var(--luxury-accent);
    }
    .step-heading {
      font-size: 16px;
      font-weight: 600;
      margin: 0 0 6px 0;
      color: var(--luxury-primary);
    }
    .step-desc {
      font-size: 14px;
      color: var(--luxury-muted);
      margin: 0 0 16px 0;
      line-height: 1.5;
    }
    .step-bullets {
      margin-top: 16px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 13px;
      color: #4a5568;
      border-top: 1px solid var(--luxury-border);
      padding-top: 12px;
    }
    .onboarding-notice {
      background: #f8fafc;
      padding: 20px;
      border-radius: 12px;
      border: 1px dashed var(--luxury-border);
    }
    .onboarding-notice h4 {
      margin: 0 0 8px 0;
      font-size: 14px;
      font-weight: 600;
      color: var(--luxury-primary);
    }
    .onboarding-notice p {
      margin: 0;
      font-size: 13px;
      color: var(--luxury-muted);
      line-height: 1.5;
    }

    /* Live Preview Section Styles */
    .preview-sidebar {
      position: sticky;
      top: 24px;
      z-index: 10;
    }
    @media (max-width: 1024px) {
      .preview-sidebar {
        position: static !important;
        margin-top: 32px;
      }
    }
    .preview-sticky-container {
      background: #ffffff;
      border: 1px solid var(--luxury-border);
      border-radius: 12px;
      padding: 16px;
      box-shadow: var(--luxury-shadow);
    }
    .preview-header-meta {
      margin-bottom: 20px;
    }
    .badge-live-dot {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #f1f0ea;
      padding: 4px 10px;
      border-radius: 12px;
      margin-bottom: 8px;
    }
    .live-dot {
      width: 6px;
      height: 6px;
      background: #48bb78;
      border-radius: 50%;
      animation: pulse 1.8s infinite;
    }
    .live-text {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: var(--luxury-primary);
    }
    .preview-subtitle-text {
      font-size: 13px;
      color: var(--luxury-muted);
      margin: 0;
      line-height: 1.4;
    }

    /* Browser Mockup Frame */
    .preview-browser-frame {
      border: 1px solid var(--luxury-border);
      border-radius: 16px;
      overflow: hidden;
      background: #ffffff;
      box-shadow: 0 2px 12px rgba(0,0,0,0.01);
      position: relative;
    }
    .browser-top-bar {
      display: flex;
      align-items: center;
      background: #f7f6f2;
      padding: 10px 16px;
      border-bottom: 1px solid var(--luxury-border);
      gap: 12px;
    }
    .browser-circles {
      display: flex;
      gap: 6px;
    }
    .browser-circles .circle {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #e2e8f0;
    }
    .browser-address {
      flex: 1;
      background: #ffffff;
      border: 1px solid rgba(0,0,0,0.04);
      border-radius: 6px;
      font-size: 11px;
      color: var(--luxury-muted);
      text-align: center;
      padding: 4px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .browser-reload {
      color: var(--luxury-muted);
      font-size: 12px;
      cursor: pointer;
    }

    /* Browser navigation tabs */
    .browser-preview-tabs {
      display: flex;
      background: #fafaf9;
      border-bottom: 1px solid var(--luxury-border);
      padding: 2px;
    }
    .preview-tab-btn {
      flex: 1;
      padding: 10px 4px;
      font-size: 11px;
      font-weight: 600;
      color: var(--luxury-muted);
      background: transparent;
      border: none;
      cursor: pointer;
      transition: all 0.2s;
      border-radius: 4px;
    }
    .preview-tab-btn.active {
      background: #ffffff;
      color: var(--luxury-primary);
      box-shadow: 0 2px 5px rgba(0,0,0,0.02);
    }

    /* Mock Canvas */
    .mock-store-canvas {
      height: 380px;
      overflow-y: auto;
      background: #ffffff;
      position: relative;
      display: flex;
      flex-direction: column;
      scrollbar-width: none;
    }
    .mock-store-canvas::-webkit-scrollbar {
      display: none;
    }

    /* Canvas Header */
    .mock-header-nav {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 14px 20px;
      border-bottom: 1px solid var(--luxury-border);
      background: #ffffff;
      position: sticky;
      top: 0;
      z-index: 5;
    }
    .mock-brand-logo {
      font-family: var(--luxury-font-display);
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.06em;
      white-space: nowrap;
    }
    .mock-nav-links {
      display: none; /* Hidden by default in sidebar browser mockup header to prevent wrapping */
    }
    .mock-nav-actions {
      white-space: nowrap;
      display: flex;
      align-items: center;
      gap: 14px;
      color: var(--luxury-primary);
    }
    .mock-nav-heart-wrapper {
      position: relative;
      cursor: pointer;
    }
    .mock-nav-badge-bubble {
      position: absolute;
      top: -5px;
      right: -7px;
      font-size: 9px;
      font-weight: bold;
      border-radius: 50%;
      min-width: 14px;
      height: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.1);
      transition: all 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }

    /* Content Area inside canvas */
    .preview-canvas-content {
      padding: 20px;
      flex: 1;
    }
    .mock-view-headline {
      font-family: var(--luxury-font-display);
      font-size: 16px;
      margin-bottom: 14px;
      text-align: center;
      color: var(--luxury-primary);
    }

    /* Grid Mockup */
    .mock-grid-layout {
      display: grid;
      grid-template-columns: 1fr 1fr;
      justify-content: center;
    }
    .mock-product-card {
      background: #ffffff;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .mock-card-img-container {
      position: relative;
      background: #f6f5f0;
      height: 120px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .mock-product-emoji {
      font-size: 32px;
    }
    .mock-heart-overlay-btn {
      position: absolute;
      width: 28px;
      height: 28px;
      background: #ffffff;
      border: 1px solid rgba(0,0,0,0.04);
      border-radius: 50%;
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
    }
    .mock-heart-overlay-btn:hover {
      transform: scale(1.1);
    }
    .mock-heart-overlay-btn.top-right { top: 8px; right: 8px; }
    .mock-heart-overlay-btn.top-left { top: 8px; left: 8px; }
    .mock-heart-overlay-btn.bottom-right { bottom: 8px; right: 8px; }
    .mock-heart-overlay-btn.bottom-left { bottom: 8px; left: 8px; }
    
    .mock-card-info {
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .mock-item-name {
      font-size: 12px;
      font-weight: 500;
      color: var(--luxury-primary);
    }
    .mock-item-price {
      font-size: 11px;
      color: var(--luxury-muted);
    }

    /* PDP Mockup */
    .mock-pdp-cols {
      display: grid;
      grid-template-columns: 1fr 1.2fr;
      gap: 16px;
    }
    .mock-pdp-img-col {
      background: #f6f5f0;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      height: 160px;
    }
    .mock-pdp-meta-col {
      display: flex;
      flex-direction: column;
      justify-content: center;
    }
    .mock-pdp-vendor {
      font-size: 9px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--luxury-muted);
      margin-bottom: 4px;
    }
    .mock-pdp-title {
      font-family: var(--luxury-font-display);
      font-size: 18px;
      font-weight: 500;
      margin: 0 0 6px 0;
      color: var(--luxury-primary);
    }
    .mock-pdp-price {
      font-size: 14px;
      font-weight: 600;
      color: var(--luxury-primary);
      margin-bottom: 12px;
    }
    .mock-pdp-sizes {
      display: flex;
      gap: 6px;
      margin-bottom: 16px;
    }
    .mock-pdp-sizes .size-badge {
      width: 24px;
      height: 24px;
      border: 1px solid var(--luxury-border);
      border-radius: 50%;
      font-size: 9px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      color: var(--luxury-muted);
    }
    .mock-pdp-sizes .size-badge.active {
      border-color: var(--luxury-primary);
      color: var(--luxury-primary);
      font-weight: bold;
    }
    .mock-pdp-actions {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .mock-pdp-atc-btn {
      width: 100%;
      padding: 10px;
      background: transparent;
      border: 1px solid var(--luxury-primary);
      color: var(--luxury-primary);
      border-radius: 6px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-weight: 600;
      cursor: pointer;
    }
    .mock-pdp-wish-btn {
      width: 100%;
      padding: 10px;
      border: none;
      border-radius: 6px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 1px 3px rgba(0,0,0,0.02);
      transition: opacity 0.2s;
    }
    .mock-pdp-wish-btn:hover {
      opacity: 0.9;
    }

    /* Wishlist Page Mockup */
    .mock-wishlist-page-wrapper {
      position: relative;
      min-height: 220px;
    }
    .mock-wishlist-page-title {
      font-family: var(--luxury-font-display);
      font-size: 20px;
      font-weight: 500;
      margin: 0 0 18px 0;
    }
    .mock-wishlist-empty-state {
      text-align: center;
      padding: 24px 0;
    }
    .mock-empty-text {
      font-size: 13px;
      margin-bottom: 14px;
    }
    .mock-empty-cta {
      padding: 8px 20px;
      border-radius: 6px;
      border: none;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }

    .mock-wishlist-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .mock-wishlist-card {
      border: 1px solid var(--luxury-border);
      border-radius: 8px;
      padding: 8px;
      position: relative;
      display: flex;
      flex-direction: column;
      background: #ffffff;
    }
    .mock-wishlist-remove {
      position: absolute;
      top: 6px;
      right: 6px;
      background: none;
      border: none;
      font-size: 10px;
      cursor: pointer;
      padding: 4px;
      line-height: 1;
      z-index: 2;
    }
    .mock-wishlist-img-box {
      background: #f6f5f0;
      height: 80px;
      border-radius: 6px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .mock-wishlist-emoji {
      font-size: 24px;
    }
    .mock-wishlist-details {
      margin-top: 8px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .mock-wishlist-name {
      font-size: 11px;
      font-weight: 600;
    }
    .mock-wishlist-price {
      font-size: 10px;
      color: var(--luxury-muted);
      margin-bottom: 6px;
    }
    .mock-wishlist-atc {
      padding: 6px;
      border: none;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 600;
      cursor: pointer;
      text-align: center;
      width: 100%;
    }

    /* Simulation Control Row & Interactive Toasts */
    .simulation-control-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 16px;
      flex-wrap: wrap;
    }
    .sim-helper-text {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--luxury-muted);
    }
    .sim-action-btn {
      padding: 6px 12px;
      font-size: 10px;
      background: #ffffff;
      border: 1px solid var(--luxury-border);
      border-radius: 6px;
      cursor: pointer;
      color: var(--luxury-primary);
      transition: all 0.2s;
    }
    .sim-action-btn:hover {
      background: #f1f0ea;
      border-color: var(--luxury-accent);
    }

    .preview-toast-widget {
      position: absolute;
      bottom: 16px;
      left: 50%;
      transform: translateX(-50%) translateY(40px);
      opacity: 0;
      padding: 8px 16px;
      border-radius: 8px;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03);
      font-size: 11px;
      font-weight: 600;
      display: flex;
      align-items: center;
      width: max-content;
      max-width: 80%;
      border: 1px solid rgba(0,0,0,0.04);
      transition: all 0.35s cubic-bezier(0.175, 0.885, 0.32, 1.275);
      z-index: 100;
      pointer-events: none;
    }
    .preview-toast-widget.active {
      transform: translateX(-50%) translateY(0);
      opacity: 1;
    }

    /* Bottom actions saving row */
    .bottom-actions-row {
      display: flex;
      gap: 12px;
      border-top: 1px solid var(--luxury-border);
      padding-top: 24px;
    }

    /* Animations */
    .animate-fade-in {
      animation: fadeIn 0.4s ease;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes pulse {
      0% { box-shadow: 0 0 0 0 rgba(72, 187, 120, 0.4); }
      70% { box-shadow: 0 0 0 6px rgba(72, 187, 120, 0); }
      100% { box-shadow: 0 0 0 0 rgba(72, 187, 120, 0); }
    }
  `}} />
);
const fieldProps = { label: PropTypes.string.isRequired, name: PropTypes.string.isRequired, value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]), onChange: PropTypes.func.isRequired };
PremiumIcon.propTypes = { name: PropTypes.string, size: PropTypes.number, style: PropTypes.object };
ColorField.propTypes = fieldProps;
TextField.propTypes = { ...fieldProps, type: PropTypes.string };
const optionProps = PropTypes.arrayOf(PropTypes.shape({ label: PropTypes.string.isRequired, value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired })).isRequired;
SelectField.propTypes = { ...fieldProps, options: optionProps };
SegmentedControlField.propTypes = { ...fieldProps, options: optionProps };
SliderField.propTypes = { ...fieldProps, min: PropTypes.number, max: PropTypes.number };
SwitchField.propTypes = { label: PropTypes.string.isRequired, description: PropTypes.string, name: PropTypes.string.isRequired, checked: PropTypes.bool, onChange: PropTypes.func.isRequired };
TagsField.propTypes = fieldProps;
