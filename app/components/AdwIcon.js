import { createElement } from "react";
import PropTypes from "prop-types";

// Small line icons for the admin pages (20 × 20 grid, drawn with the current text color).
const PATHS = {
  heart: ["M10 16.5s-6-3.6-6-8.1A3.4 3.4 0 0 1 10 6.3a3.4 3.4 0 0 1 6 2.1c0 4.5-6 8.1-6 8.1Z"],
  users: ["M7.5 9a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5Z", "M2.5 16c0-2.8 2.2-4.5 5-4.5s5 1.7 5 4.5", "M13 4a2.6 2.6 0 0 1 0 5", "M14.5 11.6c1.8.4 3 1.9 3 4.4"],
  bag: ["M5 7h10l-.8 9.2a1 1 0 0 1-1 .8H6.8a1 1 0 0 1-1-.8L5 7Z", "M7.5 7V5.5a2.5 2.5 0 0 1 5 0V7"],
  tag: ["M10.6 3H16a1 1 0 0 1 1 1v5.4a1 1 0 0 1-.3.7l-6.9 6.9a1 1 0 0 1-1.4 0l-5.4-5.4a1 1 0 0 1 0-1.4l6.9-6.9a1 1 0 0 1 .7-.3Z", "M13.5 6.5h.01"],
  search: ["M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z", "m17 17-3.5-3.5"],
  mail: ["M3 5.5h14v9H3z", "m3.5 6 6.5 5 6.5-5"],
  download: ["M10 3v10", "m6 9 4 4 4-4", "M4 16h12"],
  upload: ["M10 13V3", "m6 7 4-4 4 4", "M4 16h12"],
  close: ["m5 5 10 10", "M15 5 5 15"],
  clock: ["M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z", "M10 6v4l2.5 2"],
  box: ["M3 6.5 10 3l7 3.5v7L10 17l-7-3.5v-7Z", "M3 6.5 10 10l7-3.5", "M10 10v7"],
  list: ["M7 5h10", "M7 10h10", "M7 15h10", "M3.5 5h.01", "M3.5 10h.01", "M3.5 15h.01"],
  plus: ["M10 4v12", "M4 10h12"],
  up: ["m6 12 4-4 4 4"],
  down: ["m6 8 4 4 4-4"],
  eye: ["M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10Z", "M10 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"],
  eyeOff: ["M3 3l14 14", "M8.6 5.2A8 8 0 0 1 10 4.5c5 0 8 5.5 8 5.5a14 14 0 0 1-2.2 2.8", "M5.4 6.6C3.3 8 2 10 2 10s3 5.5 8 5.5a7.6 7.6 0 0 0 3.2-.7"],
  trash: ["M4 6h12", "M8 6V4h4v2", "M5.5 6l.8 10h7.4l.8-10"],
  send: ["M3 10 17 3l-4 14-3-6-7-1Z"],
  edit: ["M13.5 3.5l3 3L7 16H4v-3l9.5-9.5Z"],
  check: ["m4 10 4 4 8-8"],
  bell: ["M5 13.5V9a5 5 0 0 1 10 0v4.5l1.5 1.5h-13Z", "M8.5 17a1.5 1.5 0 0 0 3 0"],
  gift: ["M3.5 8h13v3h-13z", "M4.5 11h11v6h-11z", "M10 8v9", "M10 8C8.5 8 6.5 7.4 6.5 5.8S8.8 4 10 8Z", "M10 8c1.5 0 3.5-.6 3.5-2.2S11.2 4 10 8Z"],
  chart: ["M3.5 16.5h13", "M6 13.5V9", "M10 13.5V5", "M14 13.5v-6"],
  star: ["m10 3 2.1 4.4 4.9.6-3.6 3.3.9 4.8L10 13.8l-4.3 2.3.9-4.8L3 8l4.9-.6Z"],
};

export function AdwIcon({ name, size = 16 }) {
  return createElement("svg", { viewBox: "0 0 20 20", width: size, height: size, fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", focusable: "false" },
    ...(PATHS[name] || []).map((d, index) => createElement("path", { key: index, d })));
}
AdwIcon.propTypes = { name: PropTypes.string.isRequired, size: PropTypes.number };
