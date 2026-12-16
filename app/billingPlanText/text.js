import { STARTER_MONTHLY, PRO_MONTHLY, STARTER_ANNUAL, PRO_ANNUAL } from "./planNames";
import { PLAN_PRICES, TRIAL_DAYS } from "./planDetails";

const trialText = `${TRIAL_DAYS}-day free trial`;

export let planData = [
  {
    title: "Free",
    description: "Wishlists for stores getting started",
    price: "0",
    name: "Free",
    action: "Current Plan",
    url: "#",
    limit: "49 wishlist actions per month",
    features: [
      "Wishlist buttons on product and collection pages",
      "Guest wishlists, no account needed",
      "Wishlist in customer accounts",
      "Share wishlists and add saved items to cart",
      "Wishlist analytics"
    ]
  },
  {
    title: "Starter",
    description: "Bring shoppers back to what they saved",
    price: String(PLAN_PRICES[STARTER_MONTHLY]),
    annualPrice: String(PLAN_PRICES[STARTER_ANNUAL]),
    name: STARTER_MONTHLY,
    annualName: STARTER_ANNUAL,
    action: "Upgrade",
    url: "/app/pricing",
    limit: "1500 wishlist actions per month",
    badge: "Best Match",
    trialDays: trialText,
    // Only features every Starter store has today. Emails go out through the Brevo
    // account each store connects.
    features: [
      "Everything in Free",
      "Wishlist reminder emails",
      "Price drop, low stock and back in stock emails",
      "Emails from your own address, through your Brevo account",
      "Loyalty points and reward codes",
      "Klaviyo and Shopify Flow events"
    ]
  },
  {
    title: "Pro",
    description: "For stores with high wishlist volume",
    price: String(PLAN_PRICES[PRO_MONTHLY]),
    annualPrice: String(PLAN_PRICES[PRO_ANNUAL]),
    name: PRO_MONTHLY,
    annualName: PRO_ANNUAL,
    action: "Upgrade",
    url: "/app/pricing",
    limit: "Unlimited wishlist actions",
    trialDays: trialText,
    features: [
      "Everything in Starter",
      "No monthly wishlist limit",
      "Priority support"
    ]
  },
]