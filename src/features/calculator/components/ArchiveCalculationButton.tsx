"use client";

import { ArchiveButton } from "@/components/forms/ArchiveButton";
import { archiveCalculation } from "../actions";

export function ArchiveCalculationButton(props: {
  calculationId: string;
  label: string;
  archived: boolean;
}) {
  return (
    <ArchiveButton
      archived={props.archived}
      itemLabel={props.label}
      onToggle={(archived) => archiveCalculation({ calculationId: props.calculationId, archived })}
    />
  );
}
