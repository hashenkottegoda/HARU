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
});
