#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

function main(args) {
  const [
    command,
    ...commandArgs
  ] = args;

  if (!command) {
    console.error("Usage: try-run <command> [args...]");
    return 2;
  }

  const result = spawnSync(command, commandArgs, {
    stdio: "inherit",
  });

  if (result.error?.code === "ENOENT") {
    console.warn(`warning: ${command} is not installed; skipping`);
    return 0;
  }

  if (result.error) {
    console.error(`try-run: ${result.error.message}`);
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
