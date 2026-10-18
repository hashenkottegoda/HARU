"use client";

import { archiveIngredient, archivePurchaseOption } from "../actions";
import { ArchiveButton } from "@/components/forms/ArchiveButton";

export function ArchiveIngredientButton(props: {
  ingredientId: string;
  name: string;
  archived: boolean;
}) {
  return (
    <ArchiveButton
      archived={props.archived}
      itemLabel={props.name}
      onToggle={(archived) => archiveIngredient({ ingredientId: props.ingredientId, archived })}
    />
  );
}

export function ArchiveOptionButton(props: { optionId: string; label: string; archived: boolean }) {
  return (
    <ArchiveButton
      archived={props.archived}
      itemLabel={props.label}
      onToggle={(archived) => archivePurchaseOption({ optionId: props.optionId, archived })}
    />
  );
}
