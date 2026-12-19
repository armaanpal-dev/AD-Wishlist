import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useEffect, useState} from 'preact/hooks';

// Loyalty points block for the customer account Orders page. Shows the signed-in
// customer's points, progress to the next reward, unused codes and a redeem button.
// Hidden when the store's program is off. The customer comes from the session token.
export default async () => {
  render(<LoyaltyBlock />, document.body);
};

// Must match application_url in shopify.app.toml (UI extensions cannot read server env vars).
const APP_URL = 'https://adwishlistapp.anotherdev.in';

/** @param {string} key @param {Record<string, string | number>} [values] */
const t = (key, values) => String(shopify.i18n.translate(key, values));

async function request(method, body) {
  const token = await shopify.sessionToken.get();
  return fetch(`${APP_URL}/api/customer/loyalty`, {method, headers: {Authorization: `Bearer ${token}`, ...(body ? {'Content-Type': 'application/json'} : {})}, ...(body ? {body: JSON.stringify(body)} : {})});
}

export function LoyaltyBlock() {
  const [state, setState] = useState(/** @type {any} */ (null));
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [redeemPoints, setRedeemPoints] = useState('');
  const [deleting, setDeleting] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setFailed(false);
        const response = await request('GET');
        if (!response.ok) throw new Error(`Request failed: ${response.status}`);
        const json = await response.json();
        if (!cancelled) {
          setState(json);
          setRedeemPoints(String(Math.floor(Number(json.balance?.available) || 0)));
        }
      } catch (error) {
        console.error(error);
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  async function redeem() {
    setBusy(true);
    setMessage('');
    try {
      const response = await request('POST', {points: Number(redeemPoints)});
      const json = await response.json().catch(() => ({}));
      setMessage(json.error || t('loyalty.redeemed'));
    } catch (error) {
      console.error(error);
      setMessage(t('loyalty.error'));
    } finally {
      setBusy(false);
      setRefresh((value) => value + 1);
    }
  }

  async function deleteReward(code) {
    setBusy(true);
    setDeleting(code);
    setMessage('');
    try {
      const response = await request('POST', {intent: 'delete', code});
      const json = await response.json().catch(() => ({}));
      setMessage(json.error || t('loyalty.deleted', {points: count(json.points)}));
    } catch (error) {
      console.error(error);
      setMessage(t('loyalty.error'));
    } finally {
      setBusy(false);
      setDeleting('');
      setRefresh((value) => value + 1);
    }
  }

  if (failed) {
    return (
      <s-banner tone="critical">
        {t('loyalty.loadError')}
        <s-button onClick={() => setRefresh((value) => value + 1)}>{t('loyalty.tryAgain')}</s-button>
      </s-banner>
    );
  }
  if (!state) return <s-text>{t('loyalty.loading')}</s-text>;
  if (!state.enabled) return null;

  const money = (/** @type {number} */ value) => shopify.i18n.formatCurrency(value, {currency: state.currency});
  const count = (/** @type {number} */ value) => shopify.i18n.formatNumber(value);
  const day = (/** @type {string} */ value) => shopify.i18n.formatDate(new Date(value), {dateStyle: 'medium'});
  const available = Math.max(0, Number(state.balance?.available) || 0);
  const pending = Math.max(0, Number(state.balance?.pending) || 0);
  const needed = Math.max(0, state.rewardPoints - available);
  const reward = money(state.rewardValue);
  const selectedPoints = Number(redeemPoints);
  const selectedReward = money(selectedPoints * state.rewardValue / state.rewardPoints);
  const redeemError = selectedPoints > available
    ? t('loyalty.tooManyPoints', {points: count(available)})
    : selectedPoints > 0 && selectedPoints < state.rewardPoints
      ? t('loyalty.minimumPoints', {points: count(state.rewardPoints)})
      : '';

  return (
    <s-stack direction="block" gap="base">
      <s-heading>{t('loyalty.title')}</s-heading>
      <s-divider />
      <s-text type="strong">{t('loyalty.balance', {points: count(available)})}</s-text>
      {pending > 0 && <s-text color="subdued">{t('loyalty.pending', {points: count(pending)})}</s-text>}
      <s-progress value={Math.min(available, state.rewardPoints)} max={state.rewardPoints} accessibilityLabel={t('loyalty.progressLabel')} />
      <s-text>
        {needed > 0
          ? t('loyalty.progress', {points: count(needed), reward})
          : t('loyalty.ready', {points: count(state.rewardPoints), reward})}
      </s-text>
      {state.pointsExpireOn && available > 0 && <s-text color="subdued">{t('loyalty.expiresOn', {date: day(state.pointsExpireOn)})}</s-text>}
      {needed === 0 && state.canRedeem && (
        <>
          <s-number-field label={t('loyalty.pointsToRedeem')} value={redeemPoints} min={state.rewardPoints} max={available} step={1} controls="stepper" inputMode="numeric" onChange={(event) => setRedeemPoints(/** @type {HTMLInputElement} */ (event.currentTarget).value)} />
          {redeemError && <s-text tone="critical">{redeemError}</s-text>}
          <s-button variant="primary" loading={busy} disabled={!Number.isSafeInteger(selectedPoints) || selectedPoints < state.rewardPoints || selectedPoints > available} onClick={redeem}>
            {t('loyalty.redeem', {reward: selectedReward, points: count(selectedPoints)})}
          </s-button>
        </>
      )}
      {message && <s-banner>{message}</s-banner>}
      {(state.rewards || []).length > 0 && (
        <s-grid gridTemplateColumns="@container (inline-size > 520px) 1fr 1fr, 1fr" gap="base">
          {(state.rewards || []).map((/** @type {any} */ item) => (
            <s-box key={item.code} border="base" borderRadius="large" padding="base" background="subdued">
              <s-stack direction="block" gap="small-200">
                <s-heading>{t('loyalty.codeValue', {reward: money(item.value)})}</s-heading>
                <s-text type="strong">{item.code}</s-text>
                <s-text color="subdued">{t('loyalty.useBy', {date: day(item.expiresAt)})}</s-text>
                <s-stack direction="inline" gap="small-200">
                  <s-button variant="primary" disabled={busy} commandFor={`loyalty-code-${item.code}`}>{t('loyalty.copy')}</s-button>
                  <s-clipboard-item id={`loyalty-code-${item.code}`} text={item.code} />
                  <s-button variant="secondary" tone="critical" loading={deleting === item.code} disabled={busy && deleting !== item.code} accessibilityLabel={t('loyalty.deleteCode', {code: item.code})} onClick={() => deleteReward(item.code)}>{t('loyalty.delete')}</s-button>
                </s-stack>
              </s-stack>
            </s-box>
          ))}
        </s-grid>
      )}
      <s-text color="subdued">
        {t('loyalty.earn', {points: count(state.pointsPerUnit), amount: money(1), rewardPoints: count(state.rewardPoints), reward})}
      </s-text>
      {state.rewardsUrl && (
        <s-link href={state.rewardsUrl} target="_blank">
          {t('loyalty.learnMore')}
        </s-link>
      )}
    </s-stack>
  );
}
