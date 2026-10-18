// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ResponsiveTable, type Column } from "./ResponsiveTable";

type Row = { id: string; name: string; qty: string };
const rows: Row[] = [
  { id: "1", name: "Butter", qty: "1,500" },
  { id: "2", name: "Eggs", qty: "12" },
];
const columns: Column<Row>[] = [
  { key: "name", header: "Name", cell: (row) => row.name },
  { key: "qty", header: "Stock", cell: (row) => row.qty, numeric: true },
];

describe("ResponsiveTable", () => {
  it("renders the same rows as a table and as cards", () => {
    render(
      <ResponsiveTable
        caption="Ingredients"
        columns={columns}
        rows={rows}
        getRowKey={(r) => r.id}
      />,
    );

    const table = screen.getByRole("table", { name: "Ingredients" });
    expect(within(table).getAllByRole("row")).toHaveLength(3); // header + 2
    expect(within(table).getByRole("columnheader", { name: "Stock" }).className).toContain(
      "text-right",
    );

    const cards = screen.getByRole("list", { name: "Ingredients" });
    const items = within(cards).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    const [butter] = items;
    if (!butter) throw new Error("expected a card for Butter");
    expect(within(butter).getByText("Butter")).toBeTruthy();
    expect(within(butter).getByText("1,500").className).toContain("tabular-nums");
  });

  it("right-aligns numeric cells with tabular figures", () => {
    render(
      <ResponsiveTable
        caption="Ingredients"
        columns={columns}
        rows={rows}
        getRowKey={(r) => r.id}
      />,
    );
    const cell = within(screen.getByRole("table")).getByRole("cell", { name: "12" });
    expect(cell.className).toContain("text-right");
    expect(cell.className).toContain("tabular-nums");
  });

  it("shows the empty state when there are no rows", () => {
    render(
      <ResponsiveTable
        caption="Ingredients"
        columns={columns}
        rows={[]}
        getRowKey={(r) => r.id}
        empty={<p>No ingredients yet</p>}
      />,
    );
    expect(screen.getByText("No ingredients yet")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
