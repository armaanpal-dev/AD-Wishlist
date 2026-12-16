import { unsafeCss } from "./custom-css.js";
const FORMAT = "ad-wishlist-settings";
const VERSION = 1;

const settingBooleans = ["priceDropAlerts", "restockAlerts", "shopifyFlowEnabled", "recoveryEnabled", "guestRecoveryEnabled", "recoveryOfferEnabled"];
const settingIntegers = ["recoveryOfferPercent", "recoveryOfferLifetimeHours", "recoveryOfferDailyCap"];
// The same limits as the Recovery offers page and the database check.
const integerRanges = { recoveryOfferPercent: [1, 30], recoveryOfferLifetimeHours: [1, 72], recoveryOfferDailyCap: [1, 100] };
const settingStrings = ["recoveryProvider", "emailSenderName", "emailLogoUrl",
  ...["Facebook", "Instagram", "Twitter", "Pinterest", "Youtube"].map(name => `emailSocial${name}`),
  ...[1, 2, 3, 4].flatMap(number => [`headerNav${number}Label`, `headerNav${number}Url`]),
  ...[1, 2, 3].flatMap(number => [`footerNav${number}Label`, `footerNav${number}Url`])];

const customizationBooleans = ["showToast", "hidePriceGuest", "floatingLauncher", "wishlistDrawer", "stickyMobile", "recommendationsEnabled", "guestCaptureEnabled"];
const customizationIntegers = ["productCardGridDesktop", "productCardGridGap", "productCardGridMobile", "productCardGridTablet", "productCardBorderRadius", "wishlistPageCardMaxWidth", "wishlistPageTitleFontSize", "wishlistPageTitleFontWeight", "wishlistPageTextFontSize", "wishlistPageTextFontWeight", "pdpBtnFontSize", "pdpBtnFontWeight", "cardIconSize", "productCardBorderWidth", "shareBtnOffsetX", "shareBtnOffsetY", "headerCountOffsetX", "headerCountOffsetY"];
const customizationStrings = ["cardIconColor", "cardIconPosition", "headerIconColor", "headerCountBgColor", "headerCountTextColor", "pdpBtnLabel", "pdpBtnAddedLabel", "pdpBtnBgColor", "pdpBtnTextColor", "pdpBtnIconColor", "wishlistPageTitle", "wishlistPageTitleAlignment", "wishlistPageFont", "wishlistPageBtnLabel", "wishlistPageAddedBtnLabel", "wishlistPageBtnBgColor", "wishlistPageAddedBtnBgColor", "wishlistPageBtnTextColor", "wishlistPageRemoveIconColor", "shareBtnBgColor", "shareBtnIconColor", "wishlistPageImageRatio", "wishlistPageImageFit", "productCardBorderColor", "wishlistPageCardBgColor", "wishlistPageCardTextColor", "wishlistPageBgColor", "shareDialogBgColor", "shareDialogTextColor", "shareDialogButtonBgColor", "shareDialogButtonTextColor", "cardIconBgColor", "cardIconInactiveColor", "productCardBorderStyle", "storeType", "wishlistPageTitleAlignment", "emptyWishlistText", "emptyWishlistTextColor", "shopNowBtnBgColor", "shopNowBtnText", "shopNowBtnTextColor", "shopNowBtnUrl", "shareBtnPosition", "shareIconStyle", "fixedShareIconColor", "toastBgColor", "toastRemovedText", "toastSavedText", "toastTextColor", "customCss"];

const definitions = {
  settings: {
    booleans: settingBooleans,
    integers: settingIntegers,
    strings: settingStrings,
  },
  customization: {
    booleans: customizationBooleans,
    integers: customizationIntegers,
    strings: customizationStrings,
  },
};

const urlFields = new Set(["emailLogoUrl", "shopNowBtnUrl", ...settingStrings.filter(key => /(?:Nav\d+Url)$/.test(key)), ...settingStrings.filter(key => /^emailSocial/.test(key))]);
const colors = /(?:Color)$/;
const enums = {
  recoveryProvider: new Set(["shopify", "brevo", "klaviyo", "mailchimp", "omnisend", "twilio", "push"]),
  wishlistPageTitleAlignment: new Set(["left", "center", "right"]),
  wishlistPageImageRatio: new Set(["square", "portrait", "landscape"]),
  wishlistPageImageFit: new Set(["contain", "cover"]),
  productCardBorderStyle: new Set(["solid", "dashed", "dotted", "none"]),
  storeType: new Set(["retail", "wholesale"]),
  shareBtnPosition: new Set(["bottom-right", "bottom-left", "top-right", "top-left"]),
  shareIconStyle: new Set(["nodes", "arrow_up"]),
  cardIconPosition: new Set(["top-right", "top-left", "bottom-right", "bottom-left"]),
  wishlistPageFont: new Set(["inherit", "Georgia, serif", "Inter, sans-serif", "Outfit, sans-serif", "Arial, sans-serif", "Helvetica, sans-serif", "Courier New, monospace"]),
};

function pick(row, group) {
  const definition = definitions[group];
  const values = {};
  for (const key of [...definition.booleans, ...definition.integers, ...definition.strings]) {
    if (row && row[key] !== undefined && row[key] !== null) values[key] = row[key];
  }
  return values;
}

export function buildSettingsExport({ settings, customization, exportedAt = new Date() }) {
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt: exportedAt.toISOString(),
    settings: pick(settings, "settings"),
    customization: pick(customization, "customization"),
  };
}

function safeUrl(value) {
  if (value === "" || value.startsWith("/") && !value.startsWith("//") || value.startsWith("#")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:";
  } catch {
    return false;
  }
}

function hasUnsupportedControlChars(value) {
  return [...value].some(character => {
    const code = character.charCodeAt(0);
    return code < 9 || code === 11 || code === 12 || code > 13 && code < 32;
  });
}

function validateGroup(value, group) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`The ${group} section must be an object.`);
  const definition = definitions[group];
  const allowed = new Set([...definition.booleans, ...definition.integers, ...definition.strings]);
  const result = {};
  for (const [key, fieldValue] of Object.entries(value)) {
    if (!allowed.has(key)) throw new Error(`The ${group}.${key} field is not supported. Secret credentials and customer data cannot be imported.`);
    if (definition.booleans.includes(key)) {
      if (typeof fieldValue !== "boolean") throw new Error(`${group}.${key} must be true or false.`);
      result[key] = fieldValue;
      continue;
    }
    if (definition.integers.includes(key)) {
      if (!Number.isSafeInteger(fieldValue) || fieldValue < -10000 || fieldValue > 10000) throw new Error(`${group}.${key} must be a whole number within the supported range.`);
      const range = integerRanges[key];
      if (range && (fieldValue < range[0] || fieldValue > range[1])) throw new Error(`${group}.${key} must be between ${range[0]} and ${range[1]}.`);
      result[key] = fieldValue;
      continue;
    }
    const maxLength = key === "customCss" ? 20000 : 2048;
    if (typeof fieldValue !== "string" || fieldValue.length > maxLength || hasUnsupportedControlChars(fieldValue)) throw new Error(`${group}.${key} must be text within ${maxLength} characters.`);
    if (colors.test(key) && !/^#[0-9a-f]{6}$/i.test(fieldValue)) throw new Error(`${group}.${key} must be a six-digit hex color.`);
    if (urlFields.has(key) && !safeUrl(fieldValue)) throw new Error(`${group}.${key} must be a safe https, http, mailto or store-relative URL.`);
    if (enums[key] && !enums[key].has(fieldValue)) throw new Error(`${group}.${key} has an unsupported option.`);
    if (key === "customCss" && unsafeCss(fieldValue)) throw new Error("customization.customCss contains a disallowed CSS construct.");
    result[key] = fieldValue;
  }
  return result;
}

export function parseSettingsImport(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || value.format !== FORMAT || value.version !== VERSION) {
    throw new Error("Choose an AD Wishlist settings file exported by this app (version 1).");
  }
  const allowedTopLevel = new Set(["format", "version", "exportedAt", "settings", "customization"]);
  if (Object.keys(value).some(key => !allowedTopLevel.has(key))) throw new Error("This file contains unsupported top-level fields.");
  if (!value.settings || !value.customization) throw new Error("The file must include both settings and storefront appearance sections.");
  const settings = validateGroup(value.settings, "settings");
  const customization = validateGroup(value.customization, "customization");
  if (!Object.keys(settings).length && !Object.keys(customization).length) throw new Error("The settings file contains no values to import.");
  return { settings, customization };
}

export async function importSettings({ db, shop, value }) {
  const imported = parseSettingsImport(value);
  try { await db.$transaction(async tx => {
    if (Object.keys(imported.settings).length) {
      await tx.settings.upsert({ where: { shop }, create: { shop, ...imported.settings }, update: imported.settings });
    }
    if (Object.keys(imported.customization).length) {
      await tx.customization.upsert({ where: { shop }, create: { shop, ...imported.customization }, update: imported.customization });
    }
  }); } catch (error) {
    // A database message can quote the store's saved row, so it is never shown.
    console.error("Settings import failed", error?.code || error?.name || "Error");
    throw new Error("The settings could not be imported, and nothing was changed. Please try again.");
  }
  return { settingsFields: Object.keys(imported.settings).length, customizationFields: Object.keys(imported.customization).length };
}
