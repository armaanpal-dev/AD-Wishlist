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

  // 2. Verify Session
  const validateSession = await db.session.findFirst({
    where: { shop }
  });

  if (!validateSession) {
    return data({ error: "Shop session not found", shop }, { status: 404, headers });
  }

  try {
    const { checkPlanLimit } = await import("../utils/planLimit.server");
    const limitStatus = await checkPlanLimit(shop);

    return data({
      isExceeded: limitStatus.isExceeded,
      planName: limitStatus.planName,
      used: limitStatus.used,
      limit: limitStatus.limit,
      type: limitStatus.type
    }, { headers });
  } catch (error) {
    console.error("Plan Status API Error:", error);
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
