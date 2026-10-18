"use client";

import { ArchiveButton } from "@/components/forms/ArchiveButton";
import { archiveCookieType } from "../actions";

export function ArchiveCookieTypeButton(props: {
  recipeId: string;
  name: string;
  archived: boolean;
}) {
  return (
    <ArchiveButton
      archived={props.archived}
      itemLabel={props.name}
      onToggle={(archived) => archiveCookieType({ recipeId: props.recipeId, archived })}
    />
  );
}
