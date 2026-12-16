import path from "node:path";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import PropTypes from "prop-types";
import { Link as RouterLink, StaticRouter } from "react-router";
import { load, root } from "./modules.mjs";

// Loads an admin route with its browser and server dependencies replaced, for its loader and action.
export async function loadAdminRoute(route, { data = {}, actionData = null, clientLinks = false, error = null, mocks = {} } = {}) {
  return load(`app/routes/${route}.jsx`, {
    react: React, "react/jsx-runtime": jsx, "prop-types": { default: PropTypes },
    "react-router": { redirect() {}, useRouteError: () => error, useLoaderData: () => data, useActionData: () => actionData, useLocation: () => ({ pathname: data.pathname || "/app" }), Outlet: () => null, useNavigation: () => ({ state: "idle" }), useNavigate: () => () => {}, Form: props => React.createElement("form", props), useSubmit: () => () => {}, useFetcher: () => ({ state: "idle", data: null, submit() {}, load() {}, Form: props => React.createElement("form", props) }), Link: clientLinks ? RouterLink : ({ to, children, ...props }) => React.createElement("a", { ...props, href: to }, children), useRevalidator: () => ({ revalidate() {} }) },
    "@shopify/shopify-app-react-router/react": { AppProvider: ({ children }) => React.createElement(React.Fragment, null, children) },
    "@shopify/app-bridge-react": { useAppBridge: () => ({ toast: { show() {} } }) },
    [path.join(root, "app/shopify.server.js")]: { authenticate: {}, unauthenticated: {} },
    [path.join(root, "app/db.server.js")]: { default: {} },
    [path.join(root, "app/utils/planLimit.server.js")]: { checkPlanLimit() {}, requireIntegrationAccess() {}, hasIntegrationAccess() {} },
    "../styles/settings.css?url": { default: "settings.css" }, "../styles/ad-campaigns.css?url": { default: "ad-campaigns.css" }, "../styles/analytics.css?url": { default: "analytics.css" }, "../styles/pricing.css?url": { default: "pricing.css" },
    "../styles/admin-ui.css?url": { default: "admin-ui.css" },
    "../styles/admin-navigation.css?url": { default: "admin-navigation.css" },
    "@shopify/shopify-app-react-router/server": { boundary: { headers: () => ({}), error: value => React.createElement("div", { dangerouslySetInnerHTML: { __html: value.data } }) } },
    ...mocks,
  }, {}, { transform: (source, filename) => filename.endsWith(".jsx") ? ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText : source });
}

export async function renderAdmin(route, data, actionData = null, { clientLinks = false, error = null, part = "default" } = {}) {
  const api = await loadAdminRoute(route, { data, actionData, clientLinks, error });
  const element = React.createElement(api[part]);
  return renderToStaticMarkup(clientLinks ? React.createElement(StaticRouter, { location: `/app/${route.slice(4)}` }, element) : element);
}
