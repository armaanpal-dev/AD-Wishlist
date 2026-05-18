import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useEffect, useState} from 'preact/hooks';

export default async () => {
  render(<Extension />, document.body);
};

function Extension() {
  const [data, setData] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const APP_URL = 'https://identification-permit-discount-smoke.trycloudflare.com';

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
        const message = error instanceof Error ? error.message : 'Unknown error';
        console.error(error);
        setErrorMessage(message);
      } finally {
        setLoading(false);
      }
    }

    fetchCustomData();
  }, []);

  if (data && data.isExceeded) return null;

  return (
    <s-stack direction="block" gap="base">
      <s-heading>From Your Wishlist</s-heading>
      <s-divider />

      {loading && <s-text>Loading your wishlist...</s-text>}

      {errorMessage && (
        <s-banner tone="critical">
          Failed to load data: {errorMessage}
        </s-banner>
      )}

      {data && (
        <s-stack direction="inline" gap="base">
          {data.items?.length > 0 ? (
            data.items.map((item) => (
              <s-box 
                key={item.id} 
                padding="base" 
                background="base" 
                border-width="base" 
                border-radius="base"
              >
                <s-stack direction="block" gap="base" inline-alignment="center">
                  <s-image 
                    src={item.variantItem?.product_image || ''} 
                    aspect-ratio="1" 
                    border-radius="base"
                  />
                  <s-text line-clamp="1">
                    {item.variantItem?.product_title}
                  </s-text>
                  <s-text tone="neutral">
                    ${(item.variantItem?.price / 100).toFixed(2)}
                  </s-text>
                  <s-button 
                    variant="secondary" 
                    onClick={() => window.open(`https://${data.shop}/cart/${item.variantId}:1`, '_blank')}
                  >
                   Add to cart
                  </s-button>
                </s-stack>
              </s-box>
            ))
          ) : (
            <s-text tone="neutral">Your wishlist is empty.</s-text>
          )}
        </s-stack>
      )}
    </s-stack>
  );
}
