import { msg, useGT, useMessages } from "gt-react";

import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { SETTINGS_SECTION_LABELS } from "./settingsSearch";

const SETTINGS_LABEL = msg("Settings");

const SETTINGS_BREADCRUMB_LABELS: Readonly<Record<string, string>> = {
  ...SETTINGS_SECTION_LABELS,
  "/settings/open-source-licenses": msg("Open source licenses"),
};

function settingsBreadcrumbLabel(pathname: string): string | null {
  const normalizedPathname = pathname.replace(/\/+$/, "") || "/";
  return SETTINGS_BREADCRUMB_LABELS[normalizedPathname] ?? null;
}

export function SettingsBreadcrumb({ pathname }: { pathname: string }) {
  const gt = useGT();
  const m = useMessages();
  const sectionLabel = settingsBreadcrumbLabel(pathname);

  return (
    <WorkspaceBreadcrumb
      className="@container/crumbs min-w-0 flex-1"
      ariaLabel={gt("Settings breadcrumb")}
    >
      {sectionLabel ? (
        <>
          <WorkspaceBreadcrumbItem className="@max-[14rem]/crumbs:hidden">
            {m(SETTINGS_LABEL)}
          </WorkspaceBreadcrumbItem>
          <WorkspaceBreadcrumbSeparator className="@max-[14rem]/crumbs:hidden" />
        </>
      ) : null}
      <WorkspaceBreadcrumbItem current>
        <WorkspaceBreadcrumbText>{m(sectionLabel ?? SETTINGS_LABEL)}</WorkspaceBreadcrumbText>
      </WorkspaceBreadcrumbItem>
    </WorkspaceBreadcrumb>
  );
}
