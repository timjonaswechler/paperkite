import { ProfileAttachments } from "./Attachments";
import type { Library } from "@paperkite/contracts/documents";
import { useGT } from "gt-react";
import { useState } from "react";
import { useAppRouteModalCloseGuard } from "../../components/AppRouteModal";
import { SettingsPageContainer, SettingsSection } from "../../components/settings/settingsLayout";
import { Button } from "../../components/ui/button";
import { Spinner } from "../../components/ui/spinner";
import { DocumentSetup } from "./TemplateImport";
import { DocumentLibrary } from "./Controls";
import { ProfileFields, profileSections, useProfileForm } from "./ProfileEditor";

function ProfileSettings({ initial, reload }: { initial: Library["profile"]; reload: () => void }) {
  const gt = useGT();
  const [profile, setProfile] = useState(initial);
  const form = useProfileForm(profile);
  useAppRouteModalCloseGuard(form.requestLeave);
  const { busy, dirty, error, labels } = form;
  const save = async () => {
    const fields = await form.save();
    if (fields) setProfile({ fields, revision: profile.revision + 1 });
  };
  return (
    <>
      <SettingsPageContainer>
        <p className="px-3 text-sm text-muted-foreground sm:px-4">
          {gt("Anyone with access to this server can view and edit this profile.")}
        </p>
        {profileSections.map(({ key, icon: Icon }) => (
          <SettingsSection
            key={key}
            id={`profile-${key}`}
            title={labels[key]}
            icon={<Icon className="size-4" />}
            variant="plain"
          >
            <ProfileFields section={key} form={form} />
          </SettingsSection>
        ))}
        <SettingsSection id="attachment-library" title={gt("Attachment library")} variant="plain">
          <ProfileAttachments />
        </SettingsSection>
        <SettingsSection
          id="document-templates"
          title={gt("Document templates (optional)")}
          variant="plain"
        >
          <fieldset disabled={busy || dirty}>
            <DocumentSetup onSaved={reload} />
          </fieldset>
        </SettingsSection>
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
