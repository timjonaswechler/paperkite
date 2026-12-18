import type { SetupChoice } from "@paperkite/contracts/setup";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useState } from "react";
import { WelcomeLayout, useWelcomeAgents } from "../components/onboarding/WelcomePage";
import { SettingsRow, SettingsSection } from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import { Spinner } from "../components/ui/spinner";
import { SetupCoverLetterRow, useAnalysisSettings } from "./documents/DocumentAnalysisRow";
import { requestSetup, useSetup } from "./useSetup";

export function FirstStart({ onCreate }: { onCreate: () => void }) {
  const gt = useGT();
  const navigate = useNavigate();
  const { status, retry } = useSetup();
  const drafting = useAnalysisSettings("cover");
  const { readyCount, checking } = useWelcomeAgents();
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function leave(decision?: SetupChoice["decision"]) {
    if (leaving) return;
    setLeaving(true);
    setFailed(false);
    if (decision && !(await requestSetup({ decision }))) {
      setLeaving(false);
      setFailed(true);
      return;
    }
    await navigate({ to: "/", replace: true });
  }
  const returning = status?.state === "existing" || status?.preparing;
  const started =
    status?.state === "started" || (status?.state === "fresh" && !!drafting.value?.revision);
  const busy = leaving || drafting.busy;
  const title = gt("Welcome to Paperkite");
  if (!status)
    return (
      <WelcomeLayout title={title}>
        {status === undefined ? (
          <Spinner />
        ) : (
          <div className="mt-4 space-y-3">
            <p role="alert">{gt("Could not load setup.")}</p>
            <Button variant="outline" onClick={retry}>
              {gt("Retry")}
            </Button>
            <Button variant="ghost" onClick={() => void leave()}>
              {gt("Go to applications")}
            </Button>
          </div>
        )}
      </WelcomeLayout>
    );
  const templateProgress = status.pendingImport
    ? gt("Resume an unfinished import.")
    : status.cv && status.cover
      ? gt("Both default templates are set.")
      : status.cv
        ? gt("Default CV template selected.")
        : status.cover
          ? gt("Default cover letter template selected.")
          : gt(
              "Choose a default for your CV and cover letter. You can also import a TeX file or ZIP.",
            );
  return (
    <WelcomeLayout title={title}>
      <p className="mt-2 text-sm text-muted-foreground">
        {returning
          ? gt("You can update these settings at any time.")
          : gt("All you need is the company and position. You can add documents later.")}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {returning ? (
          <Button disabled={busy} onClick={() => void leave()}>
            {gt("Go to applications")}
          </Button>
        ) : (
          <>
            <Button disabled={busy} onClick={onCreate}>
              {gt("Create first application")}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void leave(started ? "completed" : status.state === "fresh" ? "skipped" : undefined)
              }
            >
              {started
                ? gt("Finish setup")
                : status.state === "fresh"
                  ? gt("Skip setup")
                  : gt("Go to applications")}
            </Button>
          </>
        )}
      </div>
      {failed && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {gt("Could not confirm your choice. Try again.")}
        </p>
      )}
      <div className="mt-8 space-y-5">
        <SettingsSection
          title={gt("Optional setup")}
          headerAction={
            <span className="self-center text-xs text-muted-foreground">
              {gt("Your details and files are stored on this server.")}
            </span>
          }
        >
          <SettingsRow
            title={gt("My profile")}
            description={
              status.profile
                ? gt("Profile details saved.")
                : gt("Name, contact details and address")
            }
            control={
              <Button
                size="sm"
                variant="outline"
                render={<Link to="/settings/profile" hash="profile-personal" />}
              >
                {gt("Open profile")}
              </Button>
            }
          />
          <SettingsRow
            title={gt("Signature")}
            description={
              status.signature
                ? gt("Signature saved")
                : gt("Draw your signature or upload an image.")
            }
            control={
              <Button
                size="sm"
                variant="outline"
                render={<Link to="/settings/profile" hash="profile-signature" />}
              >
                {status.signature ? gt("Change") : gt("Add signature")}
              </Button>
            }
          />
          <SettingsRow
            title={gt("Document templates")}
            description={templateProgress}
            control={
              <Button
                size="sm"
                variant="outline"
                render={<Link to="/settings/document-templates" />}
              >
                {gt("Manage templates")}
              </Button>
            }
          />
        </SettingsSection>
        <SettingsSection title={gt("Optional AI assistance")}>
          <SettingsRow
            title={gt("Agents and projects")}
            description={
              readyCount
                ? gt("An agent is ready.")
                : checking
                  ? gt("Checking…")
                  : gt("You can create applications without an AI provider.")
            }
            control={
              <Button size="sm" variant="outline" render={<Link to="/welcome" hash="agents" />}>
                {gt("Set up agents")}
              </Button>
            }
          />
          <SetupCoverLetterRow state={drafting} ready={readyCount > 0} />
        </SettingsSection>
        <p className="px-3 text-xs leading-normal text-muted-foreground sm:px-4">
          {gt("You can reopen this page in Settings → About.")}
        </p>
      </div>
    </WelcomeLayout>
  );
}
