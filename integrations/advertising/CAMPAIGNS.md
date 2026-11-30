# Advertising campaign implementation

The first provider path is Meta paused publication at `/app/ad-campaigns`. This is
separate from the audience membership screen and existing link-attribution reports.
Separate controls now support explicit activation, pause, budget updates that leave
the campaign paused, and cached Meta spend/conversion/ROAS reports. Image upload/
library selection, optimization and campaign APIs for the other three providers
remain roadmap work. Campaign management and live provider verification remain incomplete.

Apply `20261130060000_meta_campaign_drafts`, regenerate Prisma Client and release
the backend. New AdCampaignDraft rows hold public creative configuration, the
selected account/audience/API version, operation key, publication status and known
Meta IDs. Tokens remain in the existing credential vault. A draft also creates
an ordinary Meta-labelled Campaign tracking link to the shop's wishlist. Its
attribution still requires consent and matching signed cart/order proof; it is
not platform-reported revenue or causal lift.

The store must be enabled through the exact-store rollout. Creating/publishing
requires `marketing.manage`, an eligible paid plan and the configured native Meta
OAuth connection. Page assets must have the provider permissions and ADVERTISE
rights required by Meta, with operator app review/business configuration completed.
Audience OAuth's `ads_management` check alone does not prove Page/creative access.
Configure and verify applicable Page permissions with Meta; the app does not
automatically assign business assets or add a new permission grant. Reconciliation
of an uncertain object is a read/attach recovery action and still requires the
marketing role. No operator credentials or new permissions were configured here.

The merchant supplies copy, an existing Page ID and account image hash, a target
country, average daily budget, campaign spending limit and explicit UTC schedule.
Start must be at least ten minutes ahead, with an end within 30 days. Rights,
customer-data terms and absence of a special advertising category must be confirmed.
Special-category campaigns are not supported by this form. Amounts use Meta's
published currency offsets without silent rounding; this differs from ISO minor
units for some currencies. The live account currency must match. Meta enforces
eligibility, budget minima and review. Its daily budget is an average, not a hard
daily invoice cap. The spending limit and scheduled end provide further controls.

Saving a local draft performs no Meta call. Publishing asks for paused confirmation
and creates campaign, ad set, image link creative and ad in order. Campaign/ad-set/
ad status is always PAUSED; no ACTIVE request exists in this publisher. Before each
create, it rechecks the stored connection, account currency/status, audience account
and image membership. Existing parent campaign must be paused. The final read checks
parent/child account ownership, links, creative ID and paused statuses before showing
the local paused result. Targeting requests only the selected existing audience,
adult country targeting and expansion/relaxation off. Actual eligibility and
targeting behavior still require provider verification; no live account was tested.

A shop lock and two-minute publication lease serialize attempts. The pending step
is committed before each provider write, and the returned ID is saved before the
next step. Known validation/permission rejections can retry missing steps. A timeout,
unreadable success response, failed local save or expired worker with an in-flight
step becomes uncertain. It cannot blindly repeat a create. The merchant must find
the operation-marked object in Meta and attach its ID; the app verifies exact name,
account, paused state and parent link before resuming. An uncertain step with no
matching object stays on hold for investigation. The provider and this database
cannot share an atomic transaction. No automatic cleanup deletes possibly reused
remote creatives or campaigns.

Shop erasure/uninstall captures stop-only jobs before deleting local drafts and
connections. These jobs retain the encrypted provider credential temporarily and
request PAUSED; they do not delete objects from the merchant's Meta account.
No customer contact data is stored in draft configuration. Avoid putting customer
personal data into ad copy. Credentials and provider error bodies never enter the
UI or audit log. HTTP infrastructure must omit Authorization headers, request
bodies and outbound proof queries from logs.

## Local lifecycle and reporting change (not released)

Apply `20261130070000_meta_campaign_controls` and regenerate Prisma Client before
releasing these controls. It adds draft control revisions, pending operations,
observed provider state, report snapshots and a separate MetaCampaignStop queue.

Activation requires the marketing role, eligible paid access, enabled store rollout,
a fresh revision and explicit spending confirmation. It rechecks account, currency,
audience, creative, budget, schedule, targeting and the expected child objects.
Children are enabled before the parent; the parent is enabled last. Failed or
uncertain activation attempts a compensating parent pause, but an unverified pause
requires operator review in Meta. The database and Meta cannot commit atomically.
Strict targeting checks may reject fields omitted by Meta; live compatibility has
not been established. Configured ACTIVE is distinct from actual ad delivery.

Budget changes require confirmation, pause the parent first, verify both amounts,
and leave it paused. Pause and report refresh remain available for existing drafts
when rollout or paid access is disabled. An in-flight operation is serialized;
use Meta directly when an immediate stop is needed. Connection replacement and
disconnect are blocked while campaign state may be active or uncertain.

Refresh makes provider reads only. Last-30-day reports preserve returned amounts,
dates, attribution windows and action types. Missing data is unknown rather than
zero; overlapping action types are not added. ROAS is neither profit ROI nor proof
of causal lift. Reports can be stale and provider behavior still needs verification.

The private campaign-stops task can run after uninstall or rollout rollback. It
performs only pause operations, requires three verified pauses a minute apart,
and removes retained credentials after success or a 48-hour deadline. At that
deadline, an unverified stop is flagged for operator review; this does not prove
delivery stopped. The scheduler, provider configuration and valid credentials must
remain available. A pending stop job prevents new activation.

Local checks: 682 tests passed, lint/type checking and production build passed.
The synthetic desktop/mobile browser journey exercised reporting, budget change
and pause, then stopped at the unchecked spending confirmation. Activation tests
used a fake provider only. No real activation, charge, release or migration was
performed during those checks. The user subsequently requested push and Shopify
release; observed release results are recorded separately in WORK_LOG.md.

Run `node --experimental-vm-modules tests/preview-meta-campaigns.mjs` and open
`http://localhost:4195/app/ad-campaigns` for the synthetic merchant journey. It
executes real route/service logic against fake Shopify authentication, in-memory
storage and a synthetic Meta transport. No real provider request or charge occurs.
Tests cover exact offsets, UTC validation, roles/plans, linked paused publication,
rejection/resumption, lost replies/saves, reconciliation, interrupted leases,
changed account/audience/image/status, asynchronous route errors and labelled UI.

Primary references:

- [Meta campaign creation](https://developers.facebook.com/docs/marketing-api/reference/adcampaigngroup/)
- [Meta ad-set fields and budget rules](https://developers.facebook.com/docs/graph-api/reference/ad-campaign/)
- [Meta creative creation](https://developers.facebook.com/docs/marketing-api/reference/adcreative/)
- [Meta ad creation and paused testing](https://developers.facebook.com/docs/marketing-api/reference/ad-group)
- [Meta currency offsets](https://developers.facebook.com/documentation/ads-commerce/marketing-api/currencies)
- [Targeting automation fields in Meta's SDK](https://github.com/facebook/facebook-python-business-sdk/blob/main/facebook_business/adobjects/targetingautomation.py)
- [Targeting relaxation fields in Meta's SDK](https://github.com/facebook/facebook-python-business-sdk/blob/main/facebook_business/adobjects/targetingrelaxation.py)
- [Page advertising rights](https://developers.facebook.com/docs/graph-api/reference/page/ads_posts/)
- [Daily-budget behavior](https://en-gb.facebook.com/business/m/small-business/am-advertiser-success-center/ad-creation/budget-and-schedule)
