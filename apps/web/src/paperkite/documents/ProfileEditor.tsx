import type { ProfileField, ProfileEntry, Library } from "@paperkite/contracts/documents";
import { entryText } from "@paperkite/core/Documents";
import { useBlocker } from "@tanstack/react-router";
import * as Equal from "effect/Equal";
import { useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BriefcaseBusinessIcon,
  ChevronRightIcon,
  GraduationCapIcon,
  ListChecksIcon,
  PenLineIcon,
  PlusIcon,
  Trash2Icon,
  UserRoundIcon,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";
import { Button } from "../../components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../components/ui/collapsible";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogPopup,
  DialogTitle,
} from "../../components/ui/dialog";
import { Empty, EmptyMedia, EmptyTitle } from "../../components/ui/empty";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { ScrollArea } from "../../components/ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../../components/ui/sidebar";
import { Spinner } from "../../components/ui/spinner";
import { Textarea } from "../../components/ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../components/ui/tooltip";
import { randomUUID } from "../../lib/utils";
import { ApplicantAddress, isAddress } from "./ApplicantAddress";
import { SignatureInput } from "./SignatureInput";
import { useDocumentActions, useFieldLabels } from "./Controls";

export const profileSections = [
  { key: "personal", icon: UserRoundIcon },
  { key: "signature", icon: PenLineIcon },
  { key: "experience", icon: BriefcaseBusinessIcon },
  { key: "education", icon: GraduationCapIcon },
  { key: "skills", icon: ListChecksIcon },
] as const;
type Section = (typeof profileSections)[number]["key"];
type ListKey = Exclude<Section, "personal" | "signature">;
const personal = {
  name: "name",
  firstName: "given-name",
  lastName: "family-name",
  email: "email",
  phone: "tel",
  summary: "off",
} as const;
type PersonalKey = keyof typeof personal;

function PersonalDetails({
  fields,
  onChange,
  setFields,
}: {
  setFields: (fields: readonly ProfileField[]) => void;
  fields: readonly ProfileField[];
  onChange: (key: PersonalKey, entries: readonly string[]) => void;
}) {
  const id = useId();
  const gt = useGT();
  const labels = useFieldLabels();
  const input = (key: PersonalKey) => {
    const props = {
      id: id + key,
      value: entryText(fields.find((field) => field.key === key)?.entries[0] ?? ""),
      autoComplete: personal[key],
      maxLength: 8000,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        onChange(key, [event.target.value]),
    };
    return (
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor={props.id}>{labels[key]}</Label>
        {key === "summary" ? (
          <Textarea rows={3} {...props} />
        ) : (
          <Input
            inputMode={key === "phone" ? "tel" : key === "email" ? "email" : "text"}
            {...props}
          />
        )}
      </div>
    );
  };

  return (
    <SettingsGroup>
      <div className="grid gap-2 p-4">
        {input("name")}
        <Collapsible
          defaultOpen={fields.some((f) => f.key === "firstName" || f.key === "lastName")}
        >
          <CollapsibleTrigger render={<Button variant="ghost-muted" size="xs" />} className="group">
            <ChevronRightIcon className="size-3.5 group-data-panel-open:rotate-90" />
            {gt("Separate first and last names")}
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <div className="grid grid-cols-2 gap-3 pt-2">
              {input("firstName")}
              {input("lastName")}
            </div>
          </CollapsiblePanel>
        </Collapsible>
      </div>
      <div className="grid gap-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {input("email")}
          {input("phone")}
        </div>
        <ApplicantAddress fields={fields} labels={labels} onChange={setFields} />
      </div>
      <div className="p-4">{input("summary")}</div>
    </SettingsGroup>
  );
}

type Entry = ProfileField["entries"][number];

export function EntryFields({
  entry,
  section,
  label,
  onChange,
  inputRef,
  children,
}: {
  entry: Entry;
  section: ListKey;
  label: string;
  onChange: (entry: Entry) => void;
  inputRef?: React.Ref<HTMLTextAreaElement>;
  children?: React.ReactNode;
}) {
  const gt = useGT();
  const placeholder = {
    experience: gt("Dates, role, employer and responsibilities"),
    education: gt("Dates, qualification and institution"),
    skills: gt("Skill or area of expertise"),
  }[section];
  const note = typeof entry === "string" ? "" : entry.note;
  const update = (patch: Partial<Pick<ProfileEntry, "text" | "note">>) => {
    if (typeof entry === "string" && patch.text !== undefined) {
      onChange(patch.text);
      return;
    }
    const row = typeof entry === "string" ? { id: randomUUID(), text: entry, note: "" } : entry;
    onChange({ ...row, ...patch });
  };
  return (
    <div className="grid gap-1.5">
      <Textarea
        aria-label={label}
        placeholder={placeholder}
        rows={section === "skills" ? 1 : 2}
        maxLength={8000}
        value={entryText(entry)}
        ref={inputRef}
        onChange={(event) => update({ text: event.target.value })}
      />
      <Collapsible defaultOpen={!!note}>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <CollapsibleTrigger
            render={<Button variant="ghost-muted" size="xs" />}
            className="group"
            aria-label={gt("Background notes") + " · " + label}
          >
            <ChevronRightIcon className="size-3.5 group-data-panel-open:rotate-90" />
            {gt("Background notes")}
            {note && <span aria-hidden className="size-1.5 rounded-full bg-primary" />}
          </CollapsibleTrigger>
          {children}
        </div>
        <CollapsiblePanel>
          <div className="grid gap-1.5 pt-1">
            <Textarea
              aria-label={gt("Background notes") + " · " + label}
              rows={3}
              placeholder={gt("Projects, responsibilities, results or limits of your experience")}
              maxLength={8000}
              value={note}
              onChange={(event) => update({ note: event.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              {gt(
                "Saved notes go to the application assistant and Codex, even for hidden entries. They stay out of the PDF.",
              )}
            </p>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}

export function EntryActions({
  entries,
  index,
  label,
  allowMove,
  onChange,
}: {
  entries: ProfileField["entries"];
  index: number;
  label: string;
  allowMove: boolean;
  onChange: (entries: ProfileField["entries"]) => void;
}) {
  const gt = useGT();
  const entry = entries[index]!;
  const move = (offset: number) => {
    const target = index + offset;
    onChange(entries.with(index, entries[target]!).with(target, entry));
  };
  const action = (
    title: string,
    icon: React.ReactNode,
    onClick: () => void,
    disabled = false,
    remove = false,
  ) => (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant={remove ? "ghost-destructive" : "ghost-muted"}
            aria-label={title + " · " + label}
            onClick={onClick}
            disabled={disabled}
          >
            {icon}
          </Button>
        }
      />
      <TooltipPopup>{title}</TooltipPopup>
    </Tooltip>
  );

  return (
    <div className="ms-auto flex items-center">
      {allowMove && entries.length > 1 && (
        <>
          {action(gt("Move up"), <ArrowUpIcon />, () => move(-1), index === 0)}
          {action(gt("Move down"), <ArrowDownIcon />, () => move(1), index === entries.length - 1)}
        </>
      )}
      {action(
        gt("Remove entry"),
        <Trash2Icon />,
        () => onChange(entries.filter((_, i) => i !== index)),
        false,
        true,
      )}
    </div>
  );
}

function ProfileEntries({
  section,
  entries,
  onChange,
}: {
  section: ListKey;
  entries: ProfileField["entries"];
  onChange: (entries: ProfileField["entries"]) => void;
}) {
  const gt = useGT();
  const labels = useFieldLabels();
  const focusNew = useRef(false);
  const add = (
    <Button
      variant={entries.length ? "ghost-muted" : "outline"}
      size="sm"
      disabled={entries.length >= 60}
      onClick={() => {
        focusNew.current = true;
        onChange([...entries, { id: randomUUID(), text: "", note: "" }]);
      }}
    >
      <PlusIcon />
      {gt("Add entry")}
    </Button>
  );
  if (!entries.length) {
    const Icon = profileSections.find(({ key }) => key === section)!.icon;
    return (
      <Empty size="compact">
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{gt("No entries yet")}</EmptyTitle>
        {add}
      </Empty>
    );
  }
  return (
    <SettingsGroup>
      {entries.map((entry, index) => {
        const label = labels[section] + " " + (index + 1);

        return (
          <div className="p-3" key={typeof entry === "string" ? label : entry.id}>
            <EntryFields
              section={section}
              entry={entry}
              label={label}
              onChange={(value) => onChange(entries.with(index, value))}
              inputRef={(node) => {
                if (node && focusNew.current && index === entries.length - 1) {
                  node.focus();
                  focusNew.current = false;
                }
              }}
            >
              <EntryActions
                entries={entries}
                index={index}
                label={label}
                allowMove
                onChange={onChange}
              />
            </EntryFields>
          </div>
        );
      })}
      <div className="p-2">{add}</div>
    </SettingsGroup>
  );
}

function useProfileLeave(dirty: boolean, busy: boolean, resetDraft: () => void) {
  const gt = useGT();
  const [pending, setPending] = useState<(() => void) | null>(null);
  const route = useBlocker({
    disabled: !dirty,
    enableBeforeUnload: true,
    withResolver: true,
    // A settings search result can jump to another section of this same form.
    shouldBlockFn: ({ current, next }) =>
      current.pathname !== next.pathname || !Equal.equals(current.search, next.search),
  });
  const requestLeave = (leave: () => void) => {
    if (busy) return;
    if (dirty) setPending(() => leave);
    else leave();
  };
  const resolve = (discard: boolean) => {
    setPending(null);
    // The settings modal navigates after its closing animation, while the
    // form's router blocker can still be mounted. Release it on confirmation.
    if (discard) resetDraft();
    if (route.status === "blocked") {
      if (discard) route.proceed();
      else route.reset();
    } else if (discard) pending?.();
  };
  const confirmation = (
    <AlertDialog
      open={pending !== null || route.status === "blocked"}
      onOpenChange={(open) => {
        if (!open) resolve(false);
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{gt("Discard unsaved profile changes?")}</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction variant="outline" onClick={() => resolve(false)}>
            {gt("Keep editing")}
          </AlertDialogAction>
          <Button variant="destructive" onClick={() => resolve(true)}>
            {gt("Discard changes")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
  return { requestLeave, confirmation };
}

export function useProfileForm(profile: Library["profile"]) {
  const gt = useGT();
  const labels = { ...useFieldLabels(), personal: gt("Personal details") };
  const [fields, setFields] = useState(profile.fields);
  const { run, error, busy, setError } = useDocumentActions();
  const entries = (key: Section) => fields.find((field) => field.key === key)?.entries ?? [];
  const change = (key: PersonalKey | ListKey, values: ProfileField["entries"]) => {
    const field = fields.find((item) => item.key === key);
    if (!field) {
      setFields([...fields, { key, label: labels[key], entries: values }]);
      return;
    }
    setFields(fields.map((item) => (item === field ? { ...item, entries: values } : item)));
  };
  // An absent field can still inherit a template value. Keep explicit clears of saved fields.
  const pending = fields.filter(
    (field) =>
      field.signature ||
      field.structured ||
      (field.key === "address" && fields.some((f) => f.key !== "address" && isAddress(f.key))) ||
      profile.fields.some((old) => old.key === field.key) ||
      field.entries.some(
        (value) => entryText(value).trim() || (typeof value !== "string" && value.note.trim()),
      ),
  );
  const dirty = !Equal.equals(pending, profile.fields);
  const save = async () => {
    const result = await run({ action: "profile", profile: { ...profile, fields: pending } });
    if (result.type !== "saved") return null;
    setFields(pending);
    return pending;
  };
  const discard = () => {
    setFields(profile.fields);
    setError("");
  };
  const leave = useProfileLeave(dirty, busy, discard);
  return {
    labels,
    fields,
    setFields,
    entries,
    change,
    error,
    busy,
    dirty,
    save,
    discard,
    ...leave,
  };
}

export function ProfileFields({
  section,
  form,
}: {
  section: Section;
  form: ReturnType<typeof useProfileForm>;
}) {
  const gt = useGT();
  const { busy, labels, fields, change, entries } = form;
  return (
    <fieldset disabled={busy} className="min-w-0" aria-label={labels[section]}>
      {section === "personal" ? (
        <PersonalDetails fields={fields} onChange={change} setFields={form.setFields} />
      ) : section === "signature" ? (
        <SettingsGroup>
          <div className="grid gap-2 p-4">
            <SignatureInput
              value={fields.find((f) => f.key === "signature")?.signature}
              onChange={(signature) => {
                const rest = fields.filter((f) => f.key !== "signature");
                form.setFields(
                  signature
                    ? [
                        ...rest,
                        { key: "signature", label: labels.signature, entries: [""], signature },
                      ]
                    : rest,
                );
              }}
            />
            <p className="text-xs text-muted-foreground">
              {gt("Only used in signature fields. Saved documents keep their own copy.")}
            </p>
          </div>
        </SettingsGroup>
      ) : (
        <ProfileEntries
          section={section}
          entries={entries(section)}
          onChange={(values) => change(section, values)}
        />
      )}
    </fieldset>
  );
}

export function ProfileEditor({
  profile,
  onSave,
  onClose,
  initialSection = "personal",
}: {
  initialSection?: Section;
  profile: Library["profile"];
  onSave: (fields: readonly ProfileField[]) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const [section, setSection] = useState<Section>(initialSection);
  const form = useProfileForm(profile);
  const { labels, entries, dirty, busy, error } = form;
  const save = async () => {
    const fields = await form.save();
    if (fields) onSave(fields);
  };
  return (
    <Dialog
      open
      disablePointerDismissal={busy}
      onOpenChange={(open) => {
        if (!open) form.requestLeave(onClose);
      }}
    >
      <DialogPopup className="h-[min(40rem,100dvh-3rem)] max-w-[53rem] overflow-hidden max-sm:h-[calc(100dvh-3rem)]">
        <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-1">
          <div className="min-w-0 overflow-y-auto border-border/60 px-5 pt-5 md:border-e md:bg-sidebar md:px-3">
            <div className="mb-4 md:px-2">
              <DialogTitle>{gt("My profile")}</DialogTitle>
            </div>
            <nav aria-label={gt("My profile")} className="hidden md:block">
              <SidebarMenu>
                {profileSections.map(({ key, icon: Icon }) => {
                  const count = key === "signature" ? 0 : entries(key).length;
                  return (
                    <SidebarMenuItem key={key}>
                      <SidebarMenuButton
                        isActive={section === key}
                        aria-current={section === key}
                        aria-label={labels[key]}
                        onClick={() => setSection(key)}
                      >
                        <Icon />
                        <span className="min-w-0 flex-1 truncate">{labels[key]}</span>
                        {count > 0 && (
                          <span className="text-xs font-normal text-muted-foreground tabular-nums">
                            {count}
                          </span>
                        )}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </nav>
            <div className="pb-3 md:hidden">
              <Select
                value={section}
                onValueChange={(key) => {
                  if (key) setSection(key);
                }}
              >
                <SelectTrigger aria-label={gt("My profile")}>{labels[section]}</SelectTrigger>
                <SelectPopup>
                  {profileSections.map(({ key, icon: Icon }) => (
                    <SelectItem key={key} value={key}>
                      <Icon />
                      {labels[key]}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          </div>
          <ScrollArea key={section} scrollFade>
            <div className="px-5 pb-5 md:pt-5">
              <h2 className="mb-4 pr-8 text-base leading-7 font-semibold max-md:sr-only">
                {labels[section]}
              </h2>
              <ProfileFields section={section} form={form} />
            </div>
          </ScrollArea>
        </div>
        <DialogFooter>
          <div className="me-auto min-w-0 self-center sm:pe-3">
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : (
              <DialogDescription>
                {dirty ? gt("Unsaved changes") : gt("Changes only apply to new documents.")}
              </DialogDescription>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => form.requestLeave(onClose)}>
              {gt("Cancel")}
            </Button>
            <Button disabled={busy || !dirty} onClick={() => void save()}>
              {busy && <Spinner />}
              {gt("Save profile")}
            </Button>
          </div>
        </DialogFooter>
        {form.confirmation}
      </DialogPopup>
    </Dialog>
  );
}
