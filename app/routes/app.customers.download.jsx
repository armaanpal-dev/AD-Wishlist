import { loader as pageLoader } from "./app.customers.jsx";
import { adminExportLoader } from "../utils/admin-export.server";
// The wishlist customer export (CSV or Excel). The page loader keeps authentication and shop scope.
export const loader = adminExportLoader(pageLoader);
