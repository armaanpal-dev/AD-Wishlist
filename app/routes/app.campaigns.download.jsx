import { loader as pageLoader } from "./app.campaigns.jsx";
import { adminExportLoader } from "../utils/admin-export.server";
export const loader = adminExportLoader(pageLoader);
