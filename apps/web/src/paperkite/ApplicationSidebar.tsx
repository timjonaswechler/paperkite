import type { Application } from "@t3tools/contracts/single-server/applications";
import { useGT } from "gt-react";
import {
  BriefcaseBusinessIcon,
  CheckIcon,
  FolderIcon,
  FolderPlusIcon,
  SquarePenIcon,
} from "lucide-react";
import {
  ADD_PROJECT_SCOPE_ITEM_VALUE,
  filterSidebarProjectScopeItems,
  reduceSidebarProjectScopeMenuState,
} from "../components/Sidebar.logic";
import { SidebarHeaderIconButton } from "../components/sidebar/SidebarThreadHeader";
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
const Host = createContext<HTMLDivElement | null>(null);
const Register = createContext<((node: HTMLDivElement | null) => void) | null>(null);

const PickerHost = createContext<HTMLDivElement | null>(null);
const RegisterPicker = createContext<((node: HTMLDivElement | null) => void) | null>(null);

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
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [tooltip, setTooltip] = useState<HTMLSpanElement | null>(null);
  const [picker, setPicker] = useState<HTMLDivElement | null>(null);
  return (
    <RegisterPicker value={setPicker}>
      <PickerHost value={picker}>
        <Register value={setHost}>
          <RegisterSignal value={{ trigger: setTrigger, tooltip: setTooltip }}>
            <SignalHost value={{ trigger, tooltip }}>
              <Host value={host}>{children}</Host>
            </SignalHost>
          </RegisterSignal>
        </Register>
      </PickerHost>
    </RegisterPicker>
  );
}

export function ApplicationSidebarSlot() {
  const register = useContext(Register);
  return register ? <div ref={register} className="flex grow flex-col empty:hidden" /> : null;
}

export function ApplicationSidebar({ children }: { children: ReactNode }) {
  const host = useContext(Host);
  return host ? createPortal(children, host) : null;
}

export function useApplicationSidebar() {
  return useContext(RegisterPicker) !== null;
}

export function ApplicationPickerSlot() {
  const register = useContext(RegisterPicker);
  return register ? <div ref={register} className="contents" /> : null;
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
  const host = useContext(PickerHost);
  const [menu, dispatch] = useReducer(reduceSidebarProjectScopeMenuState, {
    open: false,
    query: "",
  });
  const filter = useComboboxFilter();
  if (!host) return null;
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
  return createPortal(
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
        <ComboboxTrigger render={<SidebarHeaderIconButton label={gt("Applications")} />}>
          {scope ? <BriefcaseBusinessIcon className="size-4" /> : <FolderIcon className="size-4" />}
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
      <SidebarHeaderIconButton label={gt("New application")} disabled={disabled} onClick={onAdd}>
        <SquarePenIcon />
      </SidebarHeaderIconButton>
    </>,
    host,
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
