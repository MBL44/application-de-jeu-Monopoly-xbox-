import { FlatCompat } from "@eslint/eslintrc";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({ baseDirectory: __dirname });

const config = [
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "public/**",
      ".runtime/**",
      "dist/**",
    ],
  },
  ...compat.extends("next/core-web-vitals"),
  {
    rules: {
      "no-console": "off",
    },
  },
];

export default config;
