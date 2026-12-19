import type { Application } from "@t3tools/contracts/single-server/applications";
import { useGT } from "gt-react";
import {
  BriefcaseBusinessIcon,
  CheckIcon,
  FolderIcon,
  FolderPlusIcon,
  ChevronDownIcon,
} from "lucide-react";
import {
  ADD_PROJECT_SCOPE_ITEM_VALUE,
  filterSidebarProjectScopeItems,
  reduceSidebarProjectScopeMenuState,
} from "../components/Sidebar.logic";
import { SidebarContent, SidebarGroup, SidebarMenuButton } from "../components/ui/sidebar";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
  useComboboxFilter,
} from "../components/ui/combobox";
import { createContext, useContext, useReducer, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The native sidebar moves into a sheet on narrow screens. Keep selection and
// unsaved edits in the workspace while the navigation host mounts and unmounts.
type RegisterNode = (node: HTMLDivElement | null) => void;
const Host = createContext<HTMLDivElement | null>(null);
const Register = createContext<RegisterNode | null>(null);
const RegisterList = createContext<RegisterNode | null>(null);
const ApplicationsVisible = createContext(false);

const SignalHost = createContext<{
  trigger: HTMLButtonElement | null;
  tooltip: HTMLSpanElement | null;
} | null>(null);
const RegisterSignal = createContext<{
  trigger: (node: HTMLButtonElement | null) => void;
  tooltip: (node: HTMLSpanElement | null) => void;
} | null>(null);

export function ApplicationSidebarProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [tooltip, setTooltip] = useState<HTMLSpanElement | null>(null);
  return (
    <Register value={setHost}>
      <RegisterList value={setList}>
        <ApplicationsVisible value={list !== null}>
          <RegisterSignal value={{ trigger: setTrigger, tooltip: setTooltip }}>
            <SignalHost value={{ trigger, tooltip }}>
              <Host value={host}>{children}</Host>
            </SignalHost>
          </RegisterSignal>
        </ApplicationsVisible>
      </RegisterList>
    </Register>
  );
}

export function ApplicationSidebarSlot() {
  const register = useContext(Register);
  return register ? <div ref={register} className="contents" /> : null;
}

export function useApplicationSidebar() {
  const enabled = useContext(Register) !== null;
  const applications = useContext(ApplicationsVisible);
  return enabled ? { applications } : null;
}

export function WorkspaceSidebar({
  chats,
  disabled,
  onSwitch,
  action,
  children,
}: {
  chats: boolean;
  disabled: boolean;
  onSwitch: () => void;
  action: ReactNode;
  children?: ReactNode;
}) {
  const gt = useGT();
  const host = useContext(Host);
  const registerList = useContext(RegisterList);
  const area = chats ? "chats" : "applications";
  return host
    ? createPortal(
        <>
          <SidebarGroup className="shrink-0">
            <div className="flex items-center gap-1">
              <ToggleGroup
                aria-label={gt("Workspace")}
                size="compact"
                value={[area]}
                disabled={disabled}
                onValueChange={([next]) => {
                  if (next && next !== area) onSwitch();
                }}
                className="min-w-0 flex-1"
              >
                <ToggleGroupItem value="applications" className="min-w-0 flex-auto">
                  <span className="truncate">{gt("Applications")}</span>
                </ToggleGroupItem>
                <ToggleGroupItem value="chats" className="min-w-0 grow">
                  <span className="truncate">{gt("Chats")}</span>
                </ToggleGroupItem>
              </ToggleGroup>
              {action}
            </div>
          </SidebarGroup>
          {!chats && (
            <SidebarContent ref={registerList} className="min-h-full">
              {children}
            </SidebarContent>
          )}
        </>,
        host,
      )
    : null;
}

export function ApplicationPicker({
  records,
  scope,
  disabled,
  onAdd,
  onScope,
}: {
  records: readonly Application[];
  scope: string | null;
  disabled: boolean;
  onAdd: () => void;
  onScope: (id: string | null) => void;
}) {
  const gt = useGT();
  const [menu, dispatch] = useReducer(reduceSidebarProjectScopeMenuState, {
    open: false,
    query: "",
  });
  const filter = useComboboxFilter();
  const items = [
    { value: ADD_PROJECT_SCOPE_ITEM_VALUE, label: gt("Add application"), row: null },
    { value: "all", label: gt("All applications"), row: null },
    ...records.map((row) => ({ value: row.id, label: row.company + " · " + row.position, row })),
  ];
  const filtered = filterSidebarProjectScopeItems({
    items,
    query: menu.query,
    matches: (item, query) => filter.contains(item, query, (candidate) => candidate.label),
  });
  const selected = items.find((item) => item.value === (scope ?? "all")) ?? null;
  return (
    <>
      <Combobox
        disabled={disabled}
        items={items}
        filteredItems={filtered}
        autoHighlight
        itemToStringLabel={(item) => item.label}
        isItemEqualToValue={(a, b) => a.value === b.value}
        open={menu.open}
        onOpenChange={(open, details) => {
          if (!details.isCanceled) dispatch({ type: "open-changed", open });
        }}
        value={selected}
        onValueChange={(item) => {
          if (!item) return;
          dispatch({ type: "open-changed", open: false });
          if (item.value === ADD_PROJECT_SCOPE_ITEM_VALUE) onAdd();
          else onScope(item.row?.id ?? null);
        }}
      >
        <ComboboxTrigger render={<SidebarMenuButton aria-label={gt("Applications")} />}>
          {scope ? <BriefcaseBusinessIcon className="size-4" /> : <FolderIcon className="size-4" />}
          <span className="min-w-0 flex-1 truncate">{selected?.label}</span>
          <ChevronDownIcon className="size-3.5" />
        </ComboboxTrigger>
        <ComboboxPopup
          align="start"
          collisionAvoidance={{ side: "flip", align: "shift" }}
          className="w-[min(18rem,var(--available-width))] overflow-hidden"
          finalFocus={(closeType) => closeType === "keyboard"}
        >
          <ComboboxSearchInput
            aria-label={gt("Search applications")}
            placeholder={gt("Search applications...")}
            value={menu.query}
            onChange={(event) => dispatch({ type: "query-changed", query: event.target.value })}
          />
          <ComboboxEmpty>{gt("No results found.")}</ComboboxEmpty>
          <ComboboxList>
            {(item: (typeof items)[number]) => {
              const Icon = item.row
                ? BriefcaseBusinessIcon
                : item.value === "all"
                  ? FolderIcon
                  : FolderPlusIcon;
              return (
                <ComboboxItem key={item.value} value={item}>
                  <span className="relative flex shrink-0">
                    <Icon className="size-4" />
                    {selected?.value === item.value && (
                      <span className="pointer-events-none absolute -right-1 -bottom-1 grid size-3 place-items-center rounded-full bg-primary ring-2 ring-popover">
                        <CheckIcon
                          className="size-2 text-primary-foreground"
                          strokeWidth={4}
                          aria-hidden
                        />
                      </span>
                    )}
                  </span>
                  {item.row ? (
                    <span className="min-w-0 whitespace-normal wrap-anywhere">
                      <span className="block">{item.row.company}</span>
                      <span className="block text-xs text-muted-foreground">
                        {item.row.position}
                      </span>
                    </span>
                  ) : (
                    <span className="truncate">{item.label}</span>
                  )}
                </ComboboxItem>
              );
            }}
          </ComboboxList>
        </ComboboxPopup>
      </Combobox>
    </>
  );
}

export function usePreparationSignalTargets() {
  return useContext(RegisterSignal);
}

export function PreparationSignal({
  children,
  tooltip,
}: {
  children: ReactNode;
  tooltip: ReactNode;
}) {
  const host = useContext(SignalHost);
  if (!host?.trigger) return null;
  return (
    <>
      {createPortal(children, host.trigger)}
      {host.tooltip && createPortal(tooltip, host.tooltip)}
    </>
  );
}
