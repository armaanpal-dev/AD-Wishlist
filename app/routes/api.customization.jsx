import { data } from "react-router";
import db from "../db.server";

async function getCorsHeaders(request, shop) {
  const requestOrigin = request.headers.get("Origin");
  return {
    "Access-Control-Allow-Origin": shop ? requestOrigin : "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

export async function loader({ request }) {
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");

  if (!shop) return data({ error: "Missing shop" }, { status: 400 });

  const headers = await getCorsHeaders(request, shop);

  // 2. Verify Session (Check if shop exists in our DB)
  const validateSession = await db.session.findFirst({
    where: { shop }
  });

  if (!validateSession) {
    return data({ error: "Shop session not found", shop }, { status: 404, headers });
  }

  try {
    const customization = await db.customization.findUnique({
      where: { shop },
    });

    // If no customization exists, return defaults (Prisma handles defaults in schema, 
    // but we can return empty object if needed)
    return data(customization || {}, { headers });
  } catch (error) {
    console.error("Customization API Error:", error);
    return data({ error: "Internal Server Error" }, { status: 500, headers });
  }
}

export async function action({ request }) {
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");
  const headers = await getCorsHeaders(request, shop);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }
  return new Response("Method Not Allowed", { status: 405, headers });
}
