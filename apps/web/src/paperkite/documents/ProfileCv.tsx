import type { ProfileField } from "@paperkite/contracts/documents";
import { entryText } from "@paperkite/core/Documents";
import { Link } from "@tanstack/react-router";
import { useGT, useLocale } from "gt-react";
import { ArrowDownAZ, FileText, ListOrdered, NotebookPen, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { SettingsRow } from "../../components/settings/settingsLayout";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../components/ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../../components/ui/menu";
import { normalizeSearchText, randomUUID } from "../../lib/utils";
import { cvRows, entrySections, type EntrySection } from "./cvEntry";
import {
  DocumentList,
  DocumentListRow,
  DocumentSearch,
  DocumentFilter,
  DocumentSort,
} from "./DocumentList";
import { EntryActions, EntryFields, type useProfileForm } from "./ProfileEditor";

type Draft = {
  section: EntrySection;
  index: number;
  entry: ProfileField["entries"][number];
};

export function ProfileCv({ form }: { form: ReturnType<typeof useProfileForm> }) {
  const gt = useGT();
  const locale = useLocale();
  const { labels, entries, change, busy } = form;
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<"all" | EntrySection>("all");
  const [sort, setSort] = useState<"profile" | "name">("profile");
  const [notesOnly, setNotesOnly] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const sections = {
    all: gt("All sections"),
    experience: labels.experience,
    education: labels.education,
    skills: labels.skills,
  };
  const sortLabels = { profile: gt("Profile order"), name: gt("Name") };
  const rows = cvRows(entries, labels, {
    section,
    query,
    notesOnly,
    alphabetical: sort === "name",
    locale,
  });
  const total = entrySections.reduce((sum, key) => sum + entries(key).length, 0);
  const filtered = !!normalizeSearchText(query) || notesOnly;
  const reset = () => {
    setSection("all");
    setQuery("");
    setNotesOnly(false);
  };
  const add = (key: EntrySection) => {
    setDraft({
      section: key,
      index: entries(key).length,
      entry: { id: randomUUID(), text: "", note: "" },
    });
  };
  const creating = draft && draft.index === entries(draft.section).length;
  const apply = () => {
    if (!draft) return;
    const current = entries(draft.section);
    change(
      draft.section,
      creating ? [...current, draft.entry] : current.with(draft.index, draft.entry),
    );
    if (creating) {
      setQuery("");
      setNotesOnly(false);
    }
    setDraft(undefined);
  };
  const notesLabel = gt("With background notes only");
  const addEntry =
    section !== "all" ? (
      <Button
        size="sm"
        variant="outline"
        disabled={busy || entries(section).length >= 60}
        onClick={() => add(section)}
      >
        <Plus />
        {gt("Add entry")}
      </Button>
    ) : (
      <Menu>
        <MenuTrigger render={<Button size="sm" variant="outline" disabled={busy} />}>
          <Plus />
          {gt("Add entry")}
        </MenuTrigger>
        <MenuPopup align="end">
          {entrySections.map((key) => (
            <MenuItem key={key} disabled={entries(key).length >= 60} onClick={() => add(key)}>
              {labels[key]}
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
    );
  return (
    <>
      <SettingsRow
        id="profile-cv"
        title={gt("CV")}
        description={gt(
          "Organize your work experience, education and skills for new applications.",
        )}
        control={addEntry}
      >
        <fieldset disabled={busy} className="@container/documents mt-3 mb-2 min-w-0 space-y-2">
          <div className="flex min-w-0 gap-2">
            <DocumentSearch
              placeholder={gt("Search CV entries")}
              label={gt("Search CV entries")}
              value={query}
              onChange={setQuery}
            />
            <DocumentFilter
              label={gt("CV section")}
              labels={sections}
              value={section}
              onChange={setSection}
            />
            <DocumentSort
              listLabel={gt("CV")}
              icons={{ profile: ListOrdered, name: ArrowDownAZ }}
              labels={sortLabels}
              value={sort}
              onChange={setSort}
              filterLabel={notesLabel}
              checked={notesOnly}
              onCheckedChange={setNotesOnly}
            />
          </div>
          {(filtered || section !== "all") && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                {[
                  section !== "all" && sections[section],
                  notesOnly && notesLabel,
                  rows.length + " / " + total,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <Button size="xs" variant="ghost" onClick={reset}>
                {gt("Clear filters")}
              </Button>
            </div>
          )}
          <DocumentList
            label={gt("CV")}
            empty={!rows.length}
            message={total ? gt("No matching entries") : gt("No entries yet")}
          >
            {rows.map(({ section: key, index, entry, note, title, detail }) => {
              const label = labels[key] + " " + (index + 1);

              return (
                <DocumentListRow
                  key={typeof entry === "string" ? label : entry.id}
                  summary={
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="line-clamp-2 text-sm font-medium wrap-anywhere">
                            {title || label}
                          </p>
                          <Badge variant="outline">{labels[key]}</Badge>
                          {note.trim() && (
                            <NotebookPen
                              className="size-3.5 text-muted-foreground"
                              role="img"
                              aria-label={gt("Background notes")}
                            />
                          )}
                        </div>
                        {detail && (
                          <p className="line-clamp-2 text-xs text-muted-foreground wrap-anywhere">
                            {detail}
                          </p>
                        )}
                      </div>
                    </div>
                  }
                  actions={
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={gt("Edit") + " · " + label}
                        onClick={() => setDraft({ section: key, index, entry })}
                      >
                        <Pencil />
                        {gt("Edit")}
                      </Button>
                      <EntryActions
                        entries={entries(key)}
                        index={index}
                        label={label}
                        allowMove={!filtered && sort === "profile"}
                        onChange={(values) => change(key, values)}
                      />
                    </>
                  }
                />
              );
            })}
          </DocumentList>
        </fieldset>
        {draft && (
          <Dialog
            open
            disablePointerDismissal
            onOpenChange={(open) => {
              if (!open) setDraft(undefined);
            }}
          >
            <DialogPopup>
              <DialogHeader>
                <DialogTitle>{labels[draft.section]}</DialogTitle>
                <DialogDescription>
                  {gt("Apply this entry, then save your profile.")}
                </DialogDescription>
              </DialogHeader>
              <DialogPanel>
                <EntryFields
                  section={draft.section}
                  label={labels[draft.section] + " " + (draft.index + 1)}
                  entry={draft.entry}
                  onChange={(entry) => setDraft({ ...draft, entry })}
                />
              </DialogPanel>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDraft(undefined)}>
                  {gt("Cancel")}
                </Button>
                <Button
                  disabled={
                    busy ||
                    (creating &&
                      !entryText(draft.entry).trim() &&
                      (typeof draft.entry === "string" || !draft.entry.note.trim()))
                  }
                  onClick={apply}
                >
                  {gt("Apply")}
                </Button>
              </DialogFooter>
            </DialogPopup>
          </Dialog>
        )}
      </SettingsRow>
      <SettingsRow
        title={gt("Try a template")}
        description={gt("Open the CV builder with sample data without changing your profile.")}
        control={
          <Button size="sm-multiline" variant="outline" render={<Link to="/cv-builder" />}>
            <FileText />
            {gt("Open example")}
          </Button>
        }
      />
    </>
  );
}
