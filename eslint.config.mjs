import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";

// Literal colours. Colours come from the tokens in src/app/globals.css only (ARCHITECTURE §7.2).
const HEX = "/#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\\b/";
// Arbitrary Tailwind colour values: bg-[color:…], text-[rgb(…)], etc.
const ARBITRARY_COLOUR = "/\\[(?:color:|rgba?\\(|hsla?\\(|oklch\\(|oklab\\(|hwb\\()/";
// CSS colour functions used directly, e.g. style={{ color: "rgb(0 0 0)" }}.
const CSS_COLOUR_FUNCTION = "/^\\s*(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\\(/";
// Tailwind palette colours (bg-pink-500, text-white, ring-black/50…) bypass the tokens.
const PALETTE =
  "/(?:^|[\\s:])(?:bg|text|border(?:-[trblxy])?|ring|ring-offset|outline|fill|stroke|from|via|to|decoration|shadow|accent|caret|divide|placeholder|inset-shadow)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3})(?:\\/\\d+)?(?=$|[\\s\"'])/";
const colourMessage =
  "Use a colour token from globals.css (e.g. bg-primary), not a literal colour. See ARCHITECTURE §7.2.";
// In-page links such as href="#add" look like hex colours; they are allowed.
const notHref = ":not(JSXAttribute[name.name='href'] > Literal)";
const colourRules = [HEX, ARBITRARY_COLOUR, CSS_COLOUR_FUNCTION, PALETTE].flatMap((pattern) => [
  { selector: `Literal[value=${pattern}]${notHref}`, message: colourMessage },
  { selector: `TemplateElement[value.raw=${pattern}]`, message: colourMessage },
]);

// Prisma is used only in queries.ts / service.ts and a few infrastructure folders (CLAUDE.md).
const prismaMessage =
  "Prisma is only used in features/*/queries.ts, features/*/service.ts, lib/db.ts, prisma/, scripts/ and tests/.";
const PRISMA_MODULE = "/(?:^@prisma\\/|generated\\/prisma|(?:^@\\/|\\/)lib\\/db$)/";
const prismaImports = {
  patterns: [
    {
      group: ["@prisma/*", "**/generated/prisma", "**/generated/prisma/*", "@/lib/db", "**/lib/db"],
      message: prismaMessage,
    },
  ],
};
const prismaDynamicImport = {
  selector: `ImportExpression[source.value=${PRISMA_MODULE}]`,
  message: prismaMessage,
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  tseslint.configs.strict,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
    "src/generated/**",
  ]),
  {
    rules: {
      "no-restricted-properties": [
        "error",
        { property: "$queryRawUnsafe", message: "Use the tagged-template $queryRaw instead." },
        { property: "$executeRawUnsafe", message: "Use the tagged-template $executeRaw instead." },
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    // brand.ts holds the two colours that metadata needs outside CSS.
    ignores: [
      "src/lib/brand.ts",
      "src/features/*/queries.ts",
      "src/features/*/service.ts",
      "src/lib/db.ts",
    ],
    rules: {
      "no-restricted-imports": ["error", prismaImports],
      "no-restricted-syntax": ["error", ...colourRules, prismaDynamicImport],
    },
  },
  {
    files: ["src/**/*.calc.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "parseFloat", message: "Use Decimal (lib/decimal) for domain maths." },
        { name: "parseInt", message: "Use Decimal (lib/decimal) for domain maths." },
        { name: "Number", message: "Use Decimal (lib/decimal) for domain maths." },
      ],
    },
  },
]);
