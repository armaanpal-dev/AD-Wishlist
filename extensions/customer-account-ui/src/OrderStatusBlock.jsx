import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useEffect, useState} from 'preact/hooks';
import {LoyaltyBlock} from './LoyaltyBlock.jsx';

export default async () => {
  render(<Extension />, document.body);
};

function Extension() {
  const [data, setData] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);

  // Must match application_url in shopify.app.toml (UI extensions cannot read server env vars).
  const APP_URL = 'https://adwishlistapp.anotherdev.in';

  useEffect(() => {
    async function fetchCustomData() {
      try {
        setLoading(true);
        setErrorMessage('');

        const token = await shopify.sessionToken.get();

        const response = await fetch(`${APP_URL}/api/customer/profile/wishlist`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          throw new Error(`Request failed: ${response.status}`);
        }

        const json = await response.json();
        setData(json);
      } catch (error) {
        console.error(error);
        setErrorMessage('We could not load your wishlist. Please try again.');
      } finally {
        setLoading(false);
      }
    }

    fetchCustomData();
  }, [refresh]);

  const formatImageUrl = (url) => {
    if (!url) {
      return 'https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-image_600x.png';
    }
    if (url.startsWith('http')) return url;
    if (url.startsWith('//')) return 'https:' + url;

    const cleanUrl = url.startsWith('/') ? url.slice(1) : url;
    const shopDomain = data?.shop || 'cdn.shopify.com';
    return `https://${shopDomain}/cdn/shop/${cleanUrl}`;
  };

  return (
    <s-stack direction="block" gap="base">
      <s-heading>From Your Wishlist</s-heading>
      <s-divider />

      {loading && <s-text>Loading your wishlist...</s-text>}

      {errorMessage && (
        <s-banner tone="critical">
          {errorMessage}
          <s-button onClick={() => setRefresh(value => value + 1)} disabled={loading}>Try again</s-button>
        </s-banner>
      )}

      {data?.isExceeded && <s-banner>Your store has reached its wishlist save limit. Your existing saved items are still available.</s-banner>}

      {data && (
        <s-stack direction="inline" gap="base">
          {data.items?.length > 0 ? (
            data.items.map((item) => {
              const isAvailable = item.variantItem?.available !== false;
              return (
                <s-box 
                  key={item.id} 
                  padding="base" 
                  background="base" 
                  border-width="base" 
                  border-radius="base"
                >
                  <s-stack direction="block" gap="base" inline-alignment="center">
                    <s-image 
                      src={formatImageUrl(item.variantItem?.product_image)} 
                      aspect-ratio="1" 
                      border-radius="base"
                    />
                    <s-text line-clamp="1">
                      {item.variantItem?.product_title}
                    </s-text>
                    {(item.variantItem?.variant_title || item.variantItem?.title) !== 'Default Title' && <s-text>{item.variantItem?.variant_title || item.variantItem?.title}</s-text>}
                    <s-text tone="neutral">
                      {data.currency && Number.isFinite(item.variantItem?.price)
                        ? `Saved price: ${new Intl.NumberFormat(undefined, { style: 'currency', currency: data.currency }).format(item.variantItem.price / 100)}`
                        : 'View current price in store'}
                    </s-text>
                    <s-button 
                      variant="secondary" 
                      disabled={!isAvailable}
                      href={isAvailable ? `https://${data.shop}/cart/${item.variantId}:1` : undefined}
                      target="_blank"
                    >
                     {isAvailable ? 'Add to cart' : 'Sold out'}
                    </s-button>
                  </s-stack>
                </s-box>
              );
            })
          ) : (
            <s-text tone="neutral">Your wishlist is empty.</s-text>
          )}
        </s-stack>
      )}
      {data?.shop && <s-button href={`https://${data.shop}/pages/wishlist`} target="_blank">View and manage wishlist</s-button>}
      <LoyaltyBlock />
    </s-stack>
  );
}
