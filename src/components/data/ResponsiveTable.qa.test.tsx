// @vitest-environment jsdom
// QA: ARCH §7.4 "Wide ... tables that must stay tabular scroll inside their own overflow-x-auto
// region, with a visible shadow/fade affordance and tabindex="0" + aria-label", and §7.3/§7.4
// "numeric cells use tabular-nums and are right-aligned".
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ResponsiveTable, type Column } from "./ResponsiveTable";

type Row = { id: string; name: string; qty: string; value: string };
const rows: Row[] = [{ id: "1", name: "Butter", qty: "1,500", value: "Rs. 3,200.00" }];
const columns: Column<Row>[] = [
  { key: "name", header: "Name", cell: (r) => r.name },
  { key: "qty", header: "Stock", cell: (r) => r.qty, numeric: true },
  { key: "value", header: "Value", cell: (r) => r.value, numeric: true },
];

function renderTable() {
  return render(
    <ResponsiveTable caption="Ingredients" columns={columns} rows={rows} getRowKey={(r) => r.id} />,
  );
}

describe("ResponsiveTable (QA)", () => {
  it("makes the table's horizontal scroll region keyboard focusable and labelled", () => {
    renderTable();
    const table = screen.getByRole("table", { name: "Ingredients" });
    const scroller = table.closest<HTMLElement>(".overflow-x-auto");
    expect(scroller, "the table sits in its own overflow-x-auto region").not.toBeNull();
    expect(scroller?.getAttribute("tabindex")).toBe("0");
    expect(
      scroller?.getAttribute("aria-label") ?? scroller?.getAttribute("aria-labelledby"),
    ).toBeTruthy();
  });

  it("right-aligns every numeric header and cell with tabular figures", () => {
    renderTable();
    const table = screen.getByRole("table");
    for (const name of ["Stock", "Value"]) {
      expect(within(table).getByRole("columnheader", { name }).className).toContain("text-right");
    }
    for (const name of ["1,500", "Rs. 3,200.00"]) {
      const cell = within(table).getByRole("cell", { name });
      expect(cell.className).toContain("text-right");
      expect(cell.className).toContain("tabular-nums");
    }
    expect(within(table).getByRole("cell", { name: "Butter" }).className).not.toContain(
      "text-right",
    );
  });

  it("uses scope=col on headers and the same caption for the card list", () => {
    renderTable();
    for (const header of screen.getAllByRole("columnheader")) {
      expect(header.getAttribute("scope")).toBe("col");
    }
    const cards = screen.getByRole("list", { name: "Ingredients" });
    const card = within(cards).getByRole("listitem");
    // Every non-title column appears in the card with its header as the term.
    expect(within(card).getByText("Stock").tagName).toBe("DT");
    expect(within(card).getByText("Rs. 3,200.00").tagName).toBe("DD");
  });
});
