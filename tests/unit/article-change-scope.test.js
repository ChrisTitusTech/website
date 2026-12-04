import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  readFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  classifyRange,
  isArticleOnly,
} from "../../scripts/article-change-scope.mjs";

const post = { status: "M", path: "src/content/posts/2026/example.md" };

describe("article validation scope", () => {
  it("allows articles with their dated assets and URL contract", () => {
    expect(isArticleOnly([post])).toBe(true);
    expect(
      isArticleOnly([
        post,
        { status: "A", path: "public/images/2026-thumbs/example.webp" },
        { status: "A", path: "public/images/2026/diagram.svg" },
        { status: "M", path: "tests/contracts/published-post-urls.json" },
      ]),
    ).toBe(true);
  });

  it.each([
    "src/components/Header.astro",
    "src/lib/content.ts",
    "package-lock.json",
    ".github/workflows/ci.yml",
    "AGENTS.md",
    "src/content/newsletter.md",
    "public/images/logo.svg",
    "public/images/2026/example.js",
  ])("keeps the full gate when mixed with %s", (file) => {
    expect(isArticleOnly([post, { status: "M", path: file }])).toBe(false);
  });

  it("does not treat assets or a contract change alone as an article edit", () => {
    expect(isArticleOnly([])).toBe(false);
    expect(
      isArticleOnly([{ status: "A", path: "public/images/2026/a.png" }]),
    ).toBe(false);
    expect(
      isArticleOnly([
        { status: "M", path: "tests/contracts/published-post-urls.json" },
      ]),
    ).toBe(false);
  });

  it.each(["D", "R100", "T", "U"])(
    "keeps the full gate for status %s",
    (status) => {
      expect(isArticleOnly([{ ...post, status }])).toBe(false);
    },
  );

  it("classifies real git ranges and fails closed on missing refs", () => {
    const root = mkdtempSync(path.join(tmpdir(), "article-scope-"));
    const git = (...args) =>
      execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    try {
      git("init", "-q");
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "Test");
      mkdirSync(path.join(root, "src/content/posts/2026"), { recursive: true });
      const file = path.join(root, "src/content/posts/2026/a b.md");
      writeFileSync(file, "first");
      git("add", ".");
      git("commit", "-qm", "base");
      const base = git("rev-parse", "HEAD");
      writeFileSync(file, "second");
      git("commit", "-qam", "article");
      expect(classifyRange(base, git("rev-parse", "HEAD"), root)).toBe(true);
      git(
        "mv",
        "src/content/posts/2026/a b.md",
        "src/content/posts/2026/renamed.md",
      );
      git("commit", "-qm", "rename");
      expect(classifyRange(base, git("rev-parse", "HEAD"), root)).toBe(false);
      const beforeLink = git("rev-parse", "HEAD");
      symlinkSync(
        "renamed.md",
        path.join(root, "src/content/posts/2026/linked.md"),
      );
      git("add", ".");
      git("commit", "-qm", "add article symlink");
      expect(classifyRange(beforeLink, git("rev-parse", "HEAD"), root)).toBe(
        false,
      );
      const beforeAsset = git("rev-parse", "HEAD");
      mkdirSync(path.join(root, "public/images/2026"), { recursive: true });
      symlinkSync(
        "missing.png",
        path.join(root, "public/images/2026/linked.png"),
      );
      writeFileSync(
        path.join(root, "src/content/posts/2026/renamed.md"),
        "third",
      );
      git("add", ".");
      git("commit", "-qm", "article with asset symlink");
      expect(classifyRange(beforeAsset, git("rev-parse", "HEAD"), root)).toBe(
        false,
      );
      expect(classifyRange("0".repeat(40), base, root)).toBe(false);
      expect(classifyRange("--help", base, root)).toBe(false);
      expect(classifyRange(base, base, root)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("article CI gating", () => {
  it("runs full checks on classifier failure unless canceled", () => {
    const ci = YAML.parse(readFileSync(".github/workflows/ci.yml", "utf8"));
    for (const name of [
      "astro-check",
      "automation-tests",
      "browser-tests",
      "lighthouse",
      "npm-audit",
      "dependency-review",
      "codeql",
    ]) {
      const job = ci.jobs[name];
      expect(job.needs).toBe("change-scope");
      expect(job.if).toBe(
        "${{ !cancelled() && (needs.change-scope.result != 'success' || needs.change-scope.outputs.article_only != 'true') }}",
      );
    }
    const build = ci.jobs["build-route-validation"];
    expect(build.if).toBe("${{ !cancelled() }}");
    expect(
      build.steps.find((step) => step.run === "npm run build").if,
    ).toBeUndefined();
    expect(
      build.steps.find((step) => step.run === "npm run validate:routes").if,
    ).toBeUndefined();
    expect(
      build.steps.find((step) => step.run === "npm run validate:repeat").if,
    ).toContain("needs.change-scope.result != 'success'");
  });
});
