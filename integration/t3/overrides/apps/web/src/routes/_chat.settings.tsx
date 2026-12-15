import { Outlet, createFileRoute, redirect, useLocation } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { RotateCcwIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { AppRouteModal, AppRouteModalClose } from "../components/AppRouteModal";
import { SettingsBreadcrumb } from "../components/settings/SettingsBreadcrumb";
import { useSettingsRestore } from "../components/settings/SettingsPanels";
import {
  SettingsScopeProvider,
  useSettingsScope,
} from "../components/settings/SettingsScopeContext";
import { SettingsScopeNotice } from "../components/settings/SettingsScopeNotice";
import { SETTINGS_DEVICE_ONLY_PATHS } from "../components/settings/SettingsScopeSentence";
import { SettingsSidebarNav } from "../components/settings/SettingsSidebarNav";
import { SettingsPageContainer } from "../components/settings/settingsLayout";
import {
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "../components/settings/settingsScopeNavigation";
import {
  getSettingsSearchTargetScope,
  getThreadAutoSettlementSearchAvailability,
  isSettingsSearchScopeAvailable,
  movedSettingsPath,
} from "../components/settings/settingsSearch";
import { Button } from "../components/ui/button";
import { workspaceAreaProps } from "../lib/workspaceFocus";

function RestoreDeviceDefaultsButton({ onRestored }: { onRestored: () => void }) {
  const { changedSettingLabels, restoreDefaults } = useSettingsRestore(onRestored);
  return (
    <Button
      size="xs"
      variant="ghost"
      disabled={changedSettingLabels.length === 0}
      onClick={() => void restoreDefaults()}
    >
      <RotateCcwIcon className="mx-1 size-3.5" />
      <span className="max-sm:sr-only">
        <T>Restore device defaults</T>
      </span>
    </Button>
  );
}
export function SettingsScopeBoundary({ children }: { children: ReactNode }) {
  const { scope, server } = useSettingsScope();
  const gt = useGT();
  const m = useMessages();
  const hash = useLocation({ select: (location) => location.hash });
  const searchTarget = getSettingsSearchTargetScope(hash);
  if (scope.kind === "unavailable")
    return (
      <SettingsPageContainer>
        <p role="status" className="text-sm text-muted-foreground">
          {scope.message}
        </p>
      </SettingsPageContainer>
    );
  const supported = searchTarget?.requiresThreadAutoSettlement
    ? getThreadAutoSettlementSearchAvailability(server, scope).isTargetAvailable
    : true;
  if (searchTarget && !supported)
    return (
      <SettingsScopeNotice target="environment" targetId={hash}>
        {gt("{title} requires server support. Update the server to continue.", {
          title: m(searchTarget.title),
        })}
      </SettingsScopeNotice>
    );
  if (searchTarget && !isSettingsSearchScopeAvailable(searchTarget.scope, scope.kind))
    return (
      <SettingsScopeNotice
        target={
          searchTarget.scope === "project" || searchTarget.scope === "checkout"
            ? "project"
            : "environment"
        }
        targetId={hash}
      >
        {gt(
          "{title} is not available for the selected target. Choose its owning scope to continue.",
          { title: m(searchTarget.title) },
        )}
      </SettingsScopeNotice>
    );
  return children;
}
function SettingsContentLayout() {
  const gt = useGT();
  const contentArea = workspaceAreaProps("settings", 1, gt("Settings content"));
  const location = useLocation();
  const { search } = useSettingsScope();
  const [restoreSignal, setRestoreSignal] = useState(0);
  return (
    <AppRouteModal label={gt("Settings")}>
      <div className="relative flex min-h-0 flex-1">
        <SettingsSidebarNav pathname={location.pathname} />
        <div {...contentArea} className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-3 border-b ps-5 pe-2">
            <SettingsBreadcrumb pathname={location.pathname} />
            <div className="ms-auto flex shrink-0 items-center gap-1">
              {location.pathname === "/settings/general" ? (
                <RestoreDeviceDefaultsButton
                  onRestored={() => setRestoreSignal((value) => value + 1)}
                />
              ) : null}
              <AppRouteModalClose />
            </div>
          </header>
          <div
            key={`${JSON.stringify(search)}:${restoreSignal}`}
            className="min-h-0 flex flex-1 flex-col"
          >
            <SettingsScopeBoundary>
              <Outlet />
            </SettingsScopeBoundary>
          </div>
        </div>
      </div>
    </AppRouteModal>
  );
}
function SettingsRouteLayout() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  return (
    <SettingsScopeProvider
      search={search}
      deviceOnly={SETTINGS_DEVICE_ONLY_PATHS.has(pathname)}
      onChange={(next) => {
        void navigate({
          to: pathname,
          search: () => ({ project: next.project, unsupportedScope: next.unsupportedScope }),
          hash: "",
          resetScroll: false,
        });
      }}
    >
      <SettingsContentLayout />
    </SettingsScopeProvider>
  );
}
export const Route = createFileRoute("/_chat/settings")({
  validateSearch: validateSettingsRouteSearch,
  search: { middlewares: [retainSettingsScope] },
  beforeLoad: async ({ location }) => {
    if (location.pathname === "/settings")
      throw redirect({ to: "/settings/general", replace: true });
    if (location.pathname === "/settings/connections")
      throw redirect({
        to: "/settings/maintenance",
        hash: "connections-environment",
        replace: true,
      });
    const moved = movedSettingsPath(location.pathname, location.hash);
    if (moved) throw redirect({ to: moved, search: true, hash: true, replace: true });
  },
  component: SettingsRouteLayout,
});
