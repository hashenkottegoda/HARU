"use client";

import { ArchiveButton } from "@/components/forms/ArchiveButton";
import { archiveRecipeVersion } from "../actions";

/** Archive or restore an old version. The current version can't be archived (D-37). */
export function ArchiveVersionButton(props: {
  versionId: string;
  versionNumber: number;
  archived: boolean;
}) {
  return (
    <ArchiveButton
      archived={props.archived}
      itemLabel={`version ${props.versionNumber}`}
      onToggle={(archived) => archiveRecipeVersion({ versionId: props.versionId, archived })}
    />
  );
}
