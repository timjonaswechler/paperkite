import { assistantCitationsToPlainText } from "@t3tools/shared/single-server/assistantCitations";
import { replaceComposerContextReferences } from "@t3tools/shared/single-server/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import { T, useGT } from "gt-react";
import { SquarePenIcon } from "lucide-react";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import type { ComposerThreadDraftState } from "../composerDraftStore";

export const draftSurfaceClassName = "bg-warning/4 hover:bg-warning/8";
export const draftPenClassName = "size-3 shrink-0 text-warning-foreground";

// Keep the sidebar and the application list in sync, including rich text and attachments.
export function useDraftPreview(value: ComposerThreadDraftState | null) {
  const gt = useGT();
  if (!value) return "";
  const composer = value;
  const promptPreview =
    assistantCitationsToPlainText(
      composerFileLinksToPlainText(
        replaceComposerContextReferences(composer.prompt, (occurrence) => occurrence.label),
      ),
    )
      .trim()
      .split("\n", 1)[0] ?? "";
  // images mirrors persistedAttachments once rehydration finishes; before
  // that only the persisted list is populated, hence max not sum.
  const attachmentCount =
    Math.max(composer.images.length, composer.persistedAttachments.length) +
    composer.files.length +
    composer.terminalContexts.length +
    composer.previewAnnotations.length +
    composer.reviewComments.length +
    composer.threadContexts.length +
    (composer.replyTo ? 1 : 0);
  return promptPreview.length > 0
    ? promptPreview
    : gt("{count, plural, one {{count} attachment} other {{count} attachments}}", {
        count: attachmentCount,
      });
}

export function DraftIndicator({ testId }: { testId?: string }) {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="img"
            aria-label={gt("Unsent draft")}
            data-testid={testId}
            className="inline-flex shrink-0 items-center"
          />
        }
      >
        <SquarePenIcon aria-hidden className={draftPenClassName} />
      </TooltipTrigger>
      <TooltipPopup side="top">
        <T>Unsent draft</T>
      </TooltipPopup>
    </Tooltip>
  );
}
