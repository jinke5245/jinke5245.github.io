import { type Config } from "prettier";

export default {
  plugins: [
    "prettier-plugin-astro",
    "prettier-plugin-sh",
    "prettier-plugin-multiline-arrays",
  ],
  overrides: [],
  multilineArraysWrapThreshold: 1,
} satisfies Config;
