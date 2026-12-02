import { loader as pageLoader } from "./app.data-requests.jsx";
import { adminExportLoader } from "../utils/admin-export.server";
export const loader = adminExportLoader(pageLoader);
