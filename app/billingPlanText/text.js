import { STARTER_MONTHLY, PRO_MONTHLY, STARTER_ANNUAL, PRO_ANNUAL } from "./planNames";

export let planData = [
  {
    title: "Free",
    description: "Basic features for small stores",
    price: "0",
    name: "Free",
    action: "Current Plan",
    url: "#",
    limit: "500 lifetime wishlist actions",
    features: [
      "Wishlist on Product Page, Collections & Cart",
      "Wishlist in Customer Accounts",
      "Share Wishlist via Social Media"
    ]
  },
  {
    title: "Starter",
    description: "Personalized re-engagement tools",
    price: "15",
    annualPrice: "150",
    name: STARTER_MONTHLY,
    annualName: STARTER_ANNUAL,
    action: "Upgrade",
    url: "/app/pricing",
    limit: "1500 wishlist actions per month",
    badge: "Best Match",
    trialDays: "7-day free trial",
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
    price: "39",
    annualPrice: "390",
    name: PRO_MONTHLY,
    annualName: PRO_ANNUAL,
    action: "Upgrade",
    url: "/app/pricing",
    limit: "Unlimited wishlist actions",
    trialDays: "7-day free trial",
    features: [
      "Highly configurable wishlist",
      "Advanced engagement tools",
      "Priority Support"
    ]
  },
]