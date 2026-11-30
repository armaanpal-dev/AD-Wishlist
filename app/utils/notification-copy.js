export function notificationCopy(kind) {
  return ({ price_drop: "Your saved item dropped in price", back_in_stock: "Your saved item is back in stock", low_stock: "Your saved item has low stock" })[kind] || "Your saved item is waiting";
}
