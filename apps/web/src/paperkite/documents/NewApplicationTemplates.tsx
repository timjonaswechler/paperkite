import type { DocumentKind, Template } from "@paperkite/contracts/documents";
import type { ApplicationSave } from "@t3tools/contracts/single-server/applications";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";
import { requestDocument } from "./documentApi";
import { useVersionLabel } from "./TemplateVersions";

type Picks = NonNullable<ApplicationSave["templates"]>;
type Options = { choices: Record<DocumentKind, readonly Template[]>; picks: Picks };
const empty: Options = { choices: { cv: [], cover: [] }, picks: { cv: null, cover: null } };

export function useApplicationTemplates(id: string | null) {
  const [options, setOptions] = useState<Options | null>();
  const [request, setRequest] = useState({ action: "imports" as const });
  const refresh = () => {
    setOptions(undefined);
    setRequest({ action: "imports" });
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the same picks across both steps, and cancel a closed application's catalog requests
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void Promise.all(
      (["cv", "cover"] as const).map((kind) =>
        requestDocument({ ...request, kind }, controller.signal),
      ),
    ).then(([cv, cover]) => {
      if (controller.signal.aborted) return;
      if (cv?.type !== "imports" || cover?.type !== "imports") return setOptions(null);
      setOptions({
        choices: { cv: cv.templates, cover: cover.templates },
        picks: { cv: cv.selectedId ?? null, cover: cover.selectedId ?? null },
      });
    });
    return () => controller.abort();
  }, [id, request]);
  return { options, refresh, setOptions };
}

export function NewApplicationTemplates({
  options,
  refresh,
  setOptions,
}: ReturnType<typeof useApplicationTemplates>) {
  const gt = useGT();
  const version = useVersionLabel();
  const none = gt("No template");
  if (options === undefined) return <Spinner />;
  if (!options)
    return (
      <div role="alert" className="col-span-full flex flex-wrap items-center gap-2">
        {gt("Could not load templates.")}
        <Button type="button" variant="outline" size="sm" onClick={refresh}>
          {gt("Reload")}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOptions(empty)}>
          {gt("Continue without templates")}
        </Button>
      </div>
    );
  return (
    <fieldset className="col-span-full grid min-w-0 gap-3 sm:grid-cols-2">
      <legend className="mb-2 font-medium">{gt("Document templates")}</legend>
      {(["cv", "cover"] as const).map((kind) => {
        const list = options.choices[kind];
        const selected = list.find((t) => t.id === options.picks[kind]);
        const title = kind === "cv" ? gt("CV") : gt("Cover letter");
        const label = (t: Template) => version(t) + " · " + t.format.toUpperCase();
        return (
          <div key={kind} className="grid min-w-0 gap-2">
            <span>{title}</span>
            <Select
              disabled={!list.length}
              value={options.picks[kind] ?? ""}
              onValueChange={(value) =>
                setOptions({ ...options, picks: { ...options.picks, [kind]: value || null } })
              }
            >
              <SelectTrigger aria-label={title} className="min-w-0 w-full">
                <span className="truncate">{selected ? label(selected) : none}</span>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="">{none}</SelectItem>
                {list.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {label(t)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        );
      })}
      <p className="col-span-full text-xs text-muted-foreground">
        {gt("You can choose a different template in each application.")}
      </p>
    </fieldset>
  );
}
