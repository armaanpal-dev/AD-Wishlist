import { loader as pageLoader } from "./app.campaign-profit.jsx";
import { adminExportLoader } from "../utils/admin-export.server";
export const loader = adminExportLoader(pageLoader);
