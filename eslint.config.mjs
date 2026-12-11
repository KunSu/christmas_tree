import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // The v1.0 3D scene predates the React Compiler rules. Rewriting it to pass
  // them risks how the tree looks, so these files only warn; new code is held
  // to the rules as errors. Remove a file from the list once it is fixed.
  {
    files: [
      "src/components/Experience.tsx",
      "src/components/Foliage.tsx",
      "src/components/InstancedGifts.tsx",
      "src/components/Ornaments.tsx",
      "src/components/ParticleTree.tsx",
      "src/components/PhotoItem.tsx",
      "src/components/Snowfall.tsx",
      "src/components/Snowflake.tsx",
      "src/components/VisionLayer.tsx",
      "src/components/WebGLFallback.tsx",
      "src/store/useGestureStore.ts",
      "src/utils/positions.ts",
    ],
    rules: {
      "react-hooks/purity": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-namespace": "warn",
      "@typescript-eslint/ban-ts-comment": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
