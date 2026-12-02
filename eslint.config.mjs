import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // C# door-access agent (bin/obj/publish are huge and not JS).
    "access-agent/**",
    // Attendance agent (own toolchain) and local git worktrees.
    "attendance-agent/**",
    ".worktrees/**",
  ]),
]);

export default eslintConfig;
