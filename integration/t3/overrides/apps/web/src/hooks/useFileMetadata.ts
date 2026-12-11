import { type ThreadRef } from "@t3tools/contracts/single-server";
import { AuthFilesystemReadScope } from "@t3tools/contracts/single-server";
import {
  parseFileUrlHref,
  resolvePathLinkTarget,
  splitFilePathPosition,
} from "@t3tools/shared/fileLinks";
import {
  isAbsolutePath,
  isNetworkPath,
  normalizeProjectPathForComparison,
} from "@t3tools/shared/path";
import { safeDecodeURIComponent } from "@t3tools/shared/markdownLinks";
import { useContext } from "react";
import { useServerScope } from "../state/session";
import { projectCommands } from "../state/projects";
import { useServerQuery } from "../state/query";
import { FileMetadataThreadContext } from "./FileMetadataThreadProvider";
export function getFileMetadataQueryAtom(path: string, cwd?: string, threadRef?: ThreadRef | null) {
  const uri = /^file:\/\//iu.test(path) ? parseFileUrlHref(path) : null;
  const hostPath = splitFilePathPosition(path).path;
  const targetPath = normalizeProjectPathForComparison(
    uri
      ? safeDecodeURIComponent(uri.path)
      : hostPath.startsWith("~/") || !cwd
        ? hostPath
        : resolvePathLinkTarget(hostPath, cwd),
  );
  const absolute = isAbsolutePath(targetPath) || targetPath.startsWith("~/");
  return (
    // Servers stat what they are asked about, and a network path leaks the
    // Windows user's NTLM credentials to its host before any chip is clicked.
    absolute && !isNetworkPath(targetPath) && targetPath.length <= 512
      ? projectCommands.fileMetadata({
          path: targetPath,
          ...(threadRef ? { threadId: threadRef.threadId } : {}),
        })
      : null
  );
}
export function useFileMetadata(path: string, cwd?: string) {
  const canRead = useServerScope(AuthFilesystemReadScope);
  const threadRef = useContext(FileMetadataThreadContext);
  return useServerQuery(canRead ? getFileMetadataQueryAtom(path, cwd, threadRef) : null).data;
}
