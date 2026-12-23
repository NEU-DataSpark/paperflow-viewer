import { defineConfig } from "vite-plus"

export default defineConfig({
  fmt: {
    semi: false,
    printWidth: 200,
    ignorePatterns: ["**/*.md", "**/*.json", "**/*.yaml", "**/*.yml", "**/*.html", "pnpm-lock.yaml", "src/study/generated/**"],
  },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true },
  },
})
