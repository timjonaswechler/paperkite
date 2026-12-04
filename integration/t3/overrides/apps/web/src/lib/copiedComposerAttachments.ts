// The latest copy owns its files until replaced, independently of source draft cleanup.
let latestCopy: ReadonlyMap<string, File> = new Map();

export function rememberCopiedComposerAttachments(files: ReadonlyMap<string, File>): void {
  latestCopy = new Map(files);
}

export function copiedComposerAttachmentFile(attachmentId: string): File | undefined {
  return latestCopy.get(attachmentId);
}
