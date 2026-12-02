import { loader as pageLoader } from "./app.customer-value.jsx";
import { adminExportLoader } from "../utils/admin-export.server";
export const loader = adminExportLoader(pageLoader);
