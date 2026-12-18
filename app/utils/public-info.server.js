// Only explicitly public business details may reach these pages. Never return env itself.
export function publicInfo(environment = process.env) {
  const clean = key => String(environment[key] || "").trim().slice(0, 500);
  const email = clean("APP_SUPPORT_EMAIL");
  return {
    businessName: clean("APP_BUSINESS_NAME") || "AnotherDev",
    businessAddress: clean("APP_BUSINESS_ADDRESS"),
    supportEmail: /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) && !/[\r\n]/.test(email) ? email : "",
    supportUrl: "https://anotherdev.in/support",
  };
}
