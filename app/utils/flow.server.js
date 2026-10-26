// app/utils/flow.server.js

/**
 * Triggers a Shopify Flow event using the Admin GraphQL API.
 * 
 * @param {object} admin - The authenticated Shopify admin object
 * @param {string} handle - The handle of the flow trigger (e.g., 'wishlist-price-drop')
 * @param {object} payload - The data payload matching the fields in the extension TOML
 */
export async function triggerShopifyFlowEvent(admin, handle, payload) {
  if (!admin || !handle) {
    console.warn("Shopify Flow: Missing admin object or handle. Skipping event.");
    return false;
  }

  const FLOW_TRIGGER_MUTATION = `
    mutation flowTriggerReceive($handle: String!, $payload: JSON!) {
      flowTriggerReceive(handle: $handle, payload: $payload) {
        userErrors {
          field
          message
        }
      }
    }
  `;

  try {
    const response = await admin.graphql(FLOW_TRIGGER_MUTATION, {
      variables: {
        handle: handle,
        payload: payload,
      },
    });

    const json = await response.json();

    if (!json.data?.flowTriggerReceive) return false;

    if (json.data?.flowTriggerReceive?.userErrors?.length > 0) {
      console.error("Shopify Flow API User Errors:", json.data.flowTriggerReceive.userErrors);
      return false;
    }

    if (json.errors) {
      console.error("Shopify Flow API GraphQL Errors:", json.errors);
      return false;
    }

    return true;
  } catch (error) {
    console.error("Shopify Flow Fetch Error:", error);
    return false;
  }
}
