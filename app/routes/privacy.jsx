import { redirect } from "react-router";

// One authoritative policy, maintained on the developer's website.
export const loader = () => redirect("https://anotherdev.in/privacy/wishlist", 302);
