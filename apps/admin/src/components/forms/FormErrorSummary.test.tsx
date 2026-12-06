// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FormErrorSummary } from "./FormErrorSummary";

describe("FormErrorSummary", () => {
  it("renders nothing without errors", () => {
    const { container } = render(<FormErrorSummary errors={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("takes focus and links each problem to its field", () => {
    render(
      <FormErrorSummary
        errors={[
          { fieldId: "name", label: "Name", message: "Enter a name." },
          { fieldId: "qty", label: "Quantity", message: "Enter a quantity above 0." },
        ]}
      />,
    );
    const heading = screen.getByRole("heading", { name: "Please fix 2 problems" });
    expect(document.activeElement).toBe(heading.parentElement);
    const link = screen.getByRole("link", { name: "Quantity: Enter a quantity above 0." });
    expect(link.getAttribute("href")).toBe("#qty");
  });
});
