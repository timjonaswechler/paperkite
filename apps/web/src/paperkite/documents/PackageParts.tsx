import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { restrictToVerticalAxis, restrictToParentElement } from "@dnd-kit/modifiers";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { maxParts, type PackagePart, type PackageSource } from "@paperkite/contracts/packages";
import { useGT } from "gt-react";
import {
  ArrowDown,
  ArrowUp,
  FileImage,
  FileText,
  GripVertical,
  Plus,
  Layers,
  X,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogPopup,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogHeader,
  DialogFooter,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Spinner } from "../../components/ui/spinner";
import { asPart, partKeys, sizeLabel, sourceTitle } from "./packageDraft";

const PackagePages = lazy(() => import("./PackagePages"));
function PartsPicker({
  sources,
  close,
  add,
}: {
  sources: readonly PackageSource[];
  close: () => void;
  add: (part: PackagePart) => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  const results = sources.filter((s) =>
    sourceTitle(s, gt).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{gt("Add documents")}</DialogTitle>
          <DialogDescription>
            {gt(
              "Saved documents and the files selected under Application attachments are available here.",
            )}
          </DialogDescription>
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            aria-label={gt("Search files")}
            placeholder={gt("Search files")}
          />
        </DialogHeader>
        <DialogPanel>
          <ul className="divide-y">
            {results.map((source) => (
              <li key={source.key} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1 text-sm wrap-anywhere">
                  <p className="font-medium">{sourceTitle(source, gt)}</p>
                  <p className="text-xs text-muted-foreground">
                    {source.size === null
                      ? gt("Revision {number}", { number: source.version })
                      : [
                          source.format.toUpperCase(),
                          sizeLabel(source.size),
                          source.pages && gt("Selected pages · {pages}", { pages: source.pages }),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={added.includes(source.key)}
                  onClick={() => {
                    add(asPart(source));
                    setAdded([...added, source.key]);
                  }}
                >
                  {added.includes(source.key) ? gt("Added") : gt("Add")}
                </Button>
              </li>
            ))}
          </ul>
          {!results.length && (
            <p className="text-sm text-muted-foreground">{gt("No matching files")}</p>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button onClick={close}>{gt("Done")}</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function PartRow({
  id,
  index,
  count,
  part,
  source,
  move,
  edit,
  remove,
}: {
  id: string;
  index: number;
  count: number;
  part: PackagePart;
  source: PackageSource | undefined;
  move: (direction: number) => void;
  edit: () => void;
  remove: () => void;
}) {
  const gt = useGT();
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id });
  const changed = source?.version !== part.version;
  const Icon = source?.format === "pdf" ? FileText : FileImage;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={
        "flex flex-wrap items-center gap-x-2 gap-y-1 py-3 " +
        (isDragging ? "relative z-10 rounded-lg bg-background shadow-md" : "")
      }
    >
      <span
        aria-hidden
        ref={setActivatorNodeRef}
        {...listeners}
        className="flex size-6 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </span>
      <span className="w-5 text-xs text-muted-foreground tabular-nums">{index + 1}</span>
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-28 flex-1 space-y-0.5 text-sm wrap-anywhere">
        <p className="font-medium">{source ? sourceTitle(source, gt) : gt("Source unavailable")}</p>
        <p className="text-xs text-muted-foreground">
          {[
            source?.size === null
              ? gt("Revision {number}", { number: part.version })
              : source && sizeLabel(source.size),
            source?.format === "pdf"
              ? part.pages
                ? gt("Selected pages · {pages}", { pages: part.pages })
                : source.pageCount
                  ? gt("{count, plural, one {# page} other {# pages}}", { count: source.pageCount })
                  : gt("All pages")
              : source?.format.toUpperCase(),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {changed && <p className="text-xs text-destructive">{gt("Source changed")}</p>}
      </div>
      <div className="ms-auto flex flex-wrap items-center justify-end gap-1">
        {source?.format === "pdf" && source.pageCount !== 1 && (
          <Button size="sm" variant="outline" onClick={edit} disabled={changed}>
            <Layers />
            {gt("Select pages")}
          </Button>
        )}
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={gt("Move up")}
          disabled={index === 0}
          onClick={() => move(-1)}
        >
          <ArrowUp />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={gt("Move down")}
          disabled={index === count - 1}
          onClick={() => move(1)}
        >
          <ArrowDown />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost-destructive"
          aria-label={gt("Remove")}
          onClick={remove}
        >
          <X />
        </Button>
      </div>
    </li>
  );
}

export function PackageParts({
  applicationId,
  sources,
  parts,
  update,
}: {
  applicationId: string;
  sources: readonly PackageSource[];
  parts: readonly PackagePart[];
  update: (parts: readonly PackagePart[]) => void;
}) {
  const gt = useGT();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const keys = partKeys(parts);
  const current = editing === null ? undefined : parts[editing];
  const opened = sources.find((s) => s.key === current?.key);
  const move = (from: number, to: number) => {
    if (from >= 0 && to >= 0 && to !== from) update(arrayMove([...parts], from, to));
  };
  return (
    <div className="space-y-3">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis, restrictToParentElement]}
        onDragEnd={(event) => {
          if (event.over)
            move(keys.indexOf(String(event.active.id)), keys.indexOf(String(event.over.id)));
        }}
      >
        <SortableContext items={keys} strategy={verticalListSortingStrategy}>
          <ol className="divide-y border-y">
            {parts.map((p, i) => (
              <PartRow
                key={keys[i]}
                id={keys[i]!}
                index={i}
                count={parts.length}
                part={p}
                source={sources.find((s) => s.key === p.key)}
                move={(step) => move(i, i + step)}
                edit={() => setEditing(i)}
                remove={() => update(parts.filter((_, k) => k !== i))}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <Button
        size="sm"
        variant="outline"
        disabled={parts.length >= maxParts}
        onClick={() => setAdding(true)}
      >
        <Plus />
        {gt("Add documents")}
      </Button>
      {adding && (
        <PartsPicker
          sources={sources}
          close={() => setAdding(false)}
          add={(part) => update([...parts, part])}
        />
      )}
      {current && opened && (
        <Suspense fallback={<Spinner />}>
          <PackagePages
            applicationId={applicationId}
            source={opened}
            title={sourceTitle(opened, gt)}
            initial={current.pages}
            close={() => setEditing(null)}
            apply={(pages) => {
              update(parts.map((p, i) => (i === editing ? { ...p, pages } : p)));
              setEditing(null);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
