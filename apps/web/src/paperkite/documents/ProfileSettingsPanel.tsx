import { entryText } from "@paperkite/core/Documents";
import { Pencil, PenLine } from "lucide-react";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogPanel,
  DialogPopup,
  DialogFooter,
} from "../../components/ui/dialog";
import type { Library } from "@paperkite/contracts/documents";
import { useGT } from "gt-react";
import { useState } from "react";
import { useAppRouteModalCloseGuard } from "../../components/AppRouteModal";
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../../components/settings/settingsLayout";
import { Button } from "../../components/ui/button";
import { Spinner } from "../../components/ui/spinner";
import { DocumentLibrary } from "./Controls";
import { ProfileCv } from "./ProfileCv";
import { ProfileFields, useProfileForm } from "./ProfileEditor";

function ProfileSettings({ initial, reload }: { initial: Library["profile"]; reload: () => void }) {
  const gt = useGT();
  const [profile, setProfile] = useState(initial);
  const form = useProfileForm(profile);
  useAppRouteModalCloseGuard(form.requestLeave);
  const { busy, dirty, error, labels } = form;
  const [editing, setEditing] = useState<{
    section: "personal" | "signature";
    before: typeof form.fields;
  } | null>(null);
  const cancel = () => {
    if (editing) form.setFields(editing.before);
    setEditing(null);
  };
  const value = (key: string) =>
    entryText(form.fields.find((f) => f.key === key)?.entries[0] ?? "");
  const name = value("name") || [value("firstName"), value("lastName")].filter(Boolean).join(" ");
  const signature = form.fields.find((f) => f.key === "signature")?.signature;
  const signed = !!signature;
  const signatureChanged =
    signature !== profile.fields.find((f) => f.key === "signature")?.signature;
  const save = async () => {
    const fields = await form.save();
    if (fields) setProfile({ fields, revision: profile.revision + 1 });
  };
  return (
    <>
      <SettingsPageContainer>
        <SettingsSection title={gt("My profile")}>
          <SettingsRow
            id="profile-personal"
            title={labels.personal}
            description={
              [name, value("email")].filter(Boolean).join(" · ") ||
              gt("Name, contact details, address and professional summary")
            }
            className="wrap-anywhere"
            control={
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setEditing({ section: "personal", before: form.fields })}
              >
                <Pencil />
                {gt("Edit")}
              </Button>
            }
          />
          <SettingsRow
            id="profile-signature"
            title={labels.signature}
            description={
              signatureChanged
                ? gt("Unsaved changes")
                : signed
                  ? gt("Signature saved")
                  : gt("Draw your signature or upload an image.")
            }
            control={
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setEditing({ section: "signature", before: form.fields })}
              >
                <PenLine />
                {signed ? gt("Change") : gt("Add signature")}
              </Button>
            }
          />
          <ProfileCv form={form} />
        </SettingsSection>
        {editing && (
          <Dialog
            open
            disablePointerDismissal
            onOpenChange={(open) => {
              if (!open) cancel();
            }}
          >
            <DialogPopup>
              <DialogHeader>
                <DialogTitle>{labels[editing.section]}</DialogTitle>
              </DialogHeader>
              <DialogPanel>
                <ProfileFields section={editing.section} form={form} />
              </DialogPanel>
              <DialogFooter>
                <Button variant="outline" onClick={cancel}>
                  {gt("Cancel")}
                </Button>
                <Button onClick={() => setEditing(null)}>{gt("Apply")}</Button>
              </DialogFooter>
            </DialogPopup>
          </Dialog>
        )}
      </SettingsPageContainer>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
        {error ? (
          <p role="alert" className="me-auto text-sm text-destructive">
            {error}
          </p>
        ) : (
          <p role="status" className="me-auto text-sm text-muted-foreground">
            {dirty
              ? gt("Unsaved changes")
              : profile !== initial
                ? gt("Saved")
                : gt("Changes only apply to new documents.")}
          </p>
        )}
        {error ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => form.requestLeave(reload)}
          >
            {gt("Reload")}
          </Button>
        ) : dirty ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={form.discard}>
            {gt("Discard")}
          </Button>
        ) : null}
        <Button size="sm" disabled={busy || !dirty} onClick={() => void save()}>
          {busy && <Spinner />}
          {gt("Save profile")}
        </Button>
      </div>
      {form.confirmation}
    </>
  );
}

export function ProfileSettingsPanel() {
  return (
    <DocumentLibrary applicationId={null} kind="cv">
      {(library, reload) => <ProfileSettings initial={library.profile} reload={reload} />}
    </DocumentLibrary>
  );
}
