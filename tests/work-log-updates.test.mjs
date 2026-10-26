import assert from "node:assert/strict";
import test from "node:test";
import { START, END, buildPushEntry, updateWorkLogText, collectPushData } from "../scripts/update-work-log.mjs";

const before = "a".repeat(40);
const after = "b".repeat(40);
const older = "c".repeat(40);
const data = {
  before, after, branch: "main", repository: "example/wishlist", recordedAt: "2026-10-26T10:30:00Z",
  commits: [{ sha: after, subject: "Fix the wishlist editor" }],
  changes: [{ status: "M", path: "app/routes/app.customization.jsx" }],
};
const document = `# Manual project guide\n\nKeep this explanation.\n${START}\nNo automatic push records yet.\n${END}\n\n## Open issues\nKeep this history.\n`;

test("push update preserves the complete manual guide and open issues", () => {
  const result = updateWorkLogText(document, data);
  assert.equal(result.changed, true);
  assert.equal(result.text.slice(0, result.text.indexOf(START)), document.slice(0, document.indexOf(START)));
  assert.equal(result.text.slice(result.text.indexOf(END)), document.slice(document.indexOf(END)));
  assert.ok(result.text.includes("app/routes/app.customization.jsx"));
  assert.ok(result.text.includes("Fix the wishlist editor"));
  assert.ok(!result.text.includes("No automatic push records yet."));
});

test("rerunning the same push does not duplicate history or rewrite the file", () => {
  const first = updateWorkLogText(document, data);
  const second = updateWorkLogText(first.text, data);
  assert.equal(second.changed, false);
  assert.equal(second.text, first.text);
});

test("a new push retains older records and puts the new record first", () => {
  const first = updateWorkLogText(document, { ...data, after: older });
  const second = updateWorkLogText(first.text, data);
  assert.ok(second.text.indexOf(`<!-- push:${after} -->`) < second.text.indexOf(`<!-- push:${older} -->`));
  assert.equal((second.text.match(/<!-- push:/g) || []).length, 2);
});

for (const malformed of ["No markers", `${END}\n${START}`, `${START}\n${START}\n${END}`, `${START}\n${END}\n${END}`]) {
  test(`malformed history boundaries fail without overwriting content: ${malformed.slice(0, 20)}`, () => {
    assert.throws(() => updateWorkLogText(malformed, data), /automatic push-history section/);
  });
}

test("push metadata is not presented as successful testing or deployment", () => {
  const entry = buildPushEntry(data);
  assert.ok(entry.includes("Tests, deployment, and live behavior are not verified by this entry."));
  assert.ok(entry.includes("Maintainer follow-up"));
});

test("commit text cannot insert new headings or raw HTML into the guide", () => {
  const entry = buildPushEntry({ ...data, branch: "feature/[layout]", commits: [{ sha: after, subject: "Fix\n# fake heading <script>alert(1)</script> [link](https://example.test)" }] });
  assert.ok(!entry.includes("<script>"));
  assert.ok(!entry.includes("\n# fake heading"));
  assert.ok(entry.includes("&lt;script&gt;"));
  assert.ok(entry.includes("\\[link\\]"));
});

test("sensitive and local paths are omitted from automatic history", () => {
  const entry = buildPushEntry({ ...data, changes: [".env", ".env.production", ".aws/config", "keys/production.pem", "keys/server.ppk", ".cache/log.json", "app/routes/app.settings.jsx"].map(filename => ({ status: "M", path: filename })) });
  assert.ok(!entry.includes("production.pem"));
  assert.ok(!entry.includes(".env.production"));
  assert.ok(!entry.includes(".aws/config"));
  assert.ok(entry.includes("6 sensitive/local paths omitted"));
  assert.ok(entry.includes("app/routes/app.settings.jsx"));
});

test("renamed/deleted files and paths with spaces remain understandable", () => {
  const entry = buildPushEntry({ ...data, changes: [{ status: "D", path: "app/old page.jsx" }, { status: "A", path: "app/new page.jsx" }] });
  assert.ok(entry.includes("Deleted: app/old page.jsx (file no longer exists)."));
  assert.ok(entry.includes("<app/new%20page.jsx>"));
});

test("large pushes are bounded and explicitly link to the full comparison", () => {
  const entry = buildPushEntry({ ...data, commits: Array.from({ length: 31 }, () => data.commits[0]), changes: Array.from({ length: 61 }, (_, i) => ({ status: "M", path: `app/file-${i}.js` })) });
  assert.ok(entry.includes("Additional commits omitted"));
  assert.ok(entry.includes("1 additional changed files"));
  assert.ok(entry.includes(`/compare/${before}...${after}`));
});

for (const bad of [
  { after: "HEAD; echo bad" }, { before: "../secret" },
  { repository: "example/wishlist?token=secret" }, { recordedAt: "not a date" },
  { commits: [{ sha: "not-a-sha", subject: "Invalid" }] },
  { changes: [{ status: "A", path: "../outside.js" }] },
]) {
  test(`invalid metadata is rejected: ${Object.keys(bad)[0]}`, () => assert.throws(() => buildPushEntry({ ...data, ...bad })));
}

test("Git collection handles NUL-delimited filenames and a feature branch", () => {
  const calls = [];
  const git = args => {
    calls.push(args);
    if (args[0] === "diff") return "M\0app/my page.jsx\0D\0app/old.js\0";
    if (args[0] === "log") return `${after}\0Fix layout\0\n`;
    throw new Error("Unexpected Git command");
  };
  const result = collectPushData({ event: { before, after, ref: "refs/heads/feature/admin-layout" }, text: document, repository: data.repository, recordedAt: data.recordedAt, git });
  assert.equal(result.branch, "feature/admin-layout");
  assert.deepEqual(result.changes, [{ status: "M", path: "app/my page.jsx" }, { status: "D", path: "app/old.js" }]);
  assert.equal(result.commits[0].subject, "Fix layout");
  assert.ok(calls.every(args => Array.isArray(args)));
});

test("queued pushes include changes since the previous recorded push", () => {
  const text = updateWorkLogText(document, { ...data, after: older }).text;
  let diffArguments;
  const git = args => {
    if (args[0] === "merge-base") return "";
    if (args[0] === "diff") { diffArguments = args; return "M\0app/new.js\0"; }
    if (args[0] === "log") return `${after}\0Latest fix\0`;
    throw new Error("Unexpected Git command");
  };
  const result = collectPushData({ event: { before, after, ref: "refs/heads/main" }, text, repository: data.repository, recordedAt: data.recordedAt, git });
  assert.equal(result.comparison, "checkpoint");
  assert.equal(result.before, older);
  assert.ok(diffArguments.includes(older));
});

test("an unavailable base is clearly identified as a full snapshot", () => {
  const git = args => {
    if (args[0] === "diff") throw new Error("Missing old commit");
    if (args[0] === "ls-tree") return "app/root.jsx\0README.md\0";
    if (args[0] === "log") return `${after}\0Snapshot\0`;
    throw new Error("Unexpected Git command");
  };
  const result = collectPushData({ event: { before, after, ref: "refs/heads/main" }, text: document, repository: data.repository, recordedAt: data.recordedAt, git });
  assert.equal(result.comparison, "snapshot");
  assert.equal(result.changes.length, 2);
  assert.ok(buildPushEntry(result).includes("not a verified incremental change list"));
});

test("invalid event identifiers never reach Git execution", () => {
  let called = false;
  assert.throws(() => collectPushData({ event: { before, after: "HEAD;bad", ref: "refs/heads/main" }, text: document, git: () => { called = true; } }));
  assert.equal(called, false);
});

test("tag events are rejected by branch-history collection", () => {
  assert.throws(() => collectPushData({ event: { before, after, ref: "refs/tags/v1" }, text: document }), /branch push event/);
});
