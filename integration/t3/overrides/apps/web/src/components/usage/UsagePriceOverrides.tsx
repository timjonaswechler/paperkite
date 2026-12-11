import type { UsageSummary } from "@t3tools/contracts/single-server";
import { useServer } from "../../state/environments";
import { usePrimarySettings as useServerSettings } from "../../hooks/useSettings";
import { AuthSettingsWriteScope } from "@t3tools/contracts/single-server";
import { PlusIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { T, useGT, useMessages, Var } from "gt-react";
import { useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { server } from "../../state/server";
import { useServerScope, readServerScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import { isUsagePriceEdit, USAGE_PRICE_FIELDS } from "./usagePriceForm";
import {
  isEmptyUsagePriceDraft,
  usageAliasCell,
  usagePriceCell,
  usagePriceTableChanges,
  usagePriceTableErrors,
  type UsagePriceDraft,
  type UsagePriceField,
} from "./usagePriceTable";
import {
  writeUsagePrices,
  type UsagePriceTarget,
  type UsagePriceWriteResult,
} from "./usagePriceTargets";
type SaveAttempt = {
  readonly drafts: readonly UsagePriceDraft[];
  readonly result:
    | UsagePriceWriteResult
    | {
        readonly status: "saving";
      };
};
export function UsagePriceOverrides({
  usage,
  initialModel,
  onOpenChange,
}: {
  readonly usage: UsageSummary | null;
  readonly initialModel?: string | undefined;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const current = useServer();
  const settings = useServerSettings();
  const canWrite = useServerScope(AuthSettingsWriteScope);
  const target: UsagePriceTarget = {
    label: current.label,
    prices: current.serverConfig ? settings.usagePriceOverrides : null,
    aliases: current.serverConfig?.environment.capabilities.usageModelAliases
      ? settings.usageModelAliases
      : null,
    unavailable:
      current.connection.phase !== "connected"
        ? gt("Offline")
        : !canWrite
          ? gt("Read-only access")
          : current.serverConfig === null
            ? gt("Prices not loaded")
            : null,
  };
  const selected = [target];
  const [drafts, setDrafts] = useState<readonly UsagePriceDraft[]>(() =>
    initialModel === undefined ||
    selected.some(
      (environment) =>
        Object.hasOwn(environment.prices ?? {}, initialModel) ||
        Object.hasOwn(environment.aliases ?? {}, initialModel),
    )
      ? []
      : [
          {
            id: "new:initial",
            model: initialModel,
            isNew: true,
            values: {},
          },
        ],
  );
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState<SaveAttempt | null>(null);
  const focusRowRef = useRef<string | null>(null);
  const nextRowId = useRef(0);
  const updateSettings = useAtomCommand(server.updateSettings, {
    reportFailure: false,
  });
  const customModels = [
    ...new Set(
      selected.flatMap((environment) => [
        ...Object.keys(environment.prices ?? {}),
        ...Object.keys(environment.aliases ?? {}),
      ]),
    ),
  ].sort();
  const models = [
    ...new Set([...customModels, ...(usage?.buckets.map((bucket) => bucket.model) ?? [])]),
  ].sort();
  const newModels = new Set(
    drafts.filter((draft) => draft.isNew).map((draft) => draft.model.trim()),
  );
  const rows: readonly UsagePriceDraft[] = [
    ...customModels
      .filter((model) => attempt === null || !newModels.has(model))
      .map(
        (model) =>
          drafts.find((draft) => draft.id === `model:${model}`) ?? {
            id: `model:${model}`,
            model,
            isNew: false,
            values: {},
          },
      ),
    ...drafts.filter((draft) => draft.isNew),
  ];
  const stagedDrafts = drafts.filter((draft) => !isEmptyUsagePriceDraft(draft));
  const errors = usagePriceTableErrors(selected, stagedDrafts, messages);
  // New rows still block Save, but show a price error only once a price or mapping is typed.
  const awaitingPrice = new Set<string>();
  for (const draft of stagedDrafts) {
    if (!draft.isNew) continue;
    if (draft.model.trim() === "") errors.set(draft.id, gt("Enter a model ID."));
    else if (
      attempt === null &&
      (customModels.includes(draft.model.trim()) ||
        drafts.some((other) => other.id !== draft.id && other.model.trim() === draft.model.trim()))
    )
      errors.set(draft.id, gt("This model already has a row. Edit its prices there."));
    else if (
      (draft.alias ?? "").trim() === "" &&
      Object.values(draft.values).every((value) => value.trim() === "")
    )
      awaitingPrice.add(draft.id);
  }
  const failed = attempt?.result.status === "failed";
  const locked = pending || failed;
  const hasChanges = stagedDrafts.length > 0;
  const destinationLabel = target.label;
  const discard = () => {
    setDrafts([]);
    setAttempt(null);
  };
  const updateDraft = (draft: UsagePriceDraft) => {
    setDrafts((previous) =>
      previous.some((entry) => entry.id === draft.id)
        ? previous.map((entry) => (entry.id === draft.id ? draft : entry))
        : [...previous, draft],
    );
    setAttempt(null);
  };
  const matchesSaved = (
    row: UsagePriceDraft,
    cell: {
      value: string;
      placeholder: string;
    },
    value: string,
  ) =>
    !row.isNew &&
    cell.placeholder !== gt("Mixed") &&
    cell.placeholder !== gt("Unavailable") &&
    value === cell.value;
  const updateOrDropDraft = (draft: UsagePriceDraft) => {
    if (!draft.isNew && Object.keys(draft.values).length === 0 && draft.alias === undefined)
      setDrafts((previous) => previous.filter((entry) => entry.id !== draft.id));
    else updateDraft(draft);
  };
  const editCell = (row: UsagePriceDraft, field: UsagePriceField, value: string) => {
    const values = {
      ...row.values,
      [field]: value,
    };
    const original = usagePriceCell(selected, row.model, field, messages);
    if (matchesSaved(row, original, value)) delete values[field];
    updateOrDropDraft({
      ...row,
      values,
    });
  };
  const editAlias = (row: UsagePriceDraft, value: string) => {
    const { alias: _alias, ...rest } = row;
    const original = usageAliasCell(selected, row.model, messages);
    updateOrDropDraft(
      matchesSaved(row, original, value)
        ? // A restored mapping hides the price inputs, so their typed values go too.
          {
            ...rest,
            values: value === "" ? rest.values : {},
          }
        : {
            ...rest,
            alias: value,
          },
    );
  };
  const save = async (retry = false) => {
    if (pending) return;
    const edits = retry && attempt ? attempt.drafts : stagedDrafts;
    if (edits.length === 0) return;
    const changes = usagePriceTableChanges(target, edits, messages);
    const error = [...changes.errors.values()][0] ?? target.unavailable;
    setPending(true);
    setAttempt({
      drafts: edits,
      result: {
        status: "saving",
      },
    });
    const result = await writeUsagePrices({
      target: {
        ...target,
        unavailable: error,
      },
      changes: changes.changes,
      write: (input) =>
        readServerScope(AuthSettingsWriteScope)
          ? updateSettings(input)
          : Promise.resolve({
              _tag: "Failure" as const,
            }),
    });
    setAttempt({
      drafts: edits,
      result,
    });
    setPending(false);
    if (result.status === "saved") setDrafts([]);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!pending) onOpenChange(open);
      }}
    >
      <DialogPopup className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            <T>Custom model prices</T>
          </DialogTitle>
          <DialogDescription>
            <T>Prices and mappings apply to all past and future usage on this server.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <p className="text-xs text-muted-foreground">
            <T>USD / million tokens</T>
          </p>
          {target.unavailable ? (
            <p className="text-sm text-muted-foreground">{target.unavailable}</p>
          ) : null}
          <>
            <div className="min-w-0 overflow-hidden rounded-lg border border-border">
              <Table className="min-w-180 table-fixed" aria-label={gt("Custom model prices")}>
                <colgroup>
                  <col className="w-[22%]" />
                  <col className="w-[18%]" />
                  {USAGE_PRICE_FIELDS.map((field) => (
                    <col key={field.key} />
                  ))}
                  <col className="w-10" />
                </colgroup>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <T>Model ID</T>
                    </TableHead>
                    <TableHead>
                      <T>Map to</T>
                    </TableHead>
                    {USAGE_PRICE_FIELDS.map((field) => (
                      <TableHead key={field.key}>{messages(field.label)}</TableHead>
                    ))}
                    <TableHead>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={gt("Add model price")}
                        disabled={locked}
                        onClick={() => {
                          const id = `new:${nextRowId.current++}`;
                          focusRowRef.current = id;
                          updateDraft({
                            id,
                            model: "",
                            isNew: true,
                            values: {},
                          });
                        }}
                      >
                        <PlusIcon aria-hidden />
                      </Button>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center whitespace-normal">
                        <p className="py-6 text-muted-foreground">
                          {selected.some((environment) => environment.prices === null)
                            ? gt("Some environment prices are unavailable.")
                            : gt("No custom prices or mappings. Add a row to set one.")}
                        </p>
                      </TableCell>
                    </TableRow>
                  ) : (
                    rows.map((row) => {
                      const aliasCell = usageAliasCell(selected, row.model, messages);
                      const alias = (row.alias ?? aliasCell.value).trim();
                      const error = awaitingPrice.has(row.id) ? undefined : errors.get(row.id);
                      return (
                        <TableRow key={row.id} data-row-id={row.id}>
                          <TableCell className="whitespace-normal">
                            {row.isNew ? (
                              <Input
                                size="compact"
                                value={row.model}
                                ref={(node) => {
                                  if (node && focusRowRef.current === row.id) {
                                    node.focus();
                                    focusRowRef.current = null;
                                  }
                                }}
                                aria-label={gt("New model ID")}
                                aria-invalid={error !== undefined || undefined}
                                list="usage-price-models"
                                placeholder={gt("Model ID")}
                                autoComplete="off"
                                spellCheck={false}
                                disabled={locked}
                                onChange={(event) =>
                                  updateDraft({
                                    ...row,
                                    model: event.target.value,
                                  })
                                }
                              />
                            ) : (
                              <span
                                className={cn(
                                  "block break-all",
                                  row.removed && "text-muted-foreground line-through",
                                )}
                              >
                                {row.model}
                              </span>
                            )}
                            {error !== undefined ? (
                              <p role="alert" className="mt-1 text-xs text-destructive">
                                {error}
                              </p>
                            ) : null}
                          </TableCell>
                          {row.removed ? (
                            <TableCell colSpan={5}>
                              <span className="text-muted-foreground">
                                <T>Automatic pricing after saving</T>
                              </span>
                            </TableCell>
                          ) : (
                            <TableCell>
                              <Input
                                size="compact"
                                value={row.alias ?? aliasCell.value}
                                aria-label={gt("Map {model} to model", {
                                  model: row.model || gt("new model"),
                                })}
                                list="usage-alias-models"
                                placeholder={row.isNew ? gt("Optional") : aliasCell.placeholder}
                                autoComplete="off"
                                spellCheck={false}
                                disabled={locked}
                                onChange={(event) => editAlias(row, event.target.value)}
                              />
                            </TableCell>
                          )}
                          {row.removed ? null : alias !== "" ? (
                            <TableCell colSpan={4} className="whitespace-normal">
                              <span className="break-all text-muted-foreground">
                                <T>
                                  Counted as <Var>{alias}</Var>
                                </T>
                              </span>
                            </TableCell>
                          ) : (
                            USAGE_PRICE_FIELDS.map((field) => {
                              const cell = usagePriceCell(selected, row.model, field.key, messages);
                              const value = row.values[field.key] ?? (row.isNew ? "" : cell.value);
                              return (
                                <TableCell key={field.key}>
                                  <Input
                                    size="compact"
                                    inputMode="decimal"
                                    aria-label={gt("{field} price for {model}", {
                                      field: messages(field.label),
                                      model: row.model || gt("new model"),
                                    })}
                                    value={value}
                                    placeholder={
                                      row.isNew
                                        ? field.optional
                                          ? gt("Input rate")
                                          : "0.00"
                                        : cell.placeholder
                                    }
                                    autoComplete="off"
                                    disabled={locked}
                                    font="mono"
                                    onChange={(event) => {
                                      if (isUsagePriceEdit(value, event.target.value))
                                        editCell(row, field.key, event.target.value);
                                    }}
                                  />
                                </TableCell>
                              );
                            })
                          )}
                          <TableCell>
                            <Tooltip>
                              <TooltipTrigger
                                render={<Button size="icon-xs" variant="ghost" />}
                                disabled={locked}
                                aria-label={
                                  row.removed
                                    ? gt("Undo reset for {model}", {
                                        model: row.model,
                                      })
                                    : row.isNew
                                      ? gt("Remove new model")
                                      : gt("Reset price for {model} to automatic", {
                                          model: row.model,
                                        })
                                }
                                onClick={() => {
                                  if (row.isNew)
                                    setDrafts((previous) =>
                                      previous.filter((entry) => entry.id !== row.id),
                                    );
                                  else if (row.removed)
                                    updateOrDropDraft({
                                      ...row,
                                      removed: false,
                                    });
                                  else
                                    updateDraft({
                                      ...row,
                                      removed: true,
                                    });
                                }}
                              >
                                {row.isNew ? <XIcon aria-hidden /> : <RotateCcwIcon aria-hidden />}
                              </TooltipTrigger>
                              <TooltipPopup>
                                {row.removed
                                  ? gt("Undo reset")
                                  : row.isNew
                                    ? gt("Remove row")
                                    : gt("Reset to automatic")}
                              </TooltipPopup>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            <datalist id="usage-price-models">
              {models
                .filter((model) => !customModels.includes(model))
                .map((model) => (
                  <option key={model} value={model} />
                ))}
            </datalist>
            <datalist id="usage-alias-models">
              {models
                .filter((model) =>
                  selected.every((environment) => !Object.hasOwn(environment.aliases ?? {}, model)),
                )
                .map((model) => (
                  <option key={model} value={model} />
                ))}
            </datalist>
            <p className="text-xs text-muted-foreground">
              {gt(
                "Blank cache rates use the input price. Enter 0 for free tokens. A mapped model’s usage counts as the model it maps to.",
              )}
            </p>
          </>
          {attempt ? (
            <p
              role="status"
              className={
                attempt.result.status === "failed"
                  ? "text-xs text-destructive"
                  : "text-xs text-muted-foreground"
              }
            >
              {attempt.result.status === "failed"
                ? gt("Not saved · {error}", {
                    error: attempt.result.error,
                  })
                : attempt.result.status === "saved"
                  ? gt("Saved")
                  : gt("Saving…")}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter variant="bare" className="items-center sm:justify-between">
          <span className="text-xs text-muted-foreground">
            {hasChanges
              ? gt("Changes apply to {destination}", {
                  destination: destinationLabel,
                })
              : ""}
          </span>
          <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
            {hasChanges ? (
              <Button variant="ghost" disabled={pending} onClick={discard}>
                {failed ? gt("Discard pending changes") : gt("Discard changes")}
              </Button>
            ) : null}
            <Button
              disabled={
                pending ||
                (!hasChanges && !failed) ||
                (!failed && (errors.size > 0 || target.unavailable !== null))
              }
              onClick={() => void save(failed)}
            >
              {pending ? gt("Saving…") : failed ? gt("Retry failed saves") : gt("Save changes")}
            </Button>
          </div>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
