// Merchant CSS is added to every storefront page, so it may style but never load anything.
export const MAX_CUSTOM_CSS = 20000;
export const CUSTOM_CSS_ERROR = "Custom CSS is limited to 20,000 characters and cannot use @import, url(), expression(), or style tags.";
export const unsafeCss = css => /@import|url\s*\(|expression\s*\(|<\/?style\b/i.test(css);
export const customCssError = css => css.length > MAX_CUSTOM_CSS || unsafeCss(css) ? CUSTOM_CSS_ERROR : null;
