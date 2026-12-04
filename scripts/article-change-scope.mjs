#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function isArticleOnly(changes) {
  let article = false;
  if (!changes.length) return false;
  for (const { status, path } of changes) {
    if (!["A", "M"].includes(status)) return false;
    if (/^src\/content\/posts\/.+\.md$/.test(path)) {
      article = true;
    } else if (
      !/^public\/images\/\d{4}(?:-thumbs)?\/.+\.(?:avif|gif|jpe?g|png|svg|webp)$/.test(
        path,
      ) &&
      path !== "tests/contracts/published-post-urls.json"
    ) {
      return false;
    }
  }
  return article;
}

export function classifyRange(base, head, cwd = process.cwd()) {
  if (![base, head].every((sha) => /^[a-f0-9]{40}$/.test(sha ?? "")))
    return false;
  const result = spawnSync(
    "git",
    ["diff", "--raw", "--no-abbrev", "-z", "--no-renames", base, head, "--"],
    { cwd, encoding: "utf8" },
  );
  if (result.status !== 0) return false;
  const fields = result.stdout.split("\0");
  if (fields.pop() !== "" || fields.length % 2) return false;
  const changes = [];
  for (let i = 0; i < fields.length; i += 2) {
    // Only ordinary files qualify, including additions (old mode 000000).
    const header =
      /^:(?:000000|100644|100755) (?:100644|100755) [a-f0-9]{40} [a-f0-9]{40} ([AM])$/.exec(
        fields[i],
      );
    if (!header) return false;
    changes.push({ status: header[1], path: fields[i + 1] });
  }
  return isArticleOnly(changes);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const articleOnly = classifyRange(process.argv[2], process.argv[3]);
  const output = `article_only=${articleOnly}\n`;
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, output);
  process.stdout.write(output);
}
