import { useLoaderData, useFetcher } from "react-router";
import { authenticate } from "../shopify.server";
import { planData } from "../billingPlanText/text";
import { getPlanDetails, getBillingReturnUrl } from "../billingPlanText/planDetails";
import { APP_SUBSCRIPTION_CREATE } from "../graphQl/mutations";
import { useState, useEffect, useRef } from "react";
import db from "../db.server";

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
        update: { planName: currentPlan, status: "ACTIVE" },
        create: { shop, planName: currentPlan, status: "ACTIVE" },
      });
    }

    // Read plan from DB (source of truth)
    let dbPlan = await db.plan.findUnique({ where: { shop } });
    if (!dbPlan) {
      dbPlan = await db.plan.create({
        data: { shop, planName: "Free", status: "ACTIVE" }
      });
    }

    // Calculate Limit Status
    let limitStatus = null;
    if (dbPlan) {
      const { checkPlanLimit } = await import("../utils/planLimit.server");
      limitStatus = await checkPlanLimit(shop);
    }

    return {
      currentPlan: dbPlan?.planName || "Free",
      hasPlan: !!dbPlan,
      shop,
      limitStatus,
    };
  } catch (e) {
    console.error("[Billing] Check failed:", e);
    let dbPlan = await db.plan.findUnique({ where: { shop } });
    if (!dbPlan) {
      dbPlan = await db.plan.create({
        data: { shop, planName: "Free", status: "ACTIVE" }
      });
    }
    let limitStatus = null;
    if (dbPlan) {
      const { checkPlanLimit } = await import("../utils/planLimit.server");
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
          isTest: true,
          prorate: true,
        });
      }
    } catch (e) {
      console.error("[Billing] Failed to cancel paid subscription during downgrade:", e);
    }

    await db.plan.upsert({
      where: { shop },
      update: { planName: "Free", status: "ACTIVE" },
      create: { shop, planName: "Free", status: "ACTIVE" },
    });
    console.log("[Billing] Free plan selected/downgraded for:", shop);
    const { redirect } = await import("react-router");
    return redirect("/app");
  }

  if (!planName) return null;

  // Build returnUrl: after merchant approves, they land on the app home page
  const returnUrl = getBillingReturnUrl(shop);
  console.log("[Billing] returnUrl:", returnUrl);

  const response = await admin.graphql(APP_SUBSCRIPTION_CREATE, {
    variables: {
      name: planName,
      returnUrl,
      test: true,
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
  const [isAnnual, setIsAnnual] = useState(false);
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
      {/* ── Plan Limit Warnings ── */}
      {limitStatus?.isExceeded && (
        <s-section>
          <s-banner
            heading="Wishlist Actions Paused"
            tone="warning"
          >
            {limitStatus.planName === "Free" ? (
              <s-text>
                You've reached the lifetime limit of <b>5</b> actions. Upgrade now to reactivate the wishlist on your storefront.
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

      {/* Monthly / Annual Toggle */}
      <s-section>
        <div style={{ display: 'flex', justifyContent: 'center', width: '100%', marginBottom: '20px' }}>
          <s-stack
            direction="inline"
            gap="tight"
            align="center"
            style={{ background: '#f4f4f4', padding: '4px', borderRadius: '8px' }}
          >
            <button
              onClick={() => setIsAnnual(false)}
              style={{
                padding: '8px 24px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: '600',
                background: !isAnnual ? '#303030' : 'transparent',
                color: !isAnnual ? 'white' : '#616161',
              }}
            >
              Monthly
            </button>
            <button
              onClick={() => setIsAnnual(true)}
              style={{
                padding: '8px 24px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: '600',
                background: isAnnual ? '#303030' : 'transparent',
                color: isAnnual ? 'white' : '#616161',
              }}
            >
              Annual{" "}
              <span style={{ marginLeft: '8px', background: '#e7f3ff', color: '#007ace', fontSize: '12px', padding: '2px 8px', borderRadius: '4px' }}>
                17% off
              </span>
            </button>
          </s-stack>
        </div>
      </s-section>

      {/* Plan Cards */}
      <s-section>
        <div style={{ width: '100%', overflowX: 'auto', overflowY: 'visible', padding: '10px 0 20px' }}>
          <s-stack direction="inline" gap="base" wrap="false" style={{ alignItems: 'stretch', width: '100%', overflow: 'visible' }}>
          {planData.map((plan, index) => {
            const planName = isAnnual ? (plan.annualName || plan.name) : plan.name;
            const isCurrent = currentPlan === planName;
            const displayPrice = isAnnual ? (plan.annualPrice || plan.price) : plan.price;
            const isFree = plan.title === "Free";

            return (
              <div key={index} style={{
                flex: "1 1 0",
                minWidth: "280px",
                display: 'flex',
                flexDirection: 'column',
                position: 'relative'
              }}>
                {/* Current Plan Badge Area (Fixed height to avoid clipping) */}
                <div style={{ height: '40px', display: 'flex', justifyContent: 'center', alignItems: 'flex-end', paddingBottom: '10px' }}>
                  {isCurrent && (
                    <div style={{
                      background: '#008060',
                      color: 'white',
                      padding: '4px 16px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 'bold',
                      textTransform: 'uppercase',
                      letterSpacing: '0.8px',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
                      zIndex: '2'
                    }}>
                      CURRENT PLAN
                    </div>
                  )}
                </div>

                <s-box
                  padding="base"
                  borderWidth="base"
                  borderRadius="base"
                  background="surface"
                  style={{
                    flex: "1",
                    display: 'flex',
                    flexDirection: 'column',
                    border: isCurrent ? '2px solid #008060' : plan.badge ? '2px solid #9c6ade' : '1px solid #e1e3e5',
                    paddingTop: '20px',
                  }}
                >
                <s-stack direction="block" gap="base" style={{ height: '100%' }}>

                  {/* Title + Badge */}
                  <s-stack direction="inline" align="center" gap="tight">
                    <s-heading variant="heading-lg">{plan.title}</s-heading>
                    {plan.badge && (
                      <span style={{ background: '#e7f3ff', color: '#007ace', padding: '4px 12px', borderRadius: '12px', fontSize: '12px', fontWeight: '600' }}>
                        {plan.badge}
                      </span>
                    )}
                  </s-stack>

                  {/* Description */}
                  <s-text color="subdued">{plan.description}</s-text>

                  {/* Price */}
                  <s-stack direction="inline" align="baseline" gap="tight">
                    <s-heading variant="heading-xl">${displayPrice}</s-heading>
                    <s-text color="subdued">USD / month</s-text>
                  </s-stack>

                  {/* Limit + Trial Badge */}
                  <s-stack direction="inline" gap="base" align="center">
                    <s-box background="subdued" padding="tight" borderRadius="base" style={{ padding: '4px 10px' }}>
                      <s-text variant="body-sm" weight="bold">{plan.limit}</s-text>
                    </s-box>
                    {plan.trialDays && (
                      <s-box padding="tight" borderRadius="base" style={{ background: '#f0fdf4', padding: '4px 10px', border: '1px solid #bbf7d0' }}>
                        <s-text variant="body-sm" weight="bold" style={{ color: '#15803d' }}>
                          {plan.trialDays}
                        </s-text>
                      </s-box>
                    )}
                  </s-stack>

                  {/* Features */}
                  <s-stack direction="block" gap="base" style={{ flexGrow: 1, marginTop: '24px' }}>
                    {!isFree && (
                      <s-text weight="bold" variant="body-sm" style={{ color: '#4b5563', marginBottom: '8px', display: 'block' }}>
                        Includes everything in {planData[index - 1]?.title}:
                      </s-text>
                    )}
                    {plan.features.map((feature, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '8px' }}>
                        <div style={{ 
                          color: plan.badge ? '#9c6ade' : '#000000', 
                          marginTop: '2px',
                          flexShrink: '0',
                          width: '18px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="20 6 9 17 4 12"></polyline>
                          </svg>
                        </div>
                        <s-text variant="body-sm" style={{ color: '#374151', lineHeight: '1.5' }}>{feature}</s-text>
                      </div>
                    ))}
                  </s-stack>

                  {/* Action Buttons */}
                  {isCurrent && !isFree ? (
                    // Active paid plan: show only Cancel option
                    <s-stack direction="block" gap="tight" style={{ marginTop: '24px' }}>
                      <s-button
                        variant="secondary"
                        tone="critical"
                        disabled={isCancelling}
                        onClick={handleCancel}
                        style={{ width: '100%', color: '#d82c0d', borderColor: '#d82c0d' }}
                      >
                        {isCancelling ? "Cancelling..." : "Cancel Plan"}
                      </s-button>
                    </s-stack>
                  ) : isFree ? (
                    // Free plan logic
                    <s-button
                      variant={isCurrent ? "secondary" : "primary"}
                      disabled={isCurrent || isPlanLoading("Free")}
                      onClick={!isCurrent ? handleSelectFree : undefined}
                      style={{ width: '100%', marginTop: '24px' }}
                    >
                      {isPlanLoading("Free") ? "Saving..." : isCurrent ? "Active Plan" : !hasPlan ? "Get Started Free" : "Downgrade to Free"}
                    </s-button>
                  ) : (
                    // Upgrade button for non-current paid plans
                    <s-button
                      variant="primary"
                      disabled={isPlanLoading(planName)}
                      onClick={() => handleUpgrade(planName)}
                      style={{ width: '100%', marginTop: '24px' }}
                    >
                      {isPlanLoading(planName) ? "Redirecting..." : "Upgrade"}
                    </s-button>
                  )}

                </s-stack>
              </s-box>
              </div>
            );
          })}
        </s-stack>
        </div>
      </s-section>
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