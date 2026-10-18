// @vitest-environment jsdom
// QA2: (admin)/error.tsx can't be triggered in e2e while every page is static (progress log
// note 4), so it is checked here. Requirements: ARCH §7.5 (labelled, keyboard reachable,
// 44 px targets, never colour alone), §9 (no error details leak to the screen), Next 16.4
// error.tsx contract (`retry` prop).
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdminError from "./error";

describe("(admin) error boundary", () => {
  it("announces the problem and offers a retry that calls `retry`", () => {
    const retry = vi.fn();
    render(<AdminError error={new Error("boom")} retry={retry} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Something went wrong");
    expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("never shows the error message, stack or digest", () => {
    const error = Object.assign(new Error('relation "ingredients" does not exist s3cr3t'), {
      digest: "DIGEST-123",
    });
    const { container } = render(<AdminError error={error} retry={() => {}} />);
    expect(container.textContent).not.toMatch(/s3cr3t|ingredients|DIGEST-123|at .*\.tsx/);
  });

  it("uses a real button with a 44 px height class and a text label next to the icon", () => {
    render(<AdminError error={null} retry={() => {}} />);
    const button = screen.getByRole("button", { name: "Try again" });
    expect(button.tagName).toBe("BUTTON");
    expect(button.className).toMatch(/\bh-11\b|\bh-12\b|\bsize-11\b/);
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});
