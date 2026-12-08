import type { ESLint } from "eslint";
import { defineConfig, includeIgnoreFile } from "eslint/config";
import globals from "globals";
import js from "@eslint/js";
import ts from "typescript-eslint";
import css from "@eslint/css";
import shell from "@eslint/shell";
import json from "@eslint/json";
import yaml from "eslint-plugin-yml";
import markdown from "@eslint/markdown";
import vitest from "@vitest/eslint-plugin";
import prettier from "eslint-config-prettier";
import jsonschema from "eslint-plugin-json-schema-validator";

export default defineConfig([
  includeIgnoreFile(`${import.meta.dirname}/.gitignore`),
  {
    ignores: [
      ".agents/",
      "*-lock.*",
      "*.lock",
      "CHANGELOG.md",
    ],
  },
  {
    files: ["**/*.{js,mjs,cjs,ts,mts,cts}"],
    plugins: { js },
    extends: [
      "js/recommended",
      ts.configs.recommended,
    ],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    files: ["**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts}"],
    plugins: { vitest },
    extends: ["vitest/recommended"],
  },
  {
    files: ["**/*.json"],
    plugins: { json, jsonschema },
    language: "json/json",
    extends: [
      "json/recommended",
      "jsonschema/recommended",
    ],
  },
  {
    files: ["**/*.jsonc"],
    plugins: { json, jsonschema },
    language: "json/jsonc",
    extends: [
      "json/recommended",
      "jsonschema/recommended",
    ],
  },
  {
    files: ["**/*.json5"],
    plugins: { json, jsonschema },
    language: "json/json5",
    extends: [
      "json/recommended",
      "jsonschema/recommended",
    ],
  },
  {
    files: ["**/*.y?(a)ml"],
    plugins: { yaml, jsonschema },
    language: "yaml/yaml",
    extends: [
      "yaml/recommended",
      "jsonschema/recommended",
    ],
  },
  {
    files: ["**/*.md"],
    plugins: { markdown },
    language: "markdown/gfm",
    extends: ["markdown/recommended"],
  },
  {
    files: ["**/*.css"],
    plugins: { css },
    language: "css/css",
    extends: ["css/recommended"],
  },
  {
    files: ["**/*.{sh,bash}"],
    plugins: { shell: shell as unknown as ESLint.Plugin },
    language: "shell/bash",
    extends: ["shell/recommended"],
  },
  prettier,
]);
