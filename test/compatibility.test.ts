import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { buildCompatibilityMatrix, getCompatibilityProfiles, renderCompatibilityMatrix } from "../src/compatibility.js";
import { scanTarget } from "../src/scanner.js";

const fixtures = join(process.cwd(), "test", "fixtures");

test("publishes versioned compatibility profiles", () => {
  const profiles = getCompatibilityProfiles();
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    ["agent-skills", "claude-code", "claude-api", "openai-skills", "gemini-cli", "cursor"],
  );
  assert.ok(profiles.every((profile) => profile.source.startsWith("https://")));
});

test("builds a compatibility matrix for a portable skill", () => {
  const result = buildCompatibilityMatrix(join(fixtures, "valid-skill"));
  assert.equal(result.schemaVersion, "skillconform.compatibility/v1");
  assert.equal(result.skills.length, 1);
  assert.equal(result.skills[0]?.results.length, 6);
  assert.equal(result.skills[0]?.results.find((item) => item.profileId === "agent-skills")?.status, "pass");
});

test("flags detected network use as unsupported for Claude API", () => {
  const result = buildCompatibilityMatrix(join(fixtures, "risky-skill"));
  const claudeApi = result.skills[0]?.results.find((item) => item.profileId === "claude-api");
  assert.equal(claudeApi?.status, "unsupported");
  assert.ok(claudeApi?.checks.some((check) => check.id === "network" && check.status === "unsupported"));
});

test("enforces documented Claude reserved words without applying them to the open standard", () => {
  const result = buildCompatibilityMatrix(join(fixtures, "claude-named-skill"));
  assert.equal(result.skills[0]?.results.find((item) => item.profileId === "agent-skills")?.status, "pass");
  assert.equal(result.skills[0]?.results.find((item) => item.profileId === "claude-code")?.status, "unsupported");
});

test("adds a Cursor profile for documented discovery paths and paths metadata", () => {
  const target = join(fixtures, "cursor-project");
  const result = buildCompatibilityMatrix(target);
  assert.equal(result.profiles.find((profile) => profile.id === "cursor")?.source, "https://cursor.com/docs/skills");

  const byName = new Map(result.skills.map((skill) => [skill.name, skill]));
  for (const name of ["cursor-project-skill", "cursor-paths-skill", "cursor-claude-compat-skill", "cursor-codex-compat-skill"]) {
    const cursor = byName.get(name)?.results.find((item) => item.profileId === "cursor");
    assert.equal(cursor?.status, "pass");
    assert.ok(cursor?.checks.some((check) => check.id === "project-discovery" && check.status === "pass"));
  }

  const claudeCompat = byName.get("cursor-claude-compat-skill")?.results.find((item) => item.profileId === "cursor");
  assert.ok(claudeCompat?.checks.some((check) => check.id === "project-discovery" && check.reason.includes("compatibility location")));
  assert.ok(claudeCompat?.checks.some((check) => check.id === "cursor-paths" && check.status === "pass" && check.reason.includes("Legacy globs")));
  const codexCompat = byName.get("cursor-codex-compat-skill")?.results.find((item) => item.profileId === "cursor");
  assert.ok(codexCompat?.checks.some((check) => check.id === "project-discovery" && check.reason.includes("compatibility location")));

  const pathsSkill = byName.get("cursor-paths-skill");
  assert.ok(pathsSkill?.results.find((item) => item.profileId === "cursor")?.checks.some((check) => check.id === "cursor-paths" && check.status === "pass"));
  assert.equal(pathsSkill?.results.find((item) => item.profileId === "agent-skills")?.status, "pass");

  const scan = scanTarget(target, "check");
  assert.ok(scan.findings.some((finding) => finding.file.endsWith("cursor-paths-skill/SKILL.md") && finding.ruleId === "SC014" && finding.severity === "warning"));
});

test("keeps Cursor host-dependent tool permissions as review", () => {
  const result = buildCompatibilityMatrix(join(fixtures, "risky-skill"));
  const cursor = result.skills[0]?.results.find((item) => item.profileId === "cursor");
  assert.equal(cursor?.status, "review");
  assert.ok(cursor?.checks.some((check) => check.id === "tool-permissions" && check.status === "review"));
});

test("renders the matrix as JSON", () => {
  const result = buildCompatibilityMatrix(join(fixtures, "valid-skill"));
  const parsed = JSON.parse(renderCompatibilityMatrix(result, "json"));
  assert.equal(parsed.profileSetVersion, "2026-12-17");
});
