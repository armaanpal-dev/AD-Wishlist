// Positive list: adding another provider credential to Settings must never
// automatically expose it in an admin loader/action or email template editor.
const fields = ["shop", "klaviyoPublicId", "priceDropAlerts", "restockAlerts", "shopifyFlowEnabled", "emailLogoUrl",
  ...["Facebook", "Instagram", "Twitter", "Pinterest", "Youtube"].map(name => `emailSocial${name}`),
  ...[1, 2, 3, 4].flatMap(number => [`headerNav${number}Label`, `headerNav${number}Url`]),
  ...[1, 2, 3].flatMap(number => [`footerNav${number}Label`, `footerNav${number}Url`])];
export function browserSettings(settings) {
  return { ...Object.fromEntries(fields.filter(field => Object.hasOwn(settings || {}, field)).map(field => [field, settings[field]])), klaviyoConnected: Boolean(settings?.klaviyoPrivateKey) };
}
