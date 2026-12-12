import { useGT } from "gt-react";
import { PanelRightIcon, FolderDown, LayoutDashboard, Mail, UserRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ProjectMonogram } from "../components/ProjectMonogram";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { FileSurfaceAction } from "../components/files/fileSurfaceChrome";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { deriveProjectIdentity } from "../projectIdentity";

export function ApplicationNavigation({
  filesOpen,
  filesAvailable,
  onToggleFiles,
  company,
  position,
  actions,
  children,
  error,
}: {
  filesOpen: boolean;
  filesAvailable: boolean;
  onToggleFiles: () => void;
  company: string;
  position: string;
  actions: ReactNode;
  children: ReactNode;
  error: string;
}) {
  const gt = useGT();
  const areas = [
    { id: "overview", label: gt("Overview"), icon: LayoutDashboard },
    {
      id: "cv",
      label: gt("CV"),
      icon: UserRound,
      empty: gt("No CV has been added to this application yet."),
    },
    {
      id: "cover",
      label: gt("Cover letter"),
      icon: Mail,
      empty: gt("No cover letter has been added to this application yet."),
    },
    {
      id: "package",
      label: gt("Application package"),
      icon: FolderDown,
      empty: gt("No application package has been created yet."),
    },
  ] as const;
  const [selected, setSelected] = useState<(typeof areas)[number]["id"]>("overview");
  const area = areas.find((item) => item.id === selected) ?? areas[0];
  const identity = deriveProjectIdentity(company);
  return (
    <div className="flex h-full min-w-0 flex-col">
      <WorkspacePageHeader>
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
        <FileSurfaceAction
          label={gt("File explorer")}
          pressed={filesOpen}
          disabled={!filesAvailable}
          onPress={onToggleFiles}
        >
          <PanelRightIcon className="size-4" data-right-panel-toggle />
        </FileSurfaceAction>
      </WorkspacePageHeader>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b p-3">
        <div className="overflow-x-auto">
          <ToggleGroup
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
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>
      <div key={area.id} className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto max-w-3xl space-y-6 px-5 py-6 lg:px-9">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {area.id === "overview" ? (
            children
          ) : (
            <section className="flex flex-col items-center gap-3 py-16 text-center">
              <area.icon className="size-7 text-muted-foreground" aria-hidden="true" />
              <h2 className="text-lg font-medium">{area.label}</h2>
              <p className="text-sm text-muted-foreground">{area.empty}</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
