import { isWorkspacePreviewEntryPath } from "@t3tools/shared/filePreview";
import { useGT } from "gt-react";
import { ArrowLeftIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { RightPanelSheet } from "../components/RightPanelSheet";
import { RightPanelMaximizeControl } from "../components/chat/PanelLayoutControls";
import { AttachmentFilePreview } from "../components/files/AttachmentFilePreview";
import FileBrowserPanel from "../components/files/FileBrowserPanel";
import { FileExplorerPane } from "../components/files/FileExplorerPane";
import { FileSurfaceAction } from "../components/files/fileSurfaceChrome";

export default function ApplicationFiles({
  cwd,
  company,
  mobile,
  onClose,
}: {
  cwd: string;
  company: string;
  mobile: boolean;
  onClose: () => void;
}) {
  const gt = useGT();
  const [path, setPath] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  const content = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-[var(--workspace-topbar-height)] shrink-0 items-center gap-1 border-b px-3">
        {path && (
          <FileSurfaceAction label={gt("Back")} onPress={() => setPath(null)}>
            <ArrowLeftIcon className="size-4" />
          </FileSurfaceAction>
        )}
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{gt("File explorer")}</span>
        {!mobile && (
          <RightPanelMaximizeControl
            maximized={maximized}
            onToggle={() => setMaximized(!maximized)}
          />
        )}
        <FileSurfaceAction label={gt("Close")} onPress={onClose}>
          <XIcon className="size-4" />
        </FileSurfaceAction>
      </div>
      {path ? (
        <AttachmentFilePreview
          name={path}
          origin={company}
          mimeType="application/octet-stream"
          sizeBytes={0}
          asset={{
            resource: {
              _tag: "draft-workspace-file",
              cwd,
              path,
              ...(isWorkspacePreviewEntryPath(path) ? {} : { disposition: "attachment" as const }),
            },
          }}
        />
      ) : (
        <FileBrowserPanel
          cwd={cwd}
          projectName={company}
          selectedPath={null}
          selectedPathRevealId={0}
          onOpenFile={setPath}
          workspaceMutationId={null}
        />
      )}
    </div>
  );
  if (mobile)
    return (
      <RightPanelSheet open animationDurationMs={150} onClose={onClose}>
        {content}
      </RightPanelSheet>
    );
  if (maximized) return <div className="fixed inset-0 z-60 flex bg-background">{content}</div>;
  return (
    <FileExplorerPane
      resizable
      defaultWidth={340}
      minWidth={265}
      storageKey="paperkite.applicationFilesWidth"
    >
      {content}
    </FileExplorerPane>
  );
}
