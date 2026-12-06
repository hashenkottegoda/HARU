import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export type Column<T> = {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Numbers are right-aligned with tabular figures. */
  numeric?: boolean;
};

type ResponsiveTableProps<T> = {
  /** Describes the table for screen readers (visually hidden). */
  caption: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  getRowKey: (row: T) => string;
  /** Shown instead of the table when there are no rows. */
  empty?: ReactNode;
};

/**
 * One set of column definitions, two layouts (ARCHITECTURE §7.4): a table from 768 px,
 * and a list of cards below it. The first column is the card title.
 */
export function ResponsiveTable<T>({
  caption,
  columns,
  rows,
  getRowKey,
  empty,
}: ResponsiveTableProps<T>) {
  if (rows.length === 0 && empty) return <>{empty}</>;

  const [titleColumn, ...detailColumns] = columns;

  return (
    <>
      <div className="hidden rounded-xl border bg-card md:block">
        <Table scrollLabel={caption}>
          <TableCaption className="sr-only">{caption}</TableCaption>
          <TableHeader className="bg-muted">
            <TableRow>
              {columns.map((column) => (
                <TableHead
                  key={column.key}
                  scope="col"
                  className={cn(column.numeric && "text-right")}
                >
                  {column.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={getRowKey(row)}>
                {columns.map((column) => (
                  <TableCell
                    key={column.key}
                    className={cn(
                      "whitespace-normal",
                      column.numeric && "text-right whitespace-nowrap tabular-nums",
                    )}
                  >
                    {column.cell(row)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul aria-label={caption} className="flex flex-col gap-3 md:hidden">
        {rows.map((row) => (
          <li key={getRowKey(row)} className="rounded-xl border bg-card p-4">
            {titleColumn && (
              <div className="font-semibold break-words">{titleColumn.cell(row)}</div>
            )}
            <dl className="mt-2 flex flex-col gap-1.5">
              {detailColumns.map((column) => (
                <div key={column.key} className="flex items-baseline justify-between gap-4">
                  <dt className="text-sm text-muted-foreground">{column.header}</dt>
                  <dd
                    className={cn(
                      "min-w-0 text-right break-words",
                      column.numeric && "tabular-nums",
                    )}
                  >
                    {column.cell(row)}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
