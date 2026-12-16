import { useGT } from "gt-react";
import { ArrowDownUp, ListFilter, Search, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuGroup,
  MenuGroupLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuCheckboxItem,
} from "../../components/ui/menu";
import { Button } from "../../components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group";

export function DocumentSearch({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const gt = useGT();
  return (
    <InputGroup className="min-w-0 flex-1">
      <InputGroupAddon className="@max-[14rem]/documents:hidden">
        <Search aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        aria-label={label}
        placeholder={placeholder ?? gt("Search")}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </InputGroup>
  );
}

export function DocumentListRow({ summary, actions }: { summary: ReactNode; actions: ReactNode }) {
  return (
    <li className="p-3">
      <div className="flex flex-col gap-2.5 @min-[32.5rem]/documents:flex-row @min-[32.5rem]/documents:items-start @min-[32.5rem]/documents:gap-4">
        {summary}
        <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5 @min-[32.5rem]/documents:max-w-[66%]">
          {actions}
        </div>
      </div>
    </li>
  );
}

type Options<T extends string> = {
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
};

function Choices<T extends string>({
  labels,
  value,
  onChange,
  icons,
}: Options<T> & { icons?: Record<T, LucideIcon> }) {
  return (
    <MenuRadioGroup value={value} onValueChange={(next) => onChange(next as T)}>
      {(Object.keys(labels) as T[]).map((key) => {
        const Icon: LucideIcon | undefined = icons?.[key];
        return (
          <MenuRadioItem key={key} value={key} closeOnClick>
            <span className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                {Icon && <Icon aria-hidden="true" />}
                {labels[key]}
              </span>
              <MenuRadioItemIndicator />
            </span>
          </MenuRadioItem>
        );
      })}
    </MenuRadioGroup>
  );
}

export function DocumentFilter<T extends string>({
  label,
  ...options
}: Options<T> & { label: string }) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant={options.value === "all" ? "outline" : "secondary"}
            className="max-w-52"
          />
        }
        aria-label={label}
      >
        <ListFilter />
        <span className="hidden truncate @min-[34rem]/documents:inline">
          {options.labels[options.value]}
        </span>
      </MenuTrigger>
      <MenuPopup align="end" width="content">
        <MenuGroup>
          <MenuGroupLabel>{label}</MenuGroupLabel>
          <Choices {...options} />
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}

export function DocumentSort<T extends string>({
  listLabel,
  filterLabel,
  checked,
  onCheckedChange,
  ...options
}: Options<T> & {
  icons: Record<T, LucideIcon>;
  listLabel: string;
  filterLabel: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const gt = useGT();
  return (
    <Menu>
      <MenuTrigger
        render={<Button variant={checked ? "secondary" : "outline"} />}
        aria-label={gt("Sort and filter") + " · " + listLabel}
      >
        <ArrowDownUp />
        <span className="hidden @min-[34rem]/documents:inline">
          {options.labels[options.value]}
        </span>
      </MenuTrigger>
      <MenuPopup align="end" width="content">
        <MenuGroup>
          <MenuGroupLabel>{gt("Sort by")}</MenuGroupLabel>
          <Choices {...options} />
        </MenuGroup>
        <MenuSeparator />
        <MenuCheckboxItem variant="switch" checked={checked} onCheckedChange={onCheckedChange}>
          {filterLabel}
        </MenuCheckboxItem>
      </MenuPopup>
    </Menu>
  );
}

export function DocumentList({
  label,
  empty,
  message,
  children,
}: {
  label: string;
  empty: boolean;
  message: string;
  children: ReactNode;
}) {
  return (
    <div
      className="max-h-96 overflow-y-auto rounded-lg border border-border/60"
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      {empty ? (
        <p className="px-3 py-8 text-center text-sm text-muted-foreground">{message}</p>
      ) : (
        <ul className="divide-y divide-border/60">{children}</ul>
      )}
    </div>
  );
}
