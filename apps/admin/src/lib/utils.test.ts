// QA: shadcn components rely on cn() resolving Tailwind conflicts so a caller's className wins
// (e.g. a smaller height must not silently keep h-11 too). D-19 replaced clsx + tailwind-merge
// with the `cn` package, so check the merge semantics with our custom tokens.
import { describe, expect, it } from "vitest";
import { cn } from "./utils";

const classes = (value: string) => value.split(/\s+/).filter(Boolean).sort();

describe("cn", () => {
  it("drops falsy values like clsx", () => {
    expect(classes(cn("p-2", false, undefined, null, "", "m-1"))).toEqual(["m-1", "p-2"]);
  });

  it("lets the later class win a conflict", () => {
    expect(classes(cn("h-11 px-4", "h-12"))).toEqual(["h-12", "px-4"]);
    expect(classes(cn("bg-primary", "bg-destructive"))).toEqual(["bg-destructive"]);
  });

  it("keeps a custom colour token and a font size together (different groups)", () => {
    expect(classes(cn("text-lg", "text-primary-strong"))).toEqual([
      "text-lg",
      "text-primary-strong",
    ]);
    expect(classes(cn("text-base", "text-muted-foreground"))).toEqual([
      "text-base",
      "text-muted-foreground",
    ]);
  });

  it("resolves conflicts between custom colour tokens", () => {
    expect(classes(cn("text-primary-strong", "text-destructive"))).toEqual(["text-destructive"]);
    expect(classes(cn("bg-success-bg", "bg-warning-bg"))).toEqual(["bg-warning-bg"]);
  });

  it("keeps variant-prefixed classes separate from the base class", () => {
    expect(classes(cn("bg-primary hover:bg-primary-hover", "bg-secondary"))).toEqual([
      "bg-secondary",
      "hover:bg-primary-hover",
    ]);
  });
});
