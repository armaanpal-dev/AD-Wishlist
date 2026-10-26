import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { useLoaderData, useNavigate, useSubmit, useNavigation } from "react-router";
import { useState, useEffect } from "react";
import styles from "../styles/analytics.css?url";
import { GET_CUSTOMERS, GET_CUSTOMERS_BY_IDS, SEARCH_CUSTOMERS } from "../graphQl/query";
import db from "../db.server";

export const links = () => [{ rel: "stylesheet", href: styles }];

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

  const url = new URL(request.url);
  const cursor = url.searchParams.get("cursor");
  const direction = url.searchParams.get("direction");
  const search = url.searchParams.get("search")?.trim();

  // 1. Fetch wishlists from DB that have a customerId and their items & analytics
  const wishlists = await db.wishlist.findMany({
    where: { 
      shop: shop,
      customerId: { not: null }
    },
    include: {
      items: true,
      analytics: {
        where: { eventType: 'PURCHASE' }
      }
    }
  });

  // Fetch real-time variant prices from Shopify to bypass localized saved prices
  const variantIds = new Set();
  wishlists.forEach(wl => {
    wl.items.forEach(item => {
      if (item.variantId) variantIds.add(`gid://shopify/ProductVariant/${item.variantId}`);
    });
  });

  const variantPrices = {};
  if (variantIds.size > 0) {
    const idsArray = Array.from(variantIds);
    for (let i = 0; i < idsArray.length; i += 100) {
      const chunk = idsArray.slice(i, i + 100);
      try {
        const response = await admin.graphql(`
          query getVariantPrices($ids: [ID!]!) {
            nodes(ids: $ids) {
              ... on ProductVariant {
                id
                price
              }
            }
          }
        `, { variables: { ids: chunk } });
        const json = await response.json();
        if (json.data?.nodes) {
          json.data.nodes.forEach(node => {
            if (node && node.id) {
              const rawId = node.id.split('/').pop();
              variantPrices[rawId] = node.price;
            }
          });
        }
      } catch (err) {
        console.error("Failed to fetch real variant prices:", err);
      }
    }
  }

  // 2. Aggregate data by customerId from DB
  const dbCustomerStats = {};
  let totalWishlists = 0;
  let purchasedFromWishlist = 0;

  wishlists.forEach(wl => {
    totalWishlists += wl.items.length;
    purchasedFromWishlist += wl.analytics.length;

    // Ensure we only use the raw numeric ID, as Shopify might return full GIDs in the DB
    const rawCustomerId = String(wl.customerId).replace("gid://shopify/Customer/", "");

    if (!dbCustomerStats[rawCustomerId]) {
      dbCustomerStats[rawCustomerId] = {
        wishlistCount: 0,
        purchased: 0,
        items: [],
        purchases: []
      };
    }
    dbCustomerStats[rawCustomerId].wishlistCount += wl.items.length;
    dbCustomerStats[rawCustomerId].purchased += wl.analytics.length;
    dbCustomerStats[rawCustomerId].items.push(...wl.items.map(item => ({
      ...item,
      realPrice: variantPrices[item.variantId] || null
    })));
    wl.analytics.forEach(analytic => {
       const matchedItem = wl.items.find(i => i.variantId === analytic.variantId);
       dbCustomerStats[rawCustomerId].purchases.push({
          ...analytic,
          variantItem: matchedItem ? matchedItem.variantItem : null,
          realPrice: variantPrices[analytic.variantId] || null
       });
    });
  });

  // 3. Fetch customers from Shopify Admin
  let shopifyCustomers = [];
  let pageInfo = { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null };
  const isCountSearch = search && !isNaN(Number(search));
  let graphqlErrors = null;

  let shopCurrency = 'USD';
  try {
    const shopResponse = await admin.graphql(`
      query {
        shop {
          currencyCode
        }
      }
    `);
    const shopJson = await shopResponse.json();
    if (shopJson.data?.shop?.currencyCode) {
      shopCurrency = shopJson.data.shop.currencyCode;
    }
  } catch (e) {
    console.error("Error fetching shop currency", e);
  }

  try {
    if (isCountSearch) {
      // Number Search: check local DB counts, then fetch specific IDs
      const searchNum = Number(search);
      const matchingIds = Object.keys(dbCustomerStats).filter(
        id => dbCustomerStats[id].wishlistCount === searchNum || dbCustomerStats[id].purchased === searchNum
      );

      if (matchingIds.length > 0) {
        // Fetch up to 50 matching customers
        const idsToFetch = matchingIds.slice(0, 50).map(id => `gid://shopify/Customer/${id}`);
        const response = await admin.graphql(GET_CUSTOMERS_BY_IDS, { variables: { ids: idsToFetch } });
        const json = await response.json();
        console.log("GraphQL Response for GET_CUSTOMERS_BY_IDS:", json);
        
        if (json.data && json.data.nodes) {
          shopifyCustomers = json.data.nodes.map(node => {
            if (!node) return null;
            const rawId = node.id.split('/').pop();
            return {
              id: rawId,
              name: `${node.firstName || ''} ${node.lastName || ''}`.trim() || 'Unknown Customer',
              email: node.defaultEmailAddress?.emailAddress || 'No email',
              wishlistCount: 0,
              purchased: 0
            };
          }).filter(Boolean);
        }
      }
    } else {
      // Normal Query / Empty: Pass to standard Shopify GET_CUSTOMERS or SEARCH_CUSTOMERS
      const variables = {};
      
      if (direction === "prev" && cursor) {
        variables.last = 10;
        variables.before = cursor;
      } else if (direction === "next" && cursor) {
        variables.first = 10;
        variables.after = cursor;
      } else {
        variables.first = 10; // Default first page
      }

      let response;
      if (search) {
        variables.query = search;
        response = await admin.graphql(SEARCH_CUSTOMERS, { variables });
      } else {
        response = await admin.graphql(GET_CUSTOMERS, { variables });
      }

      const json = await response.json();
      
      if (json.errors) {
        console.error("GraphQL Errors:", json.errors);
        graphqlErrors = json.errors;
      }
      
      if (json.data && json.data.customers) {
        pageInfo = json.data.customers.pageInfo;
        shopifyCustomers = json.data.customers.edges.map(edge => {
          const node = edge.node;
          const rawId = node.id.split('/').pop();
          return {
            id: rawId,
            name: `${node.firstName || ''} ${node.lastName || ''}`.trim() || 'Unknown Customer',
            email: node.defaultEmailAddress?.emailAddress || 'No email',
            wishlistCount: 0,
            purchased: 0
          };
        });
      }
    }
  } catch (e) {
    console.error("Error fetching customers from Shopify API", e);
    graphqlErrors = [{ message: e.message }];
  }

  const finalCustomers = shopifyCustomers.map(customer => {
    const stats = dbCustomerStats[customer.id];
    if (stats) {
      return {
        ...customer,
        wishlistCount: stats.wishlistCount,
        purchased: stats.purchased,
        items: stats.items,
        purchases: stats.purchases || []
      };
    }
    return customer;
  });

  finalCustomers.sort((a, b) => b.wishlistCount - a.wishlistCount);

  return ({
    totalWishlists,
    purchasedFromWishlist,
    customers: finalCustomers,
    pageInfo,
    searchQuery: search || "",
    shopCurrency,
    debug: {
      dbCustomerStats,
      graphqlErrors,
      isCountSearch
    }
  });
};

export default function CustomersGrowth() { 
  const {
    totalWishlists,
    purchasedFromWishlist,
    customers,
    pageInfo,
    searchQuery,
    shopCurrency,
    debug
  } = useLoaderData();

  console.log("Loaded Customers Data:", { totalWishlists, purchasedFromWishlist, customers, pageInfo, searchQuery, debug });
  
  const navigate = useNavigate();
  const submit = useSubmit();
  const navigation = useNavigation();
  const isSearching = navigation.state === "loading" || navigation.state === "submitting";
  const [searchValue, setSearchValue] = useState(searchQuery);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalPage, setModalPage] = useState(1);
  const [activeTab, setActiveTab] = useState('wishlist');

  const closeModal = () => {
    setIsModalOpen(false);
    setSelectedCustomer(null);
    setModalPage(1);
  };

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (searchValue !== searchQuery) {
        submit({ search: searchValue });
      }
    }, 500);
    return () => clearTimeout(timeoutId);
  }, [searchValue, submit, searchQuery]);

  const handleNext = () => {
    if (pageInfo.hasNextPage) {
      navigate(`?cursor=${pageInfo.endCursor}&direction=next${searchQuery ? `&search=${searchQuery}` : ''}`);
    }
  };

  const handlePrev = () => {
    if (pageInfo.hasPreviousPage) {
      navigate(`?cursor=${pageInfo.startCursor}&direction=prev${searchQuery ? `&search=${searchQuery}` : ''}`);
    }
  };

  return (
    <s-page heading="Customers Growth">
      <div className="analytics-dashboard">
        <div className="dashboard-header">
          <h1 className="dashboard-title">Customers Overview</h1>
          <p className="dashboard-subtitle">
            Monitor customer wishlists and their purchases from saved items.
          </p>
        </div>

        {/* Stats Grid for the two cards requested */}
        <div
          className="stats-grid"
          style={{ gridTemplateColumns: "repeat(2, 1fr)" }}
        >
          <div className="stat-card">
            <div className="stat-icon-wrapper">
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
              </svg>
            </div>
            <div className="stat-info">
              <span className="stat-label">Total Wishlist Count</span>
              <span className="stat-value">{totalWishlists}</span>
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-icon-wrapper">
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10"></circle>
                <polyline points="12 8 8 12 12 16"></polyline>
                <line x1="16" y1="12" x2="8" y2="12"></line>
              </svg>
            </div>
            <div className="stat-info">
              <span className="stat-label">Purchased from Wishlist</span>
              <span className="stat-value">{purchasedFromWishlist}</span>
            </div>
          </div>
        </div>

        {/* Customer Data Table */}
        <div
          className="dashboard-layout"
          style={{ display: "block", marginTop: "24px" }}
        >
          <div className="main-content-panel" style={{ width: "100%" }}>
            <div className="table-card">
              <div className="card-title-bar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 className="panel-title">Customer Wishlist Details</h2>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="text"
                    name="search"
                    placeholder="Search name, email, or count..."
                    value={searchValue}
                    onChange={(e) => setSearchValue(e.target.value)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: '1px solid #ddd',
                      fontSize: '14px',
                      width: '260px'
                    }}
                  />
                </div>
              </div>
              <div className="table-responsive">
                <table className="luxury-table">
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left" }}>Customer</th>
                      <th style={{ textAlign: "left" }}>Email</th>
                      <th style={{ textAlign: "center" }}>Wishlisted Items</th>
                      <th style={{ textAlign: "center" }}>Purchases</th>
                      <th style={{ textAlign: "center" }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isSearching ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: 'center', padding: '64px 20px', color: '#777' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                            <div style={{
                              width: '32px',
                              height: '32px',
                              border: '3px solid #f3f3f3',
                              borderTop: '3px solid #333',
                              borderRadius: '50%',
                              animation: 'spin 1s linear infinite'
                            }} />
                            <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
                            <span style={{ fontSize: '15px', fontWeight: '500' }}>Loading customers...</span>
                          </div>
                        </td>
                      </tr>
                    ) : customers.length > 0 ? (
                      customers.map((customer) => (
                      <tr key={customer.id}>
                        <td>
                          <span className="product-title" style={{ fontWeight: "500" }}>
                            {customer.name}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: '14px', color: '#666' }}>
                            {customer.email}
                          </span>
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <span className="count-badge">
                            {customer.wishlistCount}
                          </span>
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <span
                            className="count-badge"
                            style={{
                              background:
                                customer.purchased > 0 ? "#e8f5e9" : "#f5f5f5",
                              color:
                                customer.purchased > 0 ? "#2e7d32" : "#757575",
                              border: "none",
                            }}
                          >
                            {customer.purchased}
                          </span>
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <button
                            onClick={() => { setSelectedCustomer(customer); setIsModalOpen(true); }}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                              color: '#666',
                              padding: '8px',
                              borderRadius: '4px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center'
                            }}
                            title="View Details"
                            onMouseEnter={(e) => { e.currentTarget.style.color = '#000'; e.currentTarget.style.background = '#f0f0f0'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.color = '#666'; e.currentTarget.style.background = 'transparent'; }}
                          >
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                              <circle cx="12" cy="12" r="3"></circle>
                            </svg>
                          </button>
                        </td>
                      </tr>
                    ))) : (
                      <tr>
                        <td colSpan="5" style={{ textAlign: 'center', padding: '32px 20px', color: '#777' }}>
                          {debug?.graphqlErrors 
                            ? <span style={{color: 'red'}}>Error: {JSON.stringify(debug.graphqlErrors)}</span>
                            : "No customers found matching your search."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <div style={{ display: 'flex', justifyContent: 'center', padding: '24px 0', borderTop: '1px solid #e8e8e8' }}>
                  <div style={{ 
                    display: 'flex', 
                    alignItems: 'center', 
                    background: '#EAEAEA', 
                    borderRadius: '16px', 
                    padding: '4px 6px',
                    gap: '4px'
                  }}>
                    <button 
                      onClick={handlePrev}
                      disabled={!pageInfo.hasPreviousPage}
                      style={{ 
                        display: 'flex', 
                        alignItems: 'center', 
                        justifyContent: 'center', 
                        width: '28px', 
                        height: '24px', 
                        border: 'none', 
                        background: 'transparent', 
                        cursor: !pageInfo.hasPreviousPage ? 'not-allowed' : 'pointer',
                        opacity: !pageInfo.hasPreviousPage ? 0.4 : 1,
                        color: '#444',
                        padding: 0
                      }}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="15 18 9 12 15 6"></polyline>
                      </svg>
                    </button>
                    <button 
                      onClick={handleNext}
                      disabled={!pageInfo.hasNextPage}
                      style={{ 
                        display: 'flex', 
                        alignItems: 'center', 
                        justifyContent: 'center', 
                        width: '28px', 
                        height: '24px', 
                        border: 'none', 
                        background: 'transparent', 
                        cursor: !pageInfo.hasNextPage ? 'not-allowed' : 'pointer',
                        opacity: !pageInfo.hasNextPage ? 0.4 : 1,
                        color: '#444',
                        padding: 0
                      }}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="9 18 15 12 9 6"></polyline>
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      
      {/* Wishlist Items Modal */}
      {isModalOpen && selectedCustomer && (
        <dialog ref={node => { if (node && !node.open) node.showModal(); }} onCancel={closeModal} aria-label="Customer details" style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, 
          width: '100vw', height: '100vh', maxWidth: 'none', maxHeight: 'none', margin: 0, border: 0,
          backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>
          <button type="button" aria-label="Close customer details" onClick={closeModal} style={{ position: "absolute", inset: 0, border: 0, background: "transparent" }} />
          <div style={{
            position: 'relative', backgroundColor: '#fff', borderRadius: '12px', padding: '24px',
            width: '90%', maxWidth: '600px', maxHeight: '80vh', overflowY: 'auto',
            boxShadow: '0 10px 25px rgba(0,0,0,0.2)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '20px', fontWeight: '600', color: '#1a1a1a' }}>{selectedCustomer.name}&#39;s Details</h3>
                <p style={{ margin: '4px 0 0 0', fontSize: '14px', color: '#666' }}>{selectedCustomer.wishlistCount} saved, {selectedCustomer.purchased} purchased</p>
              </div>
              <button onClick={closeModal} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '24px', color: '#888' }}>&times;</button>
            </div>

            <div style={{ display: 'flex', gap: '16px', marginBottom: '20px', borderBottom: '1px solid #eaeaea' }}>
              <button 
                onClick={() => { setActiveTab('wishlist'); setModalPage(1); }}
                style={{ background: 'none', border: 'none', borderBottom: activeTab === 'wishlist' ? '2px solid #1a1a1a' : '2px solid transparent', padding: '8px 4px', cursor: 'pointer', fontWeight: activeTab === 'wishlist' ? '600' : '400', color: activeTab === 'wishlist' ? '#1a1a1a' : '#666' }}
              >
                Wishlisted Items ({selectedCustomer.wishlistCount})
              </button>
              <button 
                onClick={() => { setActiveTab('purchases'); setModalPage(1); }}
                style={{ background: 'none', border: 'none', borderBottom: activeTab === 'purchases' ? '2px solid #1a1a1a' : '2px solid transparent', padding: '8px 4px', cursor: 'pointer', fontWeight: activeTab === 'purchases' ? '600' : '400', color: activeTab === 'purchases' ? '#1a1a1a' : '#666' }}
              >
                Purchases ({selectedCustomer.purchased})
              </button>
            </div>

            {activeTab === 'wishlist' ? (
              selectedCustomer.items && selectedCustomer.items.length > 0 ? (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {selectedCustomer.items.slice((modalPage - 1) * 5, modalPage * 5).map((item, idx) => {
                    let product = item.variantItem;
                    if (typeof product === 'string') {
                      try { product = JSON.parse(product); } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
                    }
                    return (
                      <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '12px', border: '1px solid #eaeaea', borderRadius: '8px' }}>
                        <div style={{ width: '64px', height: '64px', backgroundColor: '#f9f9f9', borderRadius: '6px', overflow: 'hidden', flexShrink: 0 }}>
                          {product?.product_image || product?.featured_image || product?.image ? (
                            <img src={product.product_image || product.featured_image || product.image} alt={product.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ccc', fontSize: '12px' }}>No img</div>
                          )}
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: '500', fontSize: '15px', color: '#333' }}>{product?.product_title || product?.title || 'Unknown Product'}</div>
                          {product?.title && product.title !== product.product_title && product.title !== 'Default Title' && (
                            <div style={{ fontSize: '13px', color: '#777', marginTop: '2px' }}>{product.title}</div>
                          )}
                        </div>
                        <div style={{ fontWeight: '600', fontSize: '15px', color: '#1a1a1a' }}>
                           {product?.price || item.realPrice ? new Intl.NumberFormat(undefined, { style: 'currency', currency: shopCurrency || 'USD', currencyDisplay: 'narrowSymbol' }).format(item.realPrice ? Number(item.realPrice) : (Number(product.price) / 100)) : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {selectedCustomer.items.length > 5 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '20px', padding: '10px 0 0 0', borderTop: '1px solid #eee' }}>
                    <button 
                      onClick={() => setModalPage(p => Math.max(1, p - 1))}
                      disabled={modalPage === 1}
                      style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid #ddd', background: modalPage === 1 ? '#f5f5f5' : '#fff', cursor: modalPage === 1 ? 'not-allowed' : 'pointer', color: modalPage === 1 ? '#aaa' : '#333' }}
                    >
                      Previous
                    </button>
                    <span style={{ fontSize: '14px', color: '#555' }}>Page {modalPage} of {Math.ceil(selectedCustomer.items.length / 5)}</span>
                    <button 
                      onClick={() => setModalPage(p => Math.min(Math.ceil(selectedCustomer.items.length / 5), p + 1))}
                      disabled={modalPage === Math.ceil(selectedCustomer.items.length / 5)}
                      style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid #ddd', background: modalPage === Math.ceil(selectedCustomer.items.length / 5) ? '#f5f5f5' : '#fff', cursor: modalPage === Math.ceil(selectedCustomer.items.length / 5) ? 'not-allowed' : 'pointer', color: modalPage === Math.ceil(selectedCustomer.items.length / 5) ? '#aaa' : '#333' }}
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div style={{ textAlign: 'center', padding: '32px 0', color: '#888' }}>
                No active wishlist items found.
              </div>
            )
          ) : (
            selectedCustomer.purchases && selectedCustomer.purchases.length > 0 ? (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {selectedCustomer.purchases.slice((modalPage - 1) * 5, modalPage * 5).map((item, idx) => {
                    let product = item.variantItem;
                    if (typeof product === 'string') {
                      try { product = JSON.parse(product); } catch (e) { /* Optional theme integration or legacy data may be unavailable. */ }
                    }
                    return (
                      <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '12px', border: '1px solid #eaeaea', borderRadius: '8px' }}>
                        <div style={{ width: '64px', height: '64px', backgroundColor: '#f9f9f9', borderRadius: '6px', overflow: 'hidden', flexShrink: 0 }}>
                          {product?.product_image || product?.featured_image || product?.image ? (
                            <img src={product.product_image || product.featured_image || product.image} alt={product?.title || 'Product Image'} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ccc', fontSize: '12px' }}>No img</div>
                          )}
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: '500', fontSize: '15px', color: '#333' }}>{product?.product_title || product?.title || 'Unknown Product'}</div>
                          {product?.title && product.title !== product.product_title && product.title !== 'Default Title' && (
                            <div style={{ fontSize: '13px', color: '#777', marginTop: '2px' }}>{product.title}</div>
                          )}
                          <div style={{ fontSize: '12px', color: '#2e7d32', marginTop: '4px', display: 'inline-block', background: '#e8f5e9', padding: '2px 6px', borderRadius: '4px', fontWeight: '500' }}>Purchased from Wishlist</div>
                        </div>
                        <div style={{ fontWeight: '600', fontSize: '15px', color: '#1a1a1a' }}>
                           {product?.price || item.realPrice ? new Intl.NumberFormat(undefined, { style: 'currency', currency: shopCurrency || 'USD', currencyDisplay: 'narrowSymbol' }).format(item.realPrice ? Number(item.realPrice) : (Number(product.price) / 100)) : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {selectedCustomer.purchases.length > 5 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '20px', padding: '10px 0 0 0', borderTop: '1px solid #eee' }}>
                    <button 
                      onClick={() => setModalPage(p => Math.max(1, p - 1))}
                      disabled={modalPage === 1}
                      style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid #ddd', background: modalPage === 1 ? '#f5f5f5' : '#fff', cursor: modalPage === 1 ? 'not-allowed' : 'pointer', color: modalPage === 1 ? '#aaa' : '#333' }}
                    >
                      Previous
                    </button>
                    <span style={{ fontSize: '14px', color: '#555' }}>Page {modalPage} of {Math.ceil(selectedCustomer.purchases.length / 5)}</span>
                    <button 
                      onClick={() => setModalPage(p => Math.min(Math.ceil(selectedCustomer.purchases.length / 5), p + 1))}
                      disabled={modalPage === Math.ceil(selectedCustomer.purchases.length / 5)}
                      style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid #ddd', background: modalPage === Math.ceil(selectedCustomer.purchases.length / 5) ? '#f5f5f5' : '#fff', cursor: modalPage === Math.ceil(selectedCustomer.purchases.length / 5) ? 'not-allowed' : 'pointer', color: modalPage === Math.ceil(selectedCustomer.purchases.length / 5) ? '#aaa' : '#333' }}
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div style={{ textAlign: 'center', padding: '32px 0', color: '#888' }}>
                No purchases found from wishlist.
              </div>
            )
          )}
          </div>
        </dialog>
      )}
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
