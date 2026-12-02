import { AdminDownload } from "../components/AdminDownload";
import { useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const id = new URL(request.url).searchParams.get("id");
  if (id) {
    const record = await db.dataRequest.findFirst({ where: { shop, id } });
    if (!record) throw new Response("Request not found", { status: 404 });
    return new Response(JSON.stringify(record.data, null, 2), { headers: {
      "Content-Type": "application/json", "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="customer-data-${record.requestId.replace(/[^\w-]/g, "")}.json"`,
    } });
  }
  const requests = await db.dataRequest.findMany({ where: { shop }, select: { id: true, requestId: true, customerId: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 100 });
  return { requests };
}

export default function DataRequests() {
  const { requests } = useLoaderData();
  return <s-page heading="Customer data requests">
    <s-section>
      <p>Download each requested export and deliver it to the customer through your verified support process.</p>
      {requests.length === 0 ? <p>No customer data requests.</p> : <ul>{requests.map(record => <li key={record.id}>
        Customer {record.customerId}: <AdminDownload href={`?id=${record.id}`}>Download request {record.requestId}</AdminDownload>
      </li>)}</ul>}
    </s-section>
  </s-page>;
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}
