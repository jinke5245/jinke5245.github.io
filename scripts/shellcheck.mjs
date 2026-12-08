#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import {
  existsSync,
  globSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ignore from "ignore";
import { Minimatch } from "minimatch";
import config from "./shellcheck.config.mjs";

function createIgnoreMatcher() {
  if (
    !config ||
    !config.ignorePatterns ||
    typeof config.ignorePatterns !== "object" ||
    Array.isArray(config.ignorePatterns) ||
    !Object.values(config.ignorePatterns).every(
      (enabled) => typeof enabled === "boolean",
    )
  ) {
    throw new TypeError(
      "shellcheck: config ignorePatterns must be an object with boolean values",
    );
  }

  const rules = new Map();
  const results = new Map();
  const configRules = Object.entries(config.ignorePatterns)
    .filter(
      ([
        ,
        enabled,
      ]) => enabled,
    )
    .map(([pattern]) => {
      const unrooted = pattern.replace(/^\/+/, "");
      return new Minimatch(
        unrooted.startsWith("**/") ? unrooted : `**/${unrooted}`,
        { dot: true, nonegate: true, nocomment: true },
      );
    });
  let ignoredAny = false;

  function getRules(directory) {
    if (!rules.has(directory)) {
      let contents;
      try {
        contents = readFileSync(path.join(directory, ".gitignore"), "utf8");
      } catch (error) {
        if (error.code !== "ENOENT") {
          throw error;
        }
        contents = "";
      }
      rules.set(directory, ignore().add(contents));
    }

    return rules.get(directory);
  }

  function isIgnored(target, isDirectory = false) {
    const key = `${target}${isDirectory ? path.sep : ""}`;
    if (results.has(key)) {
      return results.get(key);
    }

    const configPath = path
      .relative(path.parse(target).root, target)
      .split(path.sep)
      .join("/");
    if (
      configPath &&
      configRules.some((rule) =>
        rule.match(`${configPath}${isDirectory ? "/" : ""}`),
      )
    ) {
      ignoredAny = true;
      results.set(key, true);
      return true;
    }

    if (isDirectory && existsSync(path.join(target, ".git"))) {
      return false;
    }

    const parent = path.dirname(target);
    if (parent === target) {
      return false;
    }

    const ancestors = [];
    for (let directory = parent; ; directory = path.dirname(directory)) {
      ancestors.push(directory);
      if (
        existsSync(path.join(directory, ".git")) ||
        path.dirname(directory) === directory
      ) {
        break;
      }
    }
    ancestors.reverse();

    let ignored = false;
    for (const directory of ancestors) {
      const relativePath = path
        .relative(directory, target)
        .split(path.sep)
        .join("/");
      const result = getRules(directory).test(
        `${relativePath}${isDirectory ? "/" : ""}`,
      );
      if (result.ignored) {
        ignored = true;
      } else if (result.unignored) {
        ignored = false;
      }
    }

    if (!ignored && parent !== ancestors[0]) {
      ignored = isIgnored(parent, true);
    }

    if (ignored) {
      ignoredAny = true;
    }
    results.set(key, ignored);
    return ignored;
  }

  return { isIgnored, hasIgnored: () => ignoredAny };
}

function findShellFiles(directory, isIgnored) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      if (entry.name === ".git" || isIgnored(entryPath, true)) {
        return [];
      }

      return findShellFiles(entryPath, isIgnored);
    }

    return entry.isFile() && entry.name.endsWith(".sh") && !isIgnored(entryPath)
      ? [entryPath]
      : [];
  });
}

function expandTarget(target, isIgnored) {
  const resolvedTarget = path.resolve(target);
  let targetStat;

  try {
    targetStat = statSync(resolvedTarget);
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTDIR") {
      throw error;
    }

    targetStat = null;
  }

  if (targetStat?.isDirectory()) {
    return isIgnored(resolvedTarget, true)
      ? []
      : findShellFiles(resolvedTarget, isIgnored);
  }

  if (targetStat?.isFile()) {
    return isIgnored(resolvedTarget) ? [] : [resolvedTarget];
  }

  return globSync(resolvedTarget, { withFileTypes: true }).flatMap((match) => {
    const matchPath = path.resolve(match.parentPath, match.name);
    if (match.isDirectory()) {
      return isIgnored(matchPath, true)
        ? []
        : findShellFiles(matchPath, isIgnored);
    }
    return isIgnored(matchPath) ? [] : [matchPath];
  });
}

function main(args) {
  const optional = args.includes("--optional");
  const targets = args.filter((arg) => arg !== "--optional");

  const availability = spawnSync("shellcheck", ["--version"], {
    stdio: "ignore",
  });

  if (availability.error?.code === "ENOENT") {
    if (optional) {
      console.warn("warning: shellcheck is not installed; skipping");
      return 0;
    }

    console.error("shellcheck: command not found (use --optional to skip)");
    return 1;
  }

  if (availability.error) {
    console.error(`shellcheck: ${availability.error.message}`);
    return 1;
  }

  const requestedTargets = targets.length > 0 ? targets : [process.cwd()];
  const { isIgnored, hasIgnored } = createIgnoreMatcher();
  const files = [
    ...new Set(
      requestedTargets.flatMap((target) => expandTarget(target, isIgnored)),
    ),
  ];

  if (files.length === 0) {
    if (hasIgnored()) {
      console.log("shellcheck: no files to check after applying ignore rules");
      return 0;
    }
    console.error("shellcheck: no matching shell files");
    return 1;
  }

  const result = spawnSync("shellcheck", files, {
    stdio: "inherit",
  });

  if (result.error) {
    console.error(`shellcheck: ${result.error.message}`);
    return 1;
  }

  return result.status ?? 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main(process.argv.slice(2));
}
