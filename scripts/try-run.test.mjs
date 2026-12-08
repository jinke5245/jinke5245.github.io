import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const scriptPath = fileURLToPath(new URL("./try-run.mjs", import.meta.url));
const temporaryDirectories = [];

function createTempDirectory() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "try-run-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

function createFakeCommand(directory) {
  const binDirectory = path.join(directory, "bin");
  mkdirSync(binDirectory);
  const commandPath = path.join(binDirectory, "fake-command");
  writeFileSync(
    commandPath,
    `#!/usr/bin/env node
console.log(process.argv.slice(2).join("|"));
process.exit(Number(process.env.FAKE_COMMAND_EXIT_CODE || 0));
`,
  );
  chmodSync(commandPath, 0o755);
  return binDirectory;
}

function runTryRun(args, { binDirectory, ...env } = {}) {
  const pathValue = env.PATH ?? process.env.PATH;
  return spawnSync(
    process.execPath,
    [
      scriptPath,
      ...args,
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        ...env,
        PATH: binDirectory
          ? `${binDirectory}${path.delimiter}${pathValue}`
          : pathValue,
      },
    },
  );
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("try-run CLI", () => {
  it("runs an installed command and forwards its arguments", () => {
    const directory = createTempDirectory();
    const binDirectory = createFakeCommand(directory);

    const result = runTryRun(
      [
        "fake-command",
        "--flag",
        "argument with spaces",
      ],
      { binDirectory },
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toBe("--flag|argument with spaces\n");
    expect(result.stderr).toBe("");
  });

  it("propagates the command's exit code", () => {
    const directory = createTempDirectory();
    const binDirectory = createFakeCommand(directory);

    const result = runTryRun(["fake-command"], {
      binDirectory,
      FAKE_COMMAND_EXIT_CODE: "3",
    });

    expect(result.status).toBe(3);
  });

  it("warns and succeeds when the command is missing", () => {
    const result = runTryRun(["missing-command"], { PATH: "" });

    expect(result.status).toBe(0);
    expect(result.stderr).toContain(
      "warning: missing-command is not installed; skipping",
    );
  });

  it("reports usage when no command is provided", () => {
    const result = runTryRun([]);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Usage: try-run <command> [args...]");
  });
});
