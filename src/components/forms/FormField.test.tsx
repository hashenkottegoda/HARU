// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Input } from "@/components/ui/input";
import { FormField } from "./FormField";

describe("FormField", () => {
  it("labels the control and links its hint", () => {
    render(
      <FormField id="name" label="Name" description="As printed on the pack.">
        {(control) => <Input {...control} />}
      </FormField>,
    );
    const input = screen.getByLabelText("Name");
    expect(input.getAttribute("aria-describedby")).toBe("name-description");
    expect(input.getAttribute("aria-invalid")).toBeNull();
    expect(screen.getByText("As printed on the pack.").id).toBe("name-description");
  });

  it("links the error with aria-describedby and marks the control invalid", () => {
    render(
      <FormField
        id="qty"
        label="Quantity"
        description="In grams."
        error="Enter a quantity above 0."
      >
        {(control) => <Input {...control} />}
      </FormField>,
    );
    const input = screen.getByLabelText("Quantity");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe("qty-description qty-error");
    expect(screen.getByText("Enter a quantity above 0.").id).toBe("qty-error");
  });

  it("marks optional fields in the label text, not by colour", () => {
    render(
      <FormField id="notes" label="Notes" optional>
        {(control) => <Input {...control} />}
      </FormField>,
    );
    expect(screen.getByLabelText("Notes (optional)")).toBeTruthy();
  });
});
