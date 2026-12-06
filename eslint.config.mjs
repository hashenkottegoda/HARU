import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";

// One ESLint config for the whole monorepo (docs/STRUCTURE_AND_STACK.md). The same rules apply to
// both apps: colours only from tokens, Prisma only in queries/service files, raw SQL only as a
// tagged template, no number maths in *.calc.ts.

// Literal colours. Colours come from the tokens in each app's src/app/globals.css only
// (ARCHITECTURE §7.2).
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
// CSS named colours (red, white…). Cookie names such as "Chocolate" are fine as text, so names
// are only flagged in colour positions: arbitrary Tailwind values, colour attributes and style keys.
const NAMED =
  "lightgoldenrodyellow|mediumspringgreen|mediumaquamarine|mediumslateblue|mediumturquoise|mediumvioletred|blanchedalmond|cornflowerblue|darkolivegreen|lightslategray|lightslategrey|lightsteelblue|mediumseagreen|darkgoldenrod|darkslateblue|darkslategray|darkslategrey|darkturquoise|lavenderblush|lightseagreen|palegoldenrod|paleturquoise|palevioletred|rebeccapurple|antiquewhite|darkseagreen|lemonchiffon|lightskyblue|mediumorchid|mediumpurple|midnightblue|darkmagenta|deepskyblue|floralwhite|forestgreen|greenyellow|lightsalmon|lightyellow|navajowhite|saddlebrown|springgreen|yellowgreen|aquamarine|blueviolet|chartreuse|darkorange|darkorchid|darksalmon|darkviolet|dodgerblue|ghostwhite|lightcoral|lightgreen|mediumblue|papayawhip|powderblue|sandybrown|whitesmoke|aliceblue|burlywood|cadetblue|chocolate|darkgreen|darkkhaki|firebrick|gainsboro|goldenrod|indianred|lawngreen|lightblue|lightcyan|lightgray|lightgrey|lightpink|limegreen|mintcream|mistyrose|olivedrab|orangered|palegreen|peachpuff|rosybrown|royalblue|slateblue|slategray|slategrey|steelblue|turquoise|cornsilk|darkblue|darkcyan|darkgray|darkgrey|deeppink|honeydew|lavender|moccasin|seagreen|seashell|crimson|darkred|dimgray|dimgrey|fuchsia|hotpink|magenta|oldlace|skyblue|thistle|bisque|indigo|maroon|orange|orchid|purple|salmon|sienna|silver|tomato|violet|yellow|azure|beige|black|brown|coral|green|ivory|khaki|linen|olive|wheat|white|aqua|blue|cyan|gold|gray|grey|lime|navy|peru|pink|plum|snow|teal|red|tan";
const ARBITRARY_NAMED_COLOUR = `/\\[(?:color:)?(?:${NAMED})\\]/i`;
const NAMED_COLOUR_VALUE = `/(?:^|\\s)(?:${NAMED})(?:$|\\s)/i`;
const COLOUR_ATTRIBUTE = "/^(?:fill|stroke|color|stopColor|floodColor|lightingColor)$/";
const COLOUR_STYLE_KEY =
  "/(?:[cC]olor$|^(?:fill|stroke|background|border|outline|boxShadow|textShadow|textDecoration)$)/";
const colourRules = [
  ...[HEX, ARBITRARY_COLOUR, CSS_COLOUR_FUNCTION, PALETTE, ARBITRARY_NAMED_COLOUR].flatMap(
    (pattern) => [
      { selector: `Literal[value=${pattern}]${notHref}`, message: colourMessage },
      { selector: `TemplateElement[value.raw=${pattern}]`, message: colourMessage },
    ],
  ),
  {
    selector: `JSXAttribute[name.name=${COLOUR_ATTRIBUTE}] > Literal[value=${NAMED_COLOUR_VALUE}]`,
    message: colourMessage,
  },
  {
    selector: `Property[key.name=${COLOUR_STYLE_KEY}] > Literal[value=${NAMED_COLOUR_VALUE}]`,
    message: colourMessage,
  },
];

// Prisma is used only in queries.ts / service.ts and a few infrastructure folders (CLAUDE.md).
// lib/auth/auth.ts is allowed by name (Better Auth's adapter needs the client), not the folder.
const prismaMessage =
  "Prisma is only used in features/*/queries.ts, features/*/service.ts, lib/db.ts, lib/auth/auth.ts, packages/db, scripts/ and tests/.";
const PRISMA_MODULE =
  "/(?:^@prisma\\/|^@haru\\/db$|generated\\/prisma|(?:^@\\/|\\/)lib\\/db$|^\\.\\.?\\/db$)/";
const prismaImports = {
  patterns: [
    {
      group: [
        "@haru/db",
        "@prisma/*",
        "**/generated/prisma",
        "**/generated/prisma/*",
        "@/lib/db",
        "**/lib/db",
        "./db",
        "../db",
      ],
      message: prismaMessage,
    },
  ],
};
const prismaDynamicImports = [
  { selector: `ImportExpression[source.value=${PRISMA_MODULE}]`, message: prismaMessage },
  {
    selector: `ImportExpression > TemplateLiteral > TemplateElement[value.raw=${PRISMA_MODULE}]`,
    message: prismaMessage,
  },
];

// Raw SQL only as a tagged template, so Prisma parameterises every value (CLAUDE.md "Security
// rules"). Prisma.raw() splices an unescaped string in, which is $queryRawUnsafe by another name.
const rawSqlMessage = "Use $queryRaw/$executeRaw only as a tagged template: db.$queryRaw`…`.";
const rawSqlCalls = [
  {
    selector: "CallExpression[callee.property.name=/^\\$(?:queryRaw|executeRaw)$/]",
    message: rawSqlMessage,
  },
];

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
    "**/.next/**",
    "**/next-env.d.ts",
    "**/coverage/**",
    "**/playwright-report/**",
    "**/test-results/**",
    "packages/db/src/generated/**",
  ]),
  // Next's own rules need to know where each app lives.
  { settings: { next: { rootDir: ["apps/*/"] } } },
  {
    rules: {
      "no-restricted-properties": [
        "error",
        { property: "$queryRawUnsafe", message: "Use the tagged-template $queryRaw instead." },
        { property: "$executeRawUnsafe", message: "Use the tagged-template $executeRaw instead." },
        {
          object: "Prisma",
          property: "raw",
          message: "Prisma.raw() is not escaped. Pass values through the tagged template.",
        },
      ],
      "no-restricted-syntax": ["error", ...rawSqlCalls],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["apps/*/src/**/*.{ts,tsx}"],
    // brand.ts holds the two colours that metadata needs outside CSS.
    ignores: [
      "apps/*/src/lib/brand.ts",
      "apps/*/src/features/*/queries.ts",
      "apps/*/src/features/*/service.ts",
      "apps/*/src/lib/db.ts",
      "apps/admin/src/lib/auth/auth.ts",
    ],
    rules: {
      "no-restricted-imports": ["error", prismaImports],
      // Repeats rawSqlCalls: a later no-restricted-syntax replaces the earlier one.
      "no-restricted-syntax": ["error", ...colourRules, ...prismaDynamicImports, ...rawSqlCalls],
    },
  },
  {
    files: ["apps/*/src/**/*.calc.ts", "packages/domain/src/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "parseFloat", message: "Use Decimal (@haru/domain/decimal) for domain maths." },
        { name: "parseInt", message: "Use Decimal (@haru/domain/decimal) for domain maths." },
        { name: "Number", message: "Use Decimal (@haru/domain/decimal) for domain maths." },
      ],
    },
  },
]);
