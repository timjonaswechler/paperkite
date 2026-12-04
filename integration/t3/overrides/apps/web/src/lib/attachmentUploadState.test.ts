import { describe, expect, it } from "vite-plus/test";
import { attachmentUploadBlockReason, type AttachmentUploadState } from "./attachmentUploadState";

describe("attachmentUploadBlockReason", () => {
  it("requires the actual attachment to finish, without accepting another ready attachment", () => {
    const uploadsByImageId: Record<string, AttachmentUploadState> = {
      ready: { status: "ready", attachmentId: "pending-ready" },
      failed: { status: "failed", reason: "retryable" },
      uploading: { status: "uploading", progress: 0.2 },
    };
    expect(
      attachmentUploadBlockReason({ imageIds: ["ready", "failed"], uploadsByImageId }),
    ).toBeNull();
    expect(attachmentUploadBlockReason({ imageIds: ["missing"], uploadsByImageId })).toBe(
      "Attachment still uploading",
    );
    expect(
      attachmentUploadBlockReason({ imageIds: ["missing", "uploading"], uploadsByImageId }),
    ).toBe("Attachments still uploading");
  });
});
