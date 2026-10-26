import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const START = "<!-- AUTO_PUSH_HISTORY:START -->";
export const END = "<!-- AUTO_PUSH_HISTORY:END -->";
const RECORD = /<!-- push:([a-f0-9]{40,64}) -->/g;
const SHA = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/i;

function escapeText(value) {
  return String(value).replace(/[\r\n]+/g, " ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/([\\`*_[\]#|])/g, "\\$1");
}

function sensitivePath(filename) {
  return /(?:^|\/)(?:\.env(?:\.[^/]*)?|\.aws|\.ssh|\.cache|\.shopify|node_modules)(?:\/|$)/i.test(filename)
    || /\.(?:pem|ppk|key)$/i.test(filename);
}

export function buildPushEntry({ after, before, branch = "main", repository, recordedAt, commits, changes, comparison = "push" }) {
  if (!SHA.test(after) || (before && !SHA.test(before))) throw new Error("Invalid commit identifier");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("Invalid GitHub repository");
  const date = new Date(recordedAt);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid record date");
  const base = `https://github.com/${repository}`;
  const visible = changes.filter(change => !sensitivePath(change.path));
  const hidden = changes.length - visible.length;
  const result = [
    `<!-- push:${after.toLowerCase()} -->`,
    `### Push ${after.slice(0, 7)}: recorded ${date.toISOString()}`,
    "",
    `Branch: **${escapeText(branch)}**. [Pushed commit](${base}/commit/${after}).`,
    "",
    "**Status:** Git changes recorded automatically. Tests, deployment, and live behavior are not verified by this entry.",
    "",
  ];
  if (before && !/^0+$/.test(before)) result.push(`[Compare changes](${base}/compare/${before}...${after}).`, "");
  if (comparison === "checkpoint") result.push("Comparison starts at the previous recorded push so changes from queued pushes are included.", "");
  if (comparison === "snapshot") result.push("The previous commit was unavailable or this is the first branch push. Files below describe the tracked snapshot, not a verified incremental change list.", "");
  result.push("Commits:", "");
  if (!commits.length) result.push("- No additional commit subjects were available.");
  for (const commit of commits.slice(0, 30)) {
    if (!SHA.test(commit.sha)) throw new Error("Invalid listed commit");
    result.push(`- [${commit.sha.slice(0, 7)}](${base}/commit/${commit.sha}) ${escapeText(commit.subject)}`);
  }
  if (commits.length > 30) result.push("- Additional commits omitted; use the comparison link for the full list.");
  result.push("", "Changed files:", "");
  if (!visible.length) result.push("- No non-sensitive file paths to display.");
  for (const change of visible.slice(0, 60)) {
    const filename = change.path.replaceAll("\\", "/");
    if (filename.startsWith("/") || filename.split("/").includes("..")) throw new Error("Invalid file path");
    const label = escapeText(filename);
    const status = ({ A: "Added", M: "Changed", D: "Deleted", T: "Type changed" })[change.status] || "Changed";
    const link = encodeURI(filename).replaceAll("(", "%28").replaceAll(")", "%29").replaceAll("#", "%23").replaceAll("?", "%3F");
    result.push(change.status === "D" ? `- ${status}: ${label} (file no longer exists).` : `- ${status}: [${label}](<${link}>).`);
  }
  if (visible.length > 60) result.push(`- ${visible.length - 60} additional changed files; use the comparison link.`);
  if (hidden) result.push(`- ${hidden} sensitive/local paths omitted. Review the push privately if those files were unintentionally committed.`);
  result.push("", "Maintainer follow-up: review the file lookup, architecture/behavior explanations, test results, deployment status, and open issues above. New file responsibilities require a human-readable explanation.", "");
  return result.join("\n");
}

export function updateWorkLogText(text, data) {
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  if (start < 0 || end < start || text.indexOf(START, start + START.length) >= 0 || text.indexOf(END, end + END.length) >= 0) throw new Error("Expected one complete automatic push-history section");
  const existing = text.slice(start + START.length, end);
  if (existing.includes(`<!-- push:${data.after.toLowerCase()} -->`)) return { text, changed: false };
  const records = [...existing.matchAll(RECORD)];
  const history = records.length ? existing.slice(records[0].index).trim() : "";
  const entry = buildPushEntry(data);
  const replacement = `\n${entry.trim()}\n${history ? `\n${history}\n` : ""}`;
  return { text: text.slice(0, start + START.length) + replacement + text.slice(end), changed: true };
}

export function collectPushData({ event, text, repository, recordedAt, cwd = process.cwd(), git = args => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }) }) {
  if (typeof event.ref !== "string" || !event.ref.startsWith("refs/heads/") || !event.ref.slice(11)) throw new Error("Expected a branch push event");
  if (!SHA.test(event.after) || !SHA.test(event.before)) throw new Error("Push event has invalid commit identifiers");
  let before = event.before;
  let comparison = "push";
  const currentSection = text.slice(text.indexOf(START), text.indexOf(END));
  const checkpoint = [...currentSection.matchAll(RECORD)][0]?.[1];
  if (checkpoint && checkpoint !== event.after) {
    try {
      git(["merge-base", "--is-ancestor", checkpoint, event.after]);
      before = checkpoint;
      comparison = "checkpoint";
    } catch { /* Rewritten history or a rerun of an older event: use that event's base. */ }
  }
  let changes;
  try {
    if (/^0+$/.test(before)) throw new Error("Initial branch push");
    const parts = git(["diff", "--name-status", "--no-renames", "-z", before, event.after, "--"]).split("\0");
    changes = [];
    for (let i = 0; i + 1 < parts.length; i += 2) if (parts[i] && parts[i + 1]) changes.push({ status: parts[i], path: parts[i + 1] });
  } catch {
    comparison = "snapshot";
    changes = git(["ls-tree", "--name-only", "-r", "-z", event.after]).split("\0").filter(Boolean).map(filename => ({ status: "A", path: filename }));
  }
  const range = comparison === "snapshot" ? event.after : `${before}..${event.after}`;
  const tokens = git(["log", "-n", "31", "--format=%H%x00%s%x00", range, "--"]).split("\0");
  const commits = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const sha = tokens[i].trim();
    if (sha) commits.push({ sha, subject: tokens[i + 1] });
  }
  return { after: event.after, before, branch: event.ref.slice(11), repository, recordedAt, commits, changes, comparison };
}

function main() {
  const args = process.argv.slice(2);
  const eventArgument = args.indexOf("--event-file");
  const eventPath = eventArgument >= 0 ? args[eventArgument + 1] : process.env.GITHUB_EVENT_PATH;
  if (!eventPath) throw new Error("Provide a GitHub push event using --event-file or GITHUB_EVENT_PATH");
  const event = JSON.parse(fs.readFileSync(eventPath, "utf8"));
  if (event.deleted || !event.ref?.startsWith("refs/heads/")) { console.log("No branch push to record."); return; }
  const docPath = path.resolve("WORK_LOG.md");
  const text = fs.readFileSync(docPath, "utf8");
  const data = collectPushData({ event, text, repository: process.env.GITHUB_REPOSITORY || "https-webvory-com/wishlist-growth-1", recordedAt: new Date().toISOString() });
  const updated = updateWorkLogText(text, data);
  if (args.includes("--dry-run")) {
    console.log(JSON.stringify({ changed: updated.changed, after: data.after, comparison: data.comparison, listedCommits: data.commits.length, changedFiles: data.changes.length, writes: false }, null, 2));
  } else if (updated.changed) {
    fs.writeFileSync(docPath, updated.text);
    console.log(`Updated WORK_LOG.md for ${data.after.slice(0, 7)}; ${data.changes.length} changed files.`);
  } else console.log("This push is already recorded; no documentation change.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
