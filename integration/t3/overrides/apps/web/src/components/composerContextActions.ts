import type { ProjectId } from "@t3tools/contracts/single-server";
import { createContext } from "react";
export interface ComposerContextActions {
  cwd?: string | undefined;
  projectId?: ProjectId | undefined;
  expandImage: (imageId: string) => void;
  expandVideo: (fileId: string) => void;
  openFile: (fileId: string) => void;
  openMention: (path: string) => void;
}
export const ComposerContextActionsContext = createContext<ComposerContextActions>({
  expandImage: () => {},
  expandVideo: () => {},
  openFile: () => {},
  openMention: () => {},
});
