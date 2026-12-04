import {
  formatAttachmentUploadProgress,
  type AttachmentUploadState,
} from "../lib/attachmentUploadState";
import { useDelayedStatus } from "./useDelayedStatus";
export function useAttachmentUploadProgress(
  key: string,
  upload: AttachmentUploadState | undefined,
) {
  const uploading = upload?.status === "uploading";
  const shown = useDelayedStatus(
    `${key}:${uploading ? "uploading" : "idle"}`,
    uploading ? true : null,
    150,
  );
  return uploading && shown ? formatAttachmentUploadProgress(upload.progress) : null;
}
