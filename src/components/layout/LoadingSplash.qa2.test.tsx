// @vitest-environment jsdom
// QA2: ARCH §7.1 "Loading splash (app/loading.tsx, (admin)/loading.tsx): lg logo, with a gentle
// pulse that respects prefers-reduced-motion"; §7.5 status announcements. The splash can't be
// triggered in e2e while pages are static (progress log note 4).
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AdminLoading from "@/app/(admin)/loading";
import RootLoading from "@/app/loading";
import { LoadingSplash } from "./LoadingSplash";

describe("LoadingSplash", () => {
  it("is a status region with a text label", () => {
    render(<LoadingSplash />);
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Loading");
  });

  it("shows the lg (120 px) logo, pulsing only without reduced motion", () => {
    const { container } = render(<LoadingSplash />);
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toContain("logo");
    expect(img?.getAttribute("width")).toBe("120");
    expect(img?.className).toContain("animate-pulse");
    expect(img?.className).toContain("motion-reduce:animate-none");
  });

  it("is used by both loading.tsx files, and the root one provides a main landmark", () => {
    const admin = render(<AdminLoading />);
    expect(admin.getByRole("status")).toBeTruthy();
    expect(admin.queryByRole("main")).toBeNull(); // the admin shell already has <main>
    admin.unmount();

    const root = render(<RootLoading />);
    expect(root.getByRole("main")).toBeTruthy();
    expect(root.getByRole("status")).toBeTruthy();
  });
});
