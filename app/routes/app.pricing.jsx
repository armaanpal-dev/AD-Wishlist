import { checkPlanLimit } from "../utils/planLimit.server";
import { planSelectionPageUrl, syncShopPlan } from "../utils/app-pricing.server";
import { useLoaderData, useFetcher } from "react-router";
import { authenticate } from "../shopify.server";
import { planData } from "../billingPlanText/text";
import { ANNUAL_DISCOUNT_PERCENT } from "../billingPlanText/planDetails";
import { useState, useEffect } from "react";
import { ensurePlanRecord } from "../utils/plan-record.server";
import { canRole } from "../utils/roles";
import styles from "../styles/pricing.css?url";

export const links = () => [
  { rel: "stylesheet", href: styles },
];

// ─── Loader: read the store's plan from Shopify App Pricing + sync to DB ────────
export const loader = async ({ request }) => {
  const { admin, session, access } = await authenticate.admin(request);
  const shop = session.shop;

  // Refresh a new or changed plan when pricing is opened. Home also checks on
  // return from Shopify's welcome link. If Shopify's answer is unknown (not
  // configured, throttled, network error), keep the saved plan rather than downgrade.
  let subscriptionVerified = true;
  try {
    await syncShopPlan({ admin, shop });
  } catch (e) {
    subscriptionVerified = false;
    console.error("[Billing] Subscription check failed:", e);
  }

  await ensurePlanRecord(shop);
  const limitStatus = await checkPlanLimit(shop);

  return {
    subscriptionVerified,
    currentPlan: limitStatus.planName,
    canManageBilling: !access?.configured || canRole(access.role, "billing.manage"),
    shop,
    limitStatus,
  };
};

// ─── Action: open Shopify's plan selection page ───────────────────────────────
// Upgrades, downgrades and cancellations all happen on the Shopify-hosted page; the
// app never creates or cancels charges itself.
export const action = async ({ request }) => {
  const { admin, session, redirect } = await authenticate.admin(request);
  let url;
  try {
    url = await planSelectionPageUrl({ admin, shop: session.shop });
  } catch (e) {
    console.error("[Billing] Plan selection page unavailable:", e);
    return { error: "Plan changes are not available yet. Please try again later." };
  }
  return redirect(url, { target: "_top" });
};

// ─── Component ───────────────────────────────────────────────────────────────
export default function Pricing() {
  const { currentPlan, limitStatus, subscriptionVerified, canManageBilling } = useLoaderData();
  const planFetcher = useFetcher();

  // Pre-select Annual tab if current active plan is an Annual plan
  const isAnnualPlanActive = planData.some(plan => plan.annualName && plan.annualName === currentPlan);
  const [isAnnual, setIsAnnual] = useState(isAnnualPlanActive);
  const [loadingPlan, setLoadingPlan] = useState(null);

  // Every plan change (upgrade, downgrade, cancel) happens on Shopify's plan page.
  // The action answers with a redirect that App Bridge follows outside the app frame.
  const openPlanPage = (planName) => {
    setLoadingPlan(planName);
    planFetcher.submit({ intent: "choose_plan" }, { method: "POST" });
  };

  useEffect(() => {
    if (planFetcher.state === "idle") setLoadingPlan(null);
  }, [planFetcher.state]);

  // isPlanLoading: only true for the specific plan card that was clicked
  const isPlanLoading = (planName) => loadingPlan === planName && planFetcher.state !== "idle";

  return (
    <s-page heading="Pricing Plans">
      {subscriptionVerified === false && <s-section><s-banner tone="warning" heading="Showing your saved plan">Shopify could not confirm your latest subscription. Reload this page to retry. Your saved access has been kept.</s-banner></s-section>}
      {!canManageBilling && <s-section><s-banner tone="info" heading="View plans">Ask an app owner or admin to change your store&apos;s plan.</s-banner></s-section>}
      {planFetcher.data?.error && (
        <s-section>
          <s-banner heading="Could not open the plan page" tone="critical">
            <s-text>{planFetcher.data.error}</s-text>
          </s-banner>
        </s-section>
      )}

      {/* ── VIP Store Access Banner ── */}
      {limitStatus?.isVip && (
        <s-section>
          <s-banner
            heading="🌟 VIP Partner Store — Unlimited Full Access Active"
            tone="success"
          >
            <s-text>
              This store has been granted complimentary <b>VIP Full Access</b>. All premium features, advanced engagement tools, and unlimited wishlist actions are unlocked with no billing required.
            </s-text>
          </s-banner>
        </s-section>
      )}

      {/* ── Plan Limit Warnings ── */}
      {limitStatus?.isExceeded && (
        <s-section>
          <s-banner
            heading="Wishlist Actions Paused"
            tone="warning"
          >
            {limitStatus.planName === "Free" ? (
              <s-text>
                You&#39;ve used this month&#39;s Free plan limit of <b>{limitStatus.limit}</b> wishlist actions. Upgrade now to reactivate the wishlist on your storefront, or saving resumes on <b>{new Date(limitStatus.resetDate).toLocaleDateString()}</b>.
              </s-text>
            ) : (
              <s-text>
                Your monthly limit of <b>{limitStatus.limit}</b> actions has been reached.
                Upgrade to a higher plan or wait until <b>{new Date(limitStatus.resetDate).toLocaleDateString()}</b> for automatic renewal.
              </s-text>
            )}

            <s-button
              slot="secondary-actions"
              variant="secondary"
              onClick={() => window.scrollTo({ top: 500, behavior: 'smooth' })}
            >
              View Plans
            </s-button>
          </s-banner>
        </s-section>
      )}

      <div className="pricing-page-container">
        <div className="pricing-header">
          <h1 className="pricing-title">Find the Perfect Plan</h1>
          <p className="pricing-subtitle">
            Scale your store with our high-converting wishlist platform. Choose a plan that grows with your business.
          </p>
          <p>Choose, change or cancel your plan securely on Shopify. Final plan selection and billing frequency are confirmed there.</p>
        </div>

        {/* Monthly / Annual Toggle */}
        <div className="toggle-wrapper">
          <div className="custom-toggle-container">
            <button
              onClick={() => setIsAnnual(false)}
              className={`toggle-btn ${!isAnnual ? 'active' : ''}`}
            >
              Monthly
            </button>
            <button
              onClick={() => setIsAnnual(true)}
              className={`toggle-btn ${isAnnual ? 'active' : ''}`}
            >
              Annual
              <span className="discount-badge">{ANNUAL_DISCOUNT_PERCENT}% OFF</span>
            </button>
          </div>
        </div>
        {isAnnual && <p className="pricing-subtitle">Annual prices are rounded to the nearest whole dollar.</p>}

        {/* Plan Cards Grid */}
        <div className="pricing-scroll-wrapper">
          <div className="pricing-grid">
            {planData.map((plan, index) => {
              const planName = isAnnual ? (plan.annualName || plan.name) : plan.name;
              const isCurrent = currentPlan === planName;
              const displayPrice = isAnnual ? (plan.annualPrice || plan.price) : plan.price;
              const isFree = plan.title === "Free";
              const isPro = plan.title === "Pro";
              const cardBadge = plan.badge || (isPro ? "Popular / Elite" : null);

              return (
                <div
                  key={index}
                  className={`luxury-card ${isCurrent ? 'current-active' : ''} ${isPro ? 'featured-card' : ''}`}
                >
                  {/* Current Plan Badge Area */}
                  {isCurrent && (
                    <div className="card-status-badge">
                      Current Plan
                    </div>
                  )}

                  <div className="card-header-section">
                    <div className="card-title-row">
                      <h2 className="card-title">{plan.title}</h2>
                      {cardBadge && (
                        <span className={`card-premium-badge ${isPro ? 'pro-badge' : ''}`}>
                          {cardBadge}
                        </span>
                      )}
                    </div>
                    <p className="card-desc">{plan.description}</p>
                  </div>

                  {/* Price */}
                  <div className="price-section">
                    <span className="price-symbol">$</span>
                    <span className="price-amount">{displayPrice}</span>
                    <span className="price-period">/ {isAnnual && !isFree ? 'year' : 'month'}</span>
                  </div>

                  {/* Limit + Trial Info */}
                  <div className="info-pills-row">
                    <div className="info-pill">{plan.limit}</div>
                    {plan.trialDays && (
                      <div className="info-pill trial">{plan.trialDays}</div>
                    )}
                  </div>

                  {/* Features */}
                  <div className="features-container">
                    {!isFree && (
                      <p className="features-intro">
                        Everything in {planData[index - 1]?.title} plus:
                      </p>
                    )}
                    {plan.features.map((feature, i) => (
                      <div key={i} className="feature-item">
                        <div className="feature-icon-wrapper">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="20 6 9 17 4 12"></polyline>
                          </svg>
                        </div>
                        <span className="feature-text">{feature}</span>
                      </div>
                    ))}
                  </div>

                  {/* Action Buttons: all open Shopify's plan page */}
                  <div className="card-action-btn-wrapper">
                    {isCurrent && isFree ? (
                      <button disabled className="luxury-btn btn-active">
                        Active Plan
                      </button>
                    ) : (
                      <button
                        disabled={!canManageBilling || planFetcher.state !== "idle"}
                        onClick={() => openPlanPage(planName)}
                        className={`luxury-btn ${isCurrent ? 'btn-secondary' : isFree ? 'btn-secondary' : isPro ? 'btn-premium-pro' : 'btn-primary'}`}
                      >
                        {isPlanLoading(planName) ? "Opening..." : isCurrent ? "Change or Cancel Plan" : isFree ? "Switch to Free" : "Choose Plan"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

    </s-page>
  );
}
