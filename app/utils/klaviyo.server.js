// app/utils/klaviyo.server.js

/**
 * Sends a tracking event to Klaviyo using the V3 API.
 * @param {string} privateKey - Klaviyo Private API Key
 * @param {string} email - Customer email address
 * @param {string} eventName - Name of the event (e.g., 'Wishlist Price Drop')
 * @param {object} properties - Additional event properties
 */
export async function trackKlaviyoEvent(privateKey, email, eventName, properties, uniqueId) {
  if (!privateKey || !email) {
    console.warn("Klaviyo: Missing Private Key or Email. Skipping event.");
    return false;
  }

  const payload = {
    data: {
      type: "event",
      attributes: {
        ...(uniqueId ? { unique_id: uniqueId } : {}),
        properties: {
          ...properties,
          source: 'Shopify Wishlist App'
        },
        metric: {
          data: {
            type: "metric",
            attributes: {
              name: eventName
            }
          }
        },
        profile: {
          data: {
            type: "profile",
            attributes: {
              email: email
            }
          }
        }
      }
    }
  };

  try {
    const response = await fetch("https://a.klaviyo.com/api/events/", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Authorization": `Klaviyo-API-Key ${privateKey}`,
        "revision": "2024-02-15",
        "Content-Type": "application/vnd.api+json",
        "Accept": "application/vnd.api+json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error(`Klaviyo API Error: ${response.status}`, JSON.stringify(errorData, null, 2));
      return false;
    }

    return true;
  } catch (error) {
    console.error("Klaviyo Fetch Error:", error);
    return false;
  }
}
