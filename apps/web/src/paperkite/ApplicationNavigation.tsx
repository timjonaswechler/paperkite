import type { LetterStatus } from "@paperkite/contracts/documents";
import { ApplicationHeaderRef } from "./ApplicationPanel";
import { ApplicationAttachments } from "./documents/Attachments";
import { ApplicationDocuments } from "./documents/ApplicationDocuments";
import { useGT } from "gt-react";
import { FolderDown, LayoutDashboard, Mail, Paperclip, UserRound } from "lucide-react";
import { lazy, Suspense, useContext, type ReactNode, type Ref } from "react";
import { Spinner } from "../components/ui/spinner";
import { ProjectMonogram } from "../components/ProjectMonogram";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";

import { Select, SelectItem, SelectPopup, SelectTrigger } from "../components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { deriveProjectIdentity } from "../projectIdentity";

const ApplicationPackage = lazy(() => import("./documents/ApplicationPackage"));

export function ApplicationNavigation({
  letter,
  refreshLetters,
  discardRef,
  applicationId,
  controls,
  selected,
  setSelected,
  company,
  position,
  children,
  error,
}: {
  discardRef: Ref<() => void>;
  letter: LetterStatus | undefined;
  refreshLetters: () => void;
  applicationId: string;
  controls: ReactNode;
  selected: string;
  setSelected: (area: string) => void;
  company: string;
  position: string;
  children: ReactNode;
  error: string;
}) {
  const gt = useGT();
  const headerRef = useContext(ApplicationHeaderRef);
  const areas = [
    { id: "overview", label: gt("Overview"), icon: LayoutDashboard },
    {
      id: "cv",
      label: gt("CV"),
      icon: UserRound,
    },
    {
      id: "cover",
      label: gt("Cover letter"),
      icon: Mail,
    },
    { id: "attachments", label: gt("Application attachments"), icon: Paperclip },
    {
      id: "package",
      label: gt("Application package"),
      icon: FolderDown,
    },
  ] as const;
  const area = areas.find((item) => item.id === selected) ?? areas[0];
  const identity = deriveProjectIdentity(company);
  return (
    <div className="@container/application flex h-full min-w-0 flex-col">
      <div ref={headerRef} className="shrink-0">
        <WorkspacePageHeader className="pr-(--workspace-controls-right)">
          <WorkspaceBreadcrumb ariaLabel={gt("Application navigation")} className="flex-1">
            <WorkspaceBreadcrumbItem className="shrink gap-1.5">
              <ProjectMonogram text={identity.monogram} color={identity.color} />
              <WorkspaceBreadcrumbText title={company}>{company}</WorkspaceBreadcrumbText>
            </WorkspaceBreadcrumbItem>
            <WorkspaceBreadcrumbSeparator />
            <WorkspaceBreadcrumbItem className="shrink">
              <WorkspaceBreadcrumbText title={position}>{position}</WorkspaceBreadcrumbText>
            </WorkspaceBreadcrumbItem>
            <WorkspaceBreadcrumbSeparator />
            <WorkspaceBreadcrumbItem current className="max-w-[40%] shrink-0">
              <h1 className="min-w-0">
                <WorkspaceBreadcrumbText title={area.label}>{area.label}</WorkspaceBreadcrumbText>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {controls}
        </WorkspacePageHeader>
      </div>
      <div className="shrink-0 border-b p-3">
        <div className="min-w-0 @min-[45rem]/application:hidden">
          <Select
            value={area.id}
            onValueChange={(value) => {
              if (value) setSelected(value);
            }}
          >
            <SelectTrigger aria-label={gt("Application sections")}>
              <area.icon />
              <span className="truncate">{area.label}</span>
            </SelectTrigger>
            <SelectPopup>
              {areas.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  <span className="flex items-center gap-2">
                    <item.icon className="size-4" />
                    {item.label}
                  </span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <div className="hidden min-w-0 @min-[45rem]/application:block">
          <ToggleGroup
            className="max-w-full flex-wrap"
            aria-label={gt("Application sections")}
            value={[area.id]}
            onValueChange={(values) => {
              const next = areas.find((item) => item.id === values[0]);
              if (next) setSelected(next.id);
            }}
          >
            {areas.map((item) => (
              <ToggleGroupItem key={item.id} value={item.id}>
                <item.icon />
                {item.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </div>
      <div key={area.id} className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div
          className={
            area.id === "cv" || area.id === "cover" || area.id === "package"
              ? "mx-auto max-w-7xl px-4 py-5 lg:px-8"
              : "mx-auto max-w-3xl space-y-6 px-5 py-6 lg:px-9"
          }
        >
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {area.id === "overview" ? (
            children
          ) : area.id === "cv" || area.id === "cover" ? (
            <ApplicationDocuments
              letter={letter}
              refreshLetters={refreshLetters}
              discardRef={discardRef}
              applicationId={applicationId}
              kind={area.id}
            />
          ) : area.id === "attachments" ? (
            <ApplicationAttachments key={applicationId} applicationId={applicationId} />
          ) : (
            <Suspense fallback={<Spinner />}>
              <ApplicationPackage key={applicationId} applicationId={applicationId} />
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
}
