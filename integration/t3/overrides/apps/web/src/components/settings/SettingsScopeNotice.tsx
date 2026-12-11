import { useLocation, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { Button } from "../ui/button";
import { SettingsPageContainer } from "./settingsLayout";
import type { SettingsScopeSearch } from "./settingsScope";
import { useSettingsScope } from "./SettingsScopeContext";

export function SettingsScopeNotice({
  children,
  target,
  targetId,

  inline = false,
}: {
  children: string;
  inline?: boolean;
  target: "environment" | "all" | "project" | "checkout";
  targetId?: string;
}) {
  const gt = useGT();
  const { selectScope, groups, scope } = useSettingsScope();
  const navigate = useNavigate({ from: "/settings" });
  const pathname = useLocation({ select: (location) => location.pathname });
  const choices: {
    label: string;
    search: SettingsScopeSearch;
  }[] =
    target === "project" || target === "checkout"
      ? groups.map((group) => ({
          label: group.displayName,
          search: { project: group.projectKey },
        }))
      : [{ label: gt("Defaults"), search: {} }];
  const notice = (
    <div className="space-y-3 px-3 sm:px-4">
      <p role="status" className="text-sm text-muted-foreground">
        {scope.kind === "unavailable" ? scope.message : children}
      </p>
      <div className="flex flex-wrap gap-2">
        {choices.map((choice) => (
          <Button
            key={JSON.stringify(choice.search)}
            variant="outline"
            size="sm"
            onClick={() => {
              if (targetId) {
                void navigate({
                  to: pathname,
                  search: {
                    project: undefined,
                    ...choice.search,
                  },
                  hash: targetId,
                });
              } else selectScope(choice.search);
            }}
          >
            {choice.label}
            <ChevronRightIcon aria-hidden />
          </Button>
        ))}
      </div>
    </div>
  );
  return inline ? notice : <SettingsPageContainer>{notice}</SettingsPageContainer>;
}
