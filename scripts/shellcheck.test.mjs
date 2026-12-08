import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  realpathSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const scriptPath = fileURLToPath(new URL("./shellcheck.mjs", import.meta.url));
const temporaryDirectories = [];

function createTempDirectory() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "shellcheck-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

function createFakeShellcheck(directory) {
  const binDirectory = path.join(directory, "bin");
  mkdirSync(binDirectory);
  const commandPath = path.join(binDirectory, "shellcheck");
  writeFileSync(
    commandPath,
    `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
writeFileSync(process.env.SHELLCHECK_ARGS_FILE, JSON.stringify(process.argv.slice(2)));
process.exit(Number(process.env.SHELLCHECK_EXIT_CODE || 0));
`,
  );
  chmodSync(commandPath, 0o755);
  return binDirectory;
}

function runLint(args, { binDirectory, cwd = process.cwd(), ...env } = {}) {
  const pathValue = env.PATH ?? process.env.PATH;
  return spawnSync(
    process.execPath,
    [
      scriptPath,
      ...args,
    ],
    {
      cwd,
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

describe("shellcheck CLI", () => {
  it("expands file, directory, and glob targets", () => {
    const directory = createTempDirectory();
    const project = path.join(directory, "project");
    const binDirectory = createFakeShellcheck(directory);
    const argsFile = path.join(directory, "args.json");
    mkdirSync(path.join(project, "nested"), { recursive: true });
    writeFileSync(path.join(project, "root.sh"), "echo root\n");
    writeFileSync(path.join(project, "nested", "nested.sh"), "echo nested\n");
    writeFileSync(
      path.join(project, "nested", "other.txt"),
      "not a shell file\n",
    );
    const directFile = path.join(project, "direct");
    writeFileSync(directFile, "echo direct\n");

    const result = runLint(
      [
        directFile,
        path.join(project, "*.sh"),
        path.join(project, "nested"),
        path.join(project, "**/*.sh"),
      ],
      { binDirectory, SHELLCHECK_ARGS_FILE: argsFile },
    );

    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(argsFile, "utf8"))).toEqual([
      directFile,
      path.join(project, "root.sh"),
      path.join(project, "nested", "nested.sh"),
    ]);
  });

  it("defaults to the current directory when no targets are given", () => {
    const directory = createTempDirectory();
    const project = path.join(directory, "project");
    const binDirectory = createFakeShellcheck(directory);
    const argsFile = path.join(directory, "args.json");
    mkdirSync(path.join(project, "nested"), { recursive: true });
    writeFileSync(path.join(project, "root.sh"), "echo root\n");
    writeFileSync(path.join(project, "nested", "nested.sh"), "echo nested\n");

    const result = runLint([], {
      binDirectory,
      cwd: project,
      SHELLCHECK_ARGS_FILE: argsFile,
    });

    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(argsFile, "utf8")).sort()).toEqual(
      [
        path.join(realpathSync(project), "root.sh"),
        path.join(realpathSync(project), "nested", "nested.sh"),
      ].sort(),
    );
  });

  it("finds shell files in hidden directories without traversing dependencies or Git metadata", () => {
    const directory = createTempDirectory();
    const project = path.join(directory, "project");
    const binDirectory = createFakeShellcheck(directory);
    const argsFile = path.join(directory, "args.json");
    for (const folder of [
      ".devcontainer/scripts",
      ".hidden/.nested",
      "node_modules/package",
      ".git/hooks",
    ]) {
      mkdirSync(path.join(project, folder), { recursive: true });
      writeFileSync(path.join(project, folder, "script.sh"), "echo test\n");
    }

    const result = runLint([], {
      binDirectory,
      cwd: project,
      SHELLCHECK_ARGS_FILE: argsFile,
    });

    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(argsFile, "utf8")).sort()).toEqual(
      [
        path.join(realpathSync(project), ".devcontainer/scripts/script.sh"),
        path.join(realpathSync(project), ".hidden/.nested/script.sh"),
      ].sort(),
    );
  });

  it("ignores explicitly specified dependency directories", () => {
    const directory = createTempDirectory();
    const binDirectory = createFakeShellcheck(directory);
    const argsFile = path.join(directory, "args.json");
    const dependency = path.join(directory, "node_modules");
    mkdirSync(dependency);
    writeFileSync(path.join(dependency, "script.sh"), "echo test\n");

    const result = runLint([dependency], {
      binDirectory,
      SHELLCHECK_ARGS_FILE: argsFile,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      "no files to check after applying ignore rules",
    );
    expect(JSON.parse(readFileSync(argsFile, "utf8"))).toEqual(["--version"]);
  });

  it("applies ancestor and nested gitignore rules to directories, globs and files", () => {
    const directory = createTempDirectory();
    const project = path.join(directory, "project");
    const binDirectory = createFakeShellcheck(directory);
    const argsFile = path.join(directory, "args.json");
    const nested = path.join(project, "nested");
    const ignoredDirectory = path.join(project, "ignored");
    mkdirSync(nested, { recursive: true });
    mkdirSync(ignoredDirectory);
    writeFileSync(
      path.join(project, ".gitignore"),
      "*.sh\n!keep.sh\nignored/\n",
    );
    writeFileSync(path.join(nested, ".gitignore"), "!nested-keep.sh\n");
    writeFileSync(path.join(ignoredDirectory, ".gitignore"), "!hidden.sh\n");
    for (const file of [
      "keep.sh",
      "skip.sh",
      "nested/nested-keep.sh",
      "nested/skip.sh",
      "ignored/hidden.sh",
    ]) {
      writeFileSync(path.join(project, file), "echo test\n");
    }

    const result = runLint(
      [
        project,
        path.join(project, "*.sh"),
        path.join(project, "skip.sh"),
        ignoredDirectory,
      ],
      { binDirectory, SHELLCHECK_ARGS_FILE: argsFile },
    );

    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(argsFile, "utf8")).sort()).toEqual(
      [
        path.join(project, "keep.sh"),
        path.join(nested, "nested-keep.sh"),
      ].sort(),
    );
  });

  it("succeeds without running ShellCheck when all files are ignored", () => {
    const directory = createTempDirectory();
    const project = path.join(directory, "project");
    const binDirectory = createFakeShellcheck(directory);
    const argsFile = path.join(directory, "args.json");
    mkdirSync(project);
    writeFileSync(path.join(project, ".gitignore"), "*.sh\n");
    writeFileSync(path.join(project, "ignored.sh"), "echo test\n");

    const result = runLint([project], {
      binDirectory,
      SHELLCHECK_ARGS_FILE: argsFile,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      "no files to check after applying ignore rules",
    );
    expect(JSON.parse(readFileSync(argsFile, "utf8"))).toEqual(["--version"]);
  });

  it("applies configured ignores to directories, globs and explicit files", () => {
    const directory = mkdtempSync(
      path.join(path.dirname(path.dirname(scriptPath)), ".shellcheck-test-"),
    );
    temporaryDirectories.push(directory);
    const external = createTempDirectory();
    const scripts = path.join(directory, "scripts");
    const binDirectory = createFakeShellcheck(directory);
    const argsFile = path.join(directory, "args.json");
    mkdirSync(scripts);
    mkdirSync(path.join(directory, ".agents", "nested"), { recursive: true });
    mkdirSync(path.join(directory, "generated"));
    mkdirSync(path.join(directory, ".git"));
    mkdirSync(path.join(external, ".agents", ".nested"), { recursive: true });
    mkdirSync(path.join(external, "nested", "generated"), { recursive: true });
    copyFileSync(scriptPath, path.join(scripts, "shellcheck.mjs"));
    writeFileSync(
      path.join(scripts, "shellcheck.config.mjs"),
      'export default { ignorePatterns: { "**/.agents/**": true, "generated/ignored.sh": true, "**/generated/keep.sh": false } };\n',
    );
    writeFileSync(
      path.join(directory, ".gitignore"),
      "git-ignored.sh\n!generated/ignored.sh\n",
    );
    for (const file of [
      ".agents/nested/ignored.sh",
      "generated/ignored.sh",
      "generated/keep.sh",
      "git-ignored.sh",
      "keep.sh",
    ]) {
      writeFileSync(path.join(directory, file), "echo test\n");
    }
    for (const file of [
      ".agents/.nested/ignored.sh",
      "nested/generated/ignored.sh",
      "nested/generated/keep.sh",
    ]) {
      writeFileSync(path.join(external, file), "echo test\n");
    }

    const result = spawnSync(
      process.execPath,
      [
        path.join(scripts, "shellcheck.mjs"),
        directory,
        path.join(directory, "generated", "*.sh"),
        path.join(directory, ".agents", "nested", "ignored.sh"),
        path.join(directory, "git-ignored.sh"),
        external,
        path.join(external, ".agents", ".nested", "ignored.sh"),
        path.join(external, "nested", "generated", "*.sh"),
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${binDirectory}${path.delimiter}${process.env.PATH}`,
          SHELLCHECK_ARGS_FILE: argsFile,
        },
      },
    );

    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(argsFile, "utf8")).sort()).toEqual(
      [
        path.join(directory, "generated", "keep.sh"),
        path.join(directory, "keep.sh"),
        path.join(external, "nested", "generated", "keep.sh"),
      ].sort(),
    );

    const ignoredResult = spawnSync(
      process.execPath,
      [path.join(scripts, "shellcheck.mjs")],
      {
        cwd: path.join(directory, ".agents", "nested"),
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${binDirectory}${path.delimiter}${process.env.PATH}`,
          SHELLCHECK_ARGS_FILE: argsFile,
        },
      },
    );

    expect(ignoredResult.status).toBe(0);
    expect(ignoredResult.stdout).toContain(
      "no files to check after applying ignore rules",
    );
    expect(JSON.parse(readFileSync(argsFile, "utf8"))).toEqual(["--version"]);
  });

  it("does not apply ignore rules from outside a Git repository", () => {
    const directory = createTempDirectory();
    const project = path.join(directory, "project");
    const binDirectory = createFakeShellcheck(directory);
    const argsFile = path.join(directory, "args.json");
    mkdirSync(path.join(project, ".git"), { recursive: true });
    writeFileSync(path.join(directory, ".gitignore"), "project/\n*.sh\n");
    writeFileSync(path.join(project, "keep.sh"), "echo test\n");

    const result = runLint([project], {
      binDirectory,
      SHELLCHECK_ARGS_FILE: argsFile,
    });

    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(argsFile, "utf8"))).toEqual([
      path.join(project, "keep.sh"),
    ]);
  });

  it("warns and succeeds when shellcheck is missing in optional mode", () => {
    const result = runLint(["--optional"], { PATH: "" });

    expect(result.status).toBe(0);
    expect(result.stderr).toContain("warning: shellcheck is not installed");
  });

  it("fails when shellcheck is missing without optional mode", () => {
    const result = runLint(["."], { PATH: "" });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("shellcheck: command not found");
  });

  it("propagates shellcheck's exit code", () => {
    const directory = createTempDirectory();
    const binDirectory = createFakeShellcheck(directory);
    const argsFile = path.join(directory, "args.json");
    const shellFile = path.join(directory, "sample.sh");
    writeFileSync(shellFile, "echo sample\n");

    const result = runLint([shellFile], {
      binDirectory,
      SHELLCHECK_ARGS_FILE: argsFile,
      SHELLCHECK_EXIT_CODE: "2",
    });

    expect(result.status).toBe(2);
  });
});
