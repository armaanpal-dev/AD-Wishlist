import { STARTER_MONTHLY, PRO_MONTHLY, STARTER_ANNUAL, PRO_ANNUAL } from "./planNames";
import { PLAN_PRICES, TRIAL_DAYS } from "./planDetails";

const trialText = `${TRIAL_DAYS}-day free trial`;

export let planData = [
  {
    title: "Free",
    description: "Basic features for small stores",
    price: "0",
    name: "Free",
    action: "Current Plan",
    url: "#",
    limit: "49 wishlist actions per month",
    features: [
      "Wishlist on Product Page, Collections & Cart",
      "Wishlist in Customer Accounts",
      "Share Wishlist via Social Media"
    ]
  },
  {
    title: "Starter",
    description: "Personalized re-engagement tools",
    price: String(PLAN_PRICES[STARTER_MONTHLY]),
    annualPrice: String(PLAN_PRICES[STARTER_ANNUAL]),
    name: STARTER_MONTHLY,
    annualName: STARTER_ANNUAL,
    action: "Upgrade",
    url: "/app/pricing",
    limit: "1500 wishlist actions per month",
    badge: "Best Match",
    trialDays: trialText,
    features: [
      "Automated Wishlist Reminders",
      "Price Drops & Low Stock Alerts",
      "Back in Stock Notifications",
      "Klaviyo Integration"
    ]
  },
  {
    title: "Pro",
    description: "Fully featured for maximum engagement",
    price: String(PLAN_PRICES[PRO_MONTHLY]),
    annualPrice: String(PLAN_PRICES[PRO_ANNUAL]),
    name: PRO_MONTHLY,
    annualName: PRO_ANNUAL,
    action: "Upgrade",
    url: "/app/pricing",
    limit: "Unlimited wishlist actions",
    trialDays: trialText,
    features: [
      "Highly configurable wishlist",
      "Advanced engagement tools",
      "Priority Support"
    ]
  },
]