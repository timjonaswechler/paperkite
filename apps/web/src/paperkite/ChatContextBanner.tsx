import { ChatDocumentReview } from "./documents/ChatDocumentReview";
import type { DocumentRequest, DocumentResult } from "@paperkite/contracts/documents";
import { useGT, useLocale } from "gt-react";
import { BriefcaseBusinessIcon, ChevronDownIcon } from "lucide-react";
import { useId, useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { Switch } from "../components/ui/switch";
import { requestDocument } from "./documents/documentApi";

type Context = Extract<DocumentResult, { type: "chatContext" }>;
type Mode = Extract<DocumentRequest, { action: "chatContext" }>["mode"];

export function ChatContextBanner({
  applicationId,
  threadId,
  messageCount,
  running,
}: {
  applicationId: string;
  threadId: string;
  messageCount: number;
  running: boolean;
}) {
  const gt = useGT();
  const locale = useLocale();
  const detailsId = useId();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<{ key: string; data: Context }>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refresh, reload] = useState(0);
  const key = [threadId, applicationId, open, running, messageCount, refresh].join("/");
  const data = loaded?.key.startsWith([threadId, applicationId, ""].join("/"))
    ? loaded.data
    : undefined;
  const serial = useRef(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read the durable provider receipt after a turn and when inspecting the saved versions
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    const token = ++serial.current;
    void requestDocument(
      { action: "chatContext", applicationId, threadId, mode: "read" },
      controller.signal,
    ).then((result) => {
      if (controller.signal.aborted || token !== serial.current) return;
      setFailed(result.type !== "chatContext");
      if (result.type === "chatContext") setLoaded({ key, data: result });
    });
    return () => controller.abort();
  }, [threadId, applicationId, key, busy]);
  const change = async (mode: Mode) => {
    serial.current++;
    setBusy(true);
    const result = await requestDocument({ action: "chatContext", applicationId, threadId, mode });
    setBusy(false);
    setFailed(result.type !== "chatContext");
    if (result.type === "chatContext") setLoaded({ key, data: result });
  };
  const label = gt("Application context");
  const receipt = data?.receipt;
  const off = data?.mode === "off";
  const pending = data?.mode === "next" || (data?.mode === "initial" && !messageCount);
  const previous = receipt?.sources;
  const current = data?.current;
  const changed =
    previous &&
    current &&
    (["job", "profile", "cv", "cover"] as const).some((key) => previous[key] !== current[key]);
  const time = receipt
    ? new Date(receipt.sentAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })
    : "";
  const version = (n: number) => (n ? gt("Version {version}", { version: n }) : "-");
  const status = busy
    ? gt("Saving…")
    : failed
      ? gt("Could not load context")
      : !data || loaded?.key !== key
        ? gt("Loading…")
        : off
          ? gt("Off")
          : pending
            ? gt("With next message")
            : receipt
              ? gt("Sent") + " · " + time
              : gt("Not sent");
  return (
    <div className="min-w-0 shrink-0">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={detailsId}
        onClick={() => setOpen(!open)}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2 px-3 py-2 text-center text-2xs leading-4 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-border" />
        <span id={detailsId} className="min-w-0 wrap-anywhere">
          <span className="inline-flex items-center gap-1.5 align-middle font-medium">
            <BriefcaseBusinessIcon className="size-3" />
            {label}
          </span>
          <span className="block">
            {status}
            {!off && data?.reviews?.some((r) => r.proposal) ? " · " + gt("Review suggestion") : ""}
            {changed && !off && !pending ? " · " + gt("Changes available") : ""}
            <ChevronDownIcon
              className="ml-1 inline-block size-3 align-middle"
              style={{ transform: open ? "rotate(180deg)" : undefined }}
            />
          </span>
        </span>
        <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-border" />
      </button>
      {open && (
        <div
          role="region"
          aria-label={label}
          className="mx-3 mb-2 max-h-[60dvh] overflow-y-auto rounded-lg border border-border/60 text-xs"
        >
          {failed && (
            <div role="alert" className="flex items-center justify-between p-3">
              {gt("Could not load context")}
              <Button size="sm" variant="outline" onClick={() => reload((v) => v + 1)}>
                {gt("Try again")}
              </Button>
            </div>
          )}
          {data && current && (
            <>
              <label className="flex items-center justify-between gap-2 px-3 py-2">
                {label}
                <Switch
                  size="sm"
                  disabled={busy || running}
                  checked={!off}
                  onCheckedChange={(enabled) => void change(enabled ? "next" : "off")}
                />
              </label>
              {receipt && (
                <div className="border-t px-3 py-2 text-muted-foreground">
                  {gt("Sent")} · {time}
                </div>
              )}
              <table className="w-full text-left">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="px-3 py-1">{gt("Source")}</th>
                    {previous && <th>{gt("Sent")}</th>}
                    <th>{gt("Saved")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["job", gt("Application")],
                      ["profile", gt("Professional background")],
                      ["cv", gt("CV")],
                      ["cover", gt("Cover letter")],
                    ] as const
                  ).map(([key, name]) => (
                    <tr key={key} className="border-t border-border/50">
                      <td className="px-3 py-1">{name}</td>
                      {previous && <td>{version(previous[key])}</td>}
                      <td
                        className={
                          previous && previous[key] !== current[key]
                            ? "font-medium"
                            : "text-muted-foreground"
                        }
                      >
                        {version(current[key])}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-border/50">
                    <td className="px-3 py-1">{gt("Job posting")}</td>
                    {previous && <td>{previous.posting ? "✓" : "-"}</td>}
                    <td>{current.posting ? "✓" : "-"}</td>
                  </tr>
                </tbody>
              </table>
              <div className="space-y-2 border-t px-3 py-2 text-muted-foreground">
                <p>
                  {off
                    ? gt(
                        "No new application data will be sent. Previous messages remain in the chat.",
                      )
                    : gt(
                        "Automatic context includes saved text, hidden entries and notes. Attach files manually.",
                      )}
                </p>
                {!off && (
                  <ChatDocumentReview
                    key={threadId}
                    applicationId={applicationId}
                    threadId={threadId}
                    reviews={data.reviews ?? []}
                    disabled={busy || running}
                    refresh={() => reload((v) => v + 1)}
                  />
                )}
                {!off && pending && <p>{gt("With next message")}</p>}
                {!off && (!pending || receipt) && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || running}
                    onClick={() => void change(pending ? "cancel" : "next")}
                  >
                    {pending ? gt("Cancel") : gt("Update with next message")}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
