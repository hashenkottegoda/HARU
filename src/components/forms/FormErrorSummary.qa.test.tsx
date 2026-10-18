// @vitest-environment jsdom
// QA: ARCH §7.5 "an error summary at the top of long forms that receives focus on a failed
// submit". It must take focus on the failed submit only, never while the user is fixing a field.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FormErrorSummary, type FormErrorItem } from "./FormErrorSummary";

const problems = (): FormErrorItem[] => [
  { fieldId: "name", label: "Name", message: "Enter a name." },
];

function Form({ errors }: { errors: FormErrorItem[] }) {
  return (
    <form>
      <FormErrorSummary errors={errors} />
      <label htmlFor="name">Name</label>
      <input id="name" />
    </form>
  );
}

describe("FormErrorSummary focus", () => {
  it("does not steal focus back when the form re-renders with the same problems", () => {
    // A parent typically builds the array during render (e.g. from RHF formState), so every
    // re-render passes a new array with the same content.
    const { rerender } = render(<Form errors={problems()} />);
    const input = screen.getByLabelText("Name");
    input.focus(); // the user follows the link and starts typing
    expect(document.activeElement).toBe(input);

    rerender(<Form errors={problems()} />);
    expect(document.activeElement).toBe(input);
  });

  it("is labelled by its heading", () => {
    render(<Form errors={problems()} />);
    expect(screen.getByRole("heading", { name: "Please fix 1 problem" })).toBeTruthy();
  });
});
