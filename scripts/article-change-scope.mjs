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
    ["diff", "--name-status", "-z", "--no-renames", base, head, "--"],
    { cwd, encoding: "utf8" },
  );
  if (result.status !== 0) return false;
  const fields = result.stdout.split("\0");
  if (fields.pop() !== "" || fields.length % 2) return false;
  const changes = [];
  for (let i = 0; i < fields.length; i += 2)
    changes.push({ status: fields[i], path: fields[i + 1] });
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
