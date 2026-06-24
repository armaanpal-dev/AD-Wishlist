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

export const GET_SHOP_BRAND = `#graphql
  query {
    shop {
      brand {
        logo {
          image {
            url
          }
        }
        socialLinks {
          facebook
          twitter
          instagram
          pinterest
        }
      }
    }
  }
`;
