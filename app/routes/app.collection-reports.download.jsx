import { loader as pageLoader } from "./app.collection-reports.jsx";
import { adminExportLoader } from "../utils/admin-export.server";
export const loader = adminExportLoader(pageLoader);
