import { GET_CUSTOMERS_BY_IDS } from "../graphQl/query.js";
import { customerIdsByEmail } from "./customer-transfer.server";
import { validEmail } from "./email.server";

const CREATE_CUSTOMER = `#graphql
  mutation CreateListCustomer($input: CustomerInput!) {
    customerCreate(input: $input) {
      customer { id firstName lastName defaultEmailAddress { emailAddress marketingState } }
      userErrors { field message }
    }
  }`;

const clean = value => String(value || "").replace(/\s+/g, " ").trim().slice(0, 100);
const summary = node => ({ id: String(node.id).split("/").pop(), name: `${node.firstName || ""} ${node.lastName || ""}`.trim() || "Unnamed customer",
  email: node.defaultEmailAddress?.emailAddress || "", subscribed: node.defaultEmailAddress?.marketingState === "SUBSCRIBED" });

// Customers of this store among the given IDs. The Admin API only ever answers for the current store.
export async function existingCustomers(admin, ids) {
  const found = [];
  for (let start = 0; start < ids.length; start += 100) {
    const json = await (await admin.graphql(GET_CUSTOMERS_BY_IDS, { variables: { ids: ids.slice(start, start + 100).map(id => `gid://shopify/Customer/${id}`) } })).json();
    if (json.errors?.length || !Array.isArray(json.data?.nodes)) throw new Error("Customer lookup unavailable");
    found.push(...json.data.nodes.filter(node => node?.id).map(summary));
  }
  return found;
}

// Creates a customer in Shopify, or returns the one who already has this email. An existing
// customer is never changed, so their own email choice always stands.
export async function createCustomer(admin, { firstName, lastName, email, subscribed }) {
  const address = String(email || "").trim().toLowerCase();
  if (!validEmail(address)) return { error: "Enter a valid email address." };
  try {
    const known = (await customerIdsByEmail(admin, [address])).get(address);
    const [existing] = known ? await existingCustomers(admin, [known]) : [];
    if (existing) return { customer: existing, existing: true };
    const input = { email: address, firstName: clean(firstName), lastName: clean(lastName),
      ...(subscribed ? { emailMarketingConsent: { marketingState: "SUBSCRIBED", marketingOptInLevel: "SINGLE_OPT_IN" } } : {}) };
    const json = await (await admin.graphql(CREATE_CUSTOMER, { variables: { input } })).json();
    const result = json.data?.customerCreate;
    if (result?.userErrors?.length) return { error: `Shopify could not create this customer: ${result.userErrors[0].message}` };
    if (json.errors?.length || !result?.customer?.id) throw new Error("Customer not created");
    return { customer: summary(result.customer), existing: false };
  } catch (error) {
    // Never log the customer's details.
    console.error("Customer creation failed", error?.name || "Error");
    return { error: "Shopify could not create the customer. Try again." };
  }
}
