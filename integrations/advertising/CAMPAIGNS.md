# Advertising campaign implementation

The first provider path is Meta paused publication at `/app/ad-campaigns`. This is
separate from the audience membership screen and existing link-attribution reports.
Activation, live budget changes, image upload/library selection, platform spend/
conversion reports, optimization and campaign APIs for the other three providers
remain roadmap work. This milestone does not declare campaign management complete.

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

Shop erasure/uninstall removes local drafts through existing privacy handling.
It does not remove objects from the merchant's Meta account. This publisher creates
them paused; any later manual changes in Meta remain outside this app's guarantee.
No customer contact data is stored in draft configuration. Avoid putting customer
personal data into ad copy. Credentials and provider error bodies never enter the
UI or audit log. HTTP infrastructure must omit Authorization headers, request
bodies and outbound proof queries from logs.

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
