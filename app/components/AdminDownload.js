import { createElement, useState } from "react";
import PropTypes from "prop-types";
import { fetchAdminDownload, saveAdminDownload } from "../utils/admin-download";

export function AdminDownload({ href, className, children }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const download = async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try { saveAdminDownload(await fetchAdminDownload(href)); }
    catch { setError("Download unavailable. Refresh the app and try again, or check your access and the report's data limits."); }
    finally { setBusy(false); }
  };
  return createElement("span", null,
    createElement("a", { href, className, onClick: download, "aria-disabled": busy || undefined, "aria-busy": busy || undefined }, busy ? "Downloading…" : children),
    error ? createElement("span", { role: "alert" }, ` ${error}`) : null,
  );
}
AdminDownload.propTypes = { href: PropTypes.string.isRequired, className: PropTypes.string, children: PropTypes.node.isRequired };
