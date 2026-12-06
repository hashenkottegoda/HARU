import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findRepoRoot } from "./repo-root";

const REPO = path.resolve(import.meta.dirname, "../../../..");

describe("findRepoRoot", () => {
  it("finds the folder holding pnpm-workspace.yaml from inside the repo", () => {
    expect(findRepoRoot(import.meta.dirname)).toBe(REPO);
    expect(findRepoRoot(REPO)).toBe(REPO);
  });

  it("falls back to the start folder outside any workspace", () => {
    const outside = mkdtempSync(path.join(tmpdir(), "haru-no-repo-"));
    try {
      expect(findRepoRoot(outside)).toBe(path.resolve(outside));
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
