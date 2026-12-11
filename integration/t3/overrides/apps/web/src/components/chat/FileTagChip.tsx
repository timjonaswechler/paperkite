import type { ReactNode } from "react";
import { ContextChipLabel } from "../ContextChip";
import { WorkspaceEntryIcon } from "./WorkspaceEntryIcon";
export function FileTagChipContent(props: {
  icon?: ReactNode;
  path: string;
  label: string;
  theme: "light" | "dark";
  cwd?: string | undefined;
}) {
  return (
    <>
      {props.icon ?? <WorkspaceEntryIcon path={props.path} cwd={props.cwd} theme={props.theme} />}
      <ContextChipLabel>{props.label}</ContextChipLabel>
    </>
  );
}
