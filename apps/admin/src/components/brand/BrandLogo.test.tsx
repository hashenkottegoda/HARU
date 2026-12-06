// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BrandLogo } from "./BrandLogo";

describe("BrandLogo", () => {
  it('has alt="HARU Cookies" by default', () => {
    render(<BrandLogo />);
    expect(screen.getByRole("img", { name: "HARU Cookies" })).toBeTruthy();
  });

  it('has alt="" when decorative', () => {
    const { container } = render(<BrandLogo decorative />);
    const img = container.querySelector("img");
    expect(img?.getAttribute("alt")).toBe("");
    expect(screen.queryByRole("img", { name: "HARU Cookies" })).toBeNull();
  });

  it("renders a square at the requested size", () => {
    const { container } = render(<BrandLogo size="xl" />);
    const img = container.querySelector("img");
    expect(img?.getAttribute("width")).toBe("160");
    expect(img?.getAttribute("height")).toBe("160");
  });

  it("uses the full lettered logo by default and the cookie mark on request", () => {
    const { container } = render(
      <>
        <BrandLogo />
        <BrandLogo variant="mark" />
      </>,
    );
    const [full, mark] = Array.from(container.querySelectorAll("img"));
    expect(decodeURIComponent(full?.getAttribute("src") ?? "")).toContain("/brand/logo-512.png");
    expect(decodeURIComponent(mark?.getAttribute("src") ?? "")).toContain("/brand/mark-256.png");
  });

  it("draws the stacked logo at its own portrait proportions, size setting the height", () => {
    const { container } = render(<BrandLogo variant="stacked" size="xl" />);
    const img = container.querySelector("img");
    expect(decodeURIComponent(img?.getAttribute("src") ?? "")).toContain(
      "/brand/logo-full-480.png",
    );
    expect(img?.getAttribute("height")).toBe("160");
    expect(img?.getAttribute("width")).toBe("141"); // 160 × 480 / 543
  });
});
