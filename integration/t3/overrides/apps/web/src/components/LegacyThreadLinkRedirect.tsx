import { T } from "gt-react";

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty";
import { SidebarInset } from "./ui/sidebar";

export function LegacyThreadLinkRedirect() {
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>
            <T>Thread unavailable</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>Could not open the link</T>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </SidebarInset>
  );
}
