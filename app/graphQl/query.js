export const GET_WISHLIST_PAGE = `
  query PageShow($id: ID!) {
    page(id: $id) {
      id
      title
      handle
    }
  }
`;
export const GET_VARIANT_DETAILS = `
  query getVariantDetails($id: ID!) {
    productVariant(id: $id) {
      id
      title
      price
      image {
        url
      }
      product {
        title
        featuredImage {
          url
        }
      }
    }
  }
`;

export const GET_CUSTOMER_EMAIL = `
  query getCustomer($id: ID!) {
    customer(id: $id) {
      email
    }
  }
`;

export const GET_ACTIVE_SUBSCRIPTIONS = `#graphql
  query GetActiveSubscriptions {
    currentAppInstallation {
      activeSubscriptions {
        id
        name
        status
        test
        trialDays
        currentPeriodEnd
      }
    }
  }
`;

export const GET_MAIN_THEME = `#graphql
  query {
    themes(first: 10, roles: MAIN) {
      edges {
        node {
          name
          id
          role
        }
      }
    }
  }
`;

export const GET_CUSTOMERS = `#graphql
  query getCustomers($first: Int, $last: Int, $after: String, $before: String) {
    customers(first: $first, last: $last, after: $after, before: $before) {
      edges {
        cursor
        node {
          id
          firstName
          lastName
          defaultEmailAddress {
            emailAddress
          }
          defaultPhoneNumber {
            phoneNumber
          }
          createdAt
          updatedAt
        }
      }
      pageInfo {
        startCursor
        endCursor
        hasPreviousPage
        hasNextPage
      }
    }
  }
`;

export const GET_CUSTOMERS_BY_IDS = `#graphql
  query getCustomersByIds($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Customer {
        id
        firstName
        lastName
        defaultEmailAddress {
          emailAddress
        }
        defaultPhoneNumber {
          phoneNumber
        }
        createdAt
        updatedAt
      }
    }
  }
`;

export const SEARCH_CUSTOMERS = `#graphql
  query searchCustomers($first: Int, $last: Int, $after: String, $before: String, $query: String!) {
    customers(first: $first, last: $last, after: $after, before: $before, query: $query) {
      edges {
        cursor
        node {
          id
          firstName
          lastName
          defaultEmailAddress {
            emailAddress
          }
          defaultPhoneNumber {
            phoneNumber
          }
          createdAt
          updatedAt
        }
      }
      pageInfo {
        startCursor
        endCursor
        hasPreviousPage
        hasNextPage
      }
    }
  }
`;
