import { checkPlanLimit } from "../utils/planLimit.server";
import { isTestBilling } from "../utils/billing.server";
import { useLoaderData, useFetcher } from "react-router";
import { authenticate } from "../shopify.server";
import { planData } from "../billingPlanText/text";
import { getPlanDetails, getBillingReturnUrl, TRIAL_DAYS } from "../billingPlanText/planDetails";
import { APP_SUBSCRIPTION_CREATE } from "../graphQl/mutations";
import { useState, useEffect, useRef } from "react";
import db from "../db.server";
import styles from "../styles/pricing.css?url";

export const links = () => [
  { rel: "stylesheet", href: styles },
];

// ─── Loader: check current active subscription + sync to DB ───────────────────
export const loader = async ({ request }) => {
  const { billing, session } = await authenticate.admin(request);
  const shop = session.shop;

  try {
    const billingCheck = await billing.check();
    const activeSubscription = billingCheck.appSubscriptions[0];
    const currentPlan = activeSubscription ? activeSubscription.name : null;

    // If a paid subscription is active, sync it to DB
    if (currentPlan) {
      await db.plan.upsert({
        where: { shop },
        update: { planName: currentPlan, status: "ACTIVE", subscriptionId: activeSubscription.id, currentPeriodEnd: activeSubscription.currentPeriodEnd ? new Date(activeSubscription.currentPeriodEnd) : null },
        create: { shop, planName: currentPlan, status: "ACTIVE", subscriptionId: activeSubscription.id, currentPeriodEnd: activeSubscription.currentPeriodEnd ? new Date(activeSubscription.currentPeriodEnd) : null },
      });
    }

  if (!activeSubscription) {
    await db.plan.updateMany({ where: { shop, planName: { notIn: ["Free", "Custom Free"] } }, data: { planName: "Free", status: "ACTIVE", subscriptionId: null, currentPeriodEnd: null } });
  }
    // Read plan from DB (source of truth)
    let dbPlan = await db.plan.findUnique({ where: { shop } });
    if (!dbPlan) {
      dbPlan = await db.plan.upsert({
        where: { shop },
        update: {},
        create: { shop, planName: "Free", status: "ACTIVE" }
      });
    }

    // Calculate Limit Status
    let limitStatus = null;
    if (dbPlan) {
      limitStatus = await checkPlanLimit(shop);
    }

    return {
      currentPlan: limitStatus?.isVip ? limitStatus.planName : (dbPlan?.planName || "Free"),
      hasPlan: true,
      shop,
      limitStatus,
    };
  } catch (e) {
    console.error("[Billing] Check failed:", e);
    let dbPlan = await db.plan.findUnique({ where: { shop } });
    if (!dbPlan) {
      dbPlan = await db.plan.upsert({
        where: { shop },
        update: {},
        create: { shop, planName: "Free", status: "ACTIVE" }
      });
    }
    let limitStatus = null;
    if (dbPlan) {
      limitStatus = await checkPlanLimit(shop);
    }
    return { currentPlan: dbPlan?.planName || "Free", hasPlan: !!dbPlan, shop, limitStatus };
  }
};

// ─── Action: handle Free plan selection OR paid billing ────────────────────────
export const action = async ({ request }) => {
  const { admin, session, billing } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("intent");
  const planName = formData.get("plan");
  const shop = session.shop;

  // Handle Free plan selection — cancel active paid plan if exists, save to DB and redirect to analytics
  if (intent === "select_free") {
    try {
      const billingCheck = await billing.check();
      const activeSubscription = billingCheck.appSubscriptions[0];
      if (activeSubscription) {
        console.log("[Billing] Downgrading: Cancelling active paid subscription:", activeSubscription.id);
        await billing.cancel({
          subscriptionId: activeSubscription.id,
          isTest: isTestBilling(),
          prorate: true,
        });
      }
    } catch (e) {
      console.error("[Billing] Failed to cancel paid subscription during downgrade:", e);
      return { error: "Unable to cancel your subscription. Your plan has not changed." };
    }

    await db.plan.upsert({
      where: { shop },
      update: { planName: "Free", status: "ACTIVE", subscriptionId: null, currentPeriodEnd: null },
      create: { shop, planName: "Free", status: "ACTIVE" },
    });
    console.log("[Billing] Free plan selected/downgraded for:", shop);
    const { redirect } = await import("react-router");
    return redirect("/app");
  }

  if (!planName) return null;

  // Build returnUrl: after merchant approves, they land on the app home page
  // eslint-disable-next-line no-undef
  const returnUrl = getBillingReturnUrl(shop, process.env.SHOPIFY_API_KEY);
  console.log("[Billing] returnUrl:", returnUrl);

  const response = await admin.graphql(APP_SUBSCRIPTION_CREATE, {
    variables: {
      name: planName,
      returnUrl,
      test: isTestBilling(),
      trialDays: TRIAL_DAYS,
      lineItems: [
        { plan: { appRecurringPricingDetails: getPlanDetails(planName) } },
      ],
    },
  });

  const { data } = await response.json();
  const { confirmationUrl, userErrors } = data.appSubscriptionCreate;

  console.log("[Billing] confirmationUrl:", confirmationUrl);

  if (userErrors?.length > 0) {
    console.error("[Billing] userErrors:", userErrors);
    return { error: userErrors[0].message };
  }

  return { confirmationUrl };
};

// ─── Component ───────────────────────────────────────────────────────────────
export default function Pricing() {
  const { currentPlan, hasPlan, limitStatus } = useLoaderData();
  const upgradeFetcher = useFetcher();
  const cancelFetcher = useFetcher();

  // Pre-select Annual tab if current active plan is an Annual plan
  const isAnnualPlanActive = planData.some(plan => plan.annualName && plan.annualName === currentPlan);
  const [isAnnual, setIsAnnual] = useState(isAnnualPlanActive);
  const [loadingPlan, setLoadingPlan] = useState(null);
  const cancelModalRef = useRef(null); // ref for the cancel confirmation modal

  const handleUpgrade = (planName) => {
    setLoadingPlan(planName);
    upgradeFetcher.submit({ plan: planName }, { method: "POST" });
  };

  const handleSelectFree = () => {
    setLoadingPlan("Free");
    upgradeFetcher.submit({ intent: "select_free" }, { method: "POST" });
  };

  // Open the cancel confirmation modal instead of window.confirm()
  const handleCancel = () => {
    cancelModalRef.current?.showOverlay();
  };

  // Called when user confirms cancellation inside the modal
  const confirmCancel = () => {
    cancelModalRef.current?.hideOverlay();
    cancelFetcher.submit({}, { method: "POST", action: "/app/cancel" });
  };

  // Redirect top-level window to Shopify confirmation page
  useEffect(() => {
    if (upgradeFetcher.data?.confirmationUrl) {
      window.top.location.href = upgradeFetcher.data.confirmationUrl;
    }
    if (upgradeFetcher.data?.error) {
      console.error("[Billing] Error:", upgradeFetcher.data.error);
    }
    // Reset loading plan when fetcher is done
    if (upgradeFetcher.state === "idle") {
      setLoadingPlan(null);
    }
  }, [upgradeFetcher.data, upgradeFetcher.state]);

  // isPlanLoading: only true for the specific plan card that was clicked
  const isPlanLoading = (planName) => loadingPlan === planName && upgradeFetcher.state !== "idle";
  const isCancelling = cancelFetcher.state !== "idle";

  return (
    <s-page heading="Pricing Plans">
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
              <span className="discount-badge">17% OFF</span>
            </button>
          </div>
        </div>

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

                  {/* Action Buttons */}
                  <div className="card-action-btn-wrapper">
                    {isCurrent && !isFree ? (
                      <button
                        disabled={isCancelling}
                        onClick={handleCancel}
                        className="luxury-btn btn-destructive"
                      >
                        {isCancelling ? "Cancelling..." : "Cancel Plan"}
                      </button>
                    ) : isFree ? (
                      <button
                        disabled={isCurrent || isPlanLoading("Free")}
                        onClick={!isCurrent ? handleSelectFree : undefined}
                        className={`luxury-btn ${isCurrent ? 'btn-active' : 'btn-secondary'}`}
                      >
                        {isPlanLoading("Free") ? "Saving..." : isCurrent ? "Active Plan" : !hasPlan ? "Get Started Free" : "Downgrade to Free"}
                      </button>
                    ) : (
                      <button
                        disabled={isPlanLoading(planName)}
                        onClick={() => handleUpgrade(planName)}
                        className={`luxury-btn ${isPro ? 'btn-premium-pro' : 'btn-primary'}`}
                      >
                        {isPlanLoading(planName) ? "Redirecting..." : "Upgrade"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Cancel Subscription Confirmation Modal ── */}
      <s-modal
        ref={cancelModalRef}
        id="cancel-subscription-modal"
        heading="Cancel your subscription?"
        accessibilityLabel="Cancel subscription confirmation"
      >
        <s-stack direction="block" gap="base">
          <s-text>
            Are you sure you want to cancel <s-text weight="bold">{currentPlan}</s-text>?
          </s-text>
          <s-text color="subdued">
            You will immediately lose access to all paid features. Your plan will be downgraded to the Free tier.
            This action cannot be undone.
          </s-text>
        </s-stack>

        {/* Confirm cancel — destructive primary action */}
        <s-button
          slot="primary-action"
          variant="primary"
          tone="critical"
          disabled={isCancelling}
          onClick={confirmCancel}
        >
          {isCancelling ? "Cancelling..." : "Cancel Subscription"}
        </s-button>

        {/* Dismiss — secondary action */}
        <s-button
          slot="secondary-actions"
          variant="secondary"
          onClick={() => cancelModalRef.current?.hideOverlay()}
        >
          Keep Plan
        </s-button>
      </s-modal>
    </s-page>
  );
}
