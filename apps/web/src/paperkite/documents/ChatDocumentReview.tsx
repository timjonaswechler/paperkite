import type {
  DocumentKind,
  DocumentRequest,
  DocumentReview,
  Snapshot,
} from "@paperkite/contracts/documents";
import { chatDocument, withDocumentProposal } from "@paperkite/core/Documents";
import { useGT } from "gt-react";
import {
  createContext,
  useContext,
  useImperativeHandle,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../components/ui/dialog";
import { requestDocument } from "./documentApi";

type Editor = {
  applicationId: string;
  kind: DocumentKind;
  draft: Snapshot;
  dirty: boolean;
  apply: (document: Snapshot) => void;
};

// The editor owns the only writable draft. The banner may outlive that editor.
function makeBridge() {
  let current: Editor | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => current,
    set: (editor: Editor | null) => {
      current = editor;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
const ActiveDocument = createContext<ReturnType<typeof makeBridge> | null>(null);
export function ChatDocumentProvider({ children }: { children: ReactNode }) {
  const [bridge] = useState(makeBridge);
  return <ActiveDocument.Provider value={bridge}>{children}</ActiveDocument.Provider>;
}
export function useChatEditor(editor: Editor | null) {
  const bridge = useContext(ActiveDocument);
  useImperativeHandle<Editor | null, Editor | null>(bridge?.set ?? null, () => editor, [editor]);
}

export function DocumentChanges({
  edits,
}: {
  edits: readonly { key: string; label: string; original: string; text: string }[];
}) {
  return (
    <div className="space-y-5">
      {edits.map((edit) => (
        <section key={edit.key} className="space-y-2 text-sm whitespace-pre-wrap wrap-anywhere">
          <h3 className="font-medium">{edit.label}</h3>
          <del className="block text-muted-foreground">{edit.original}</del>
          <ins className="block no-underline">{edit.text}</ins>
        </section>
      ))}
    </div>
  );
}

type Props = {
  applicationId: string;
  threadId: string;
  reviews: readonly DocumentReview[];
  refresh: () => void;
  disabled: boolean;
};
export function ChatDocumentReview(props: Props) {
  const bridge = useContext(ActiveDocument);
  return bridge ? <ReviewControls {...props} bridge={bridge} /> : null;
}
function ReviewControls({
  applicationId,
  threadId,
  reviews,
  refresh,
  disabled,
  bridge,
}: Props & { bridge: ReturnType<typeof makeBridge> }) {
  const gt = useGT();
  const active = useSyncExternalStore(bridge.subscribe, bridge.read);
  const editor = active?.applicationId === applicationId ? active : null;
  const [selected, select] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const review = reviews.find((r) => r.proposal && r.proposal.id === selected);
  const proposal = review?.proposal;
  const matching = review && editor?.kind === review.kind ? editor : null;
  const updated = proposal && matching ? withDocumentProposal(matching.draft, proposal) : null;
  const label = (kind: DocumentKind) => (kind === "cv" ? gt("CV") : gt("Cover letter"));
  const submit = async (
    request: Extract<
      DocumentRequest,
      { action: "shareDraft" | "withdrawDraft" | "reviewProposal" }
    >,
  ) => {
    setBusy(true);
    setFailed(false);
    const result = await requestDocument(request);
    setBusy(false);
    refresh();
    if (result.type !== "saved") {
      setFailed(true);
      return;
    }
    if (request.action === "reviewProposal" && request.accept) {
      const live = bridge.read();
      if (
        !updated ||
        !matching ||
        live?.draft !== matching.draft ||
        live.kind !== matching.kind ||
        live.applicationId !== applicationId
      ) {
        setFailed(true);
        return;
      }
      live.apply(updated);
    }
    select(null);
  };
  const error = failed && (
    <p role="alert" className="text-sm text-destructive">
      {gt("The document or context changed. Check the current version and try again.")}
    </p>
  );
  const target = { applicationId, threadId };
  const share =
    editor?.dirty && !reviews.some((r) => r.kind === editor.kind)
      ? chatDocument(editor.draft)
      : null;
  if (!reviews.length && !share?.fields.length && !failed) return null;
  return (
    <div className="space-y-2">
      {editor && share?.fields.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy || disabled}
            onClick={() =>
              void submit({ ...target, action: "shareDraft", kind: editor.kind, document: share })
            }
          >
            {gt("Share draft in this chat")} · {label(editor.kind)}
          </Button>
          <span>{gt("Visible text only. Access expires after 30 minutes.")}</span>
        </div>
      ) : null}
      {reviews.map((r) => (
        <div key={r.kind} className="flex flex-wrap items-center gap-2">
          <span>
            {label(r.kind)} · {r.shared ? gt("Shared draft") : gt("Saved")}
          </span>
          {r.proposal ? (
            <Button size="sm" variant="outline" onClick={() => select(r.proposal?.id ?? null)}>
              {gt("Review suggestion")}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || disabled}
              onClick={() => void submit({ ...target, action: "withdrawDraft", kind: r.kind })}
            >
              {gt("Stop sharing")}
            </Button>
          )}
        </div>
      ))}
      {review && proposal ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) select(null);
          }}
        >
          <DialogPopup>
            <DialogHeader>
              <DialogTitle>
                {label(review.kind)} · {gt("Review suggestion")}
              </DialogTitle>
            </DialogHeader>
            <DialogPanel>
              <DocumentChanges
                edits={proposal.changes.map((edit) => ({
                  ...edit,
                  key: edit.key + ":" + edit.index,
                }))}
              />
              <p className="text-sm text-muted-foreground">
                {!matching
                  ? gt("Open the corresponding document to apply this suggestion.")
                  : updated
                    ? gt("Applies to the draft. Save the document separately.")
                    : gt(
                        "The document or context changed. Check the current version and try again.",
                      )}
              </p>
              {error}
            </DialogPanel>
            <DialogFooter>
              <Button
                variant="outline"
                disabled={disabled || busy}
                onClick={() =>
                  void submit({
                    ...target,
                    action: "reviewProposal",
                    id: proposal.id,
                    kind: review.kind,
                    accept: false,
                  })
                }
              >
                {gt("Discard suggestion")}
              </Button>
              <Button
                disabled={!updated || disabled || busy}
                onClick={() =>
                  void submit({
                    ...target,
                    action: "reviewProposal",
                    id: proposal.id,
                    kind: review.kind,
                    accept: true,
                  })
                }
              >
                {gt("Apply suggestion")}
              </Button>
            </DialogFooter>
          </DialogPopup>
        </Dialog>
      ) : (
        error
      )}
    </div>
  );
}
