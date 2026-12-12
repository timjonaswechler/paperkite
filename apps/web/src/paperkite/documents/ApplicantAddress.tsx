import { addressParts, type AddressPart, type ProfileField } from "@paperkite/contracts/documents";
import { entryText, structuredAddress } from "@paperkite/core/Documents";
import { useGT } from "gt-react";
import { useId } from "react";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import { Toggle, ToggleGroup } from "../../components/ui/toggle-group";

export function isAddress(key: string) {
  return key === "address" || addressParts.some((part) => part === key);
}
export function ApplicantAddress({
  fields,
  labels,
  onChange,
}: {
  fields: readonly ProfileField[];
  labels: Record<AddressPart | "address", string>;
  onChange: (fields: readonly ProfileField[]) => void;
}) {
  const gt = useGT();
  const id = useId();
  const address = fields.find((f) => f.key === "address");
  const structured = address ? !!address.structured : true;
  const get = (key: string) => entryText(fields.find((f) => f.key === key)?.entries[0] ?? "");
  const update = (key: AddressPart | "address", value: string, mode = structured) => {
    const old = fields.find((f) => f.key === key);
    const field = {
      key,
      label: old?.label ?? labels[key],
      entries: [value],
      ...(key === "address" && mode ? { structured: true } : {}),
    };
    onChange(old ? fields.map((f) => (f === old ? field : f)) : [...fields, field]);
  };
  const input = (key: AddressPart, autoComplete = "off") => (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={id + key}>{labels[key]}</Label>
      <Input
        id={id + key}
        autoComplete={autoComplete}
        maxLength={240}
        value={get(key)}
        onChange={(event) => update(key, event.target.value)}
      />
    </div>
  );
  const preview = structuredAddress(fields);
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{labels.address}</h3>
        <ToggleGroup
          aria-label={labels.address}
          value={[structured ? "parts" : "free"]}
          onValueChange={(values) => {
            if (values[0]) update("address", get("address"), values[0] === "parts");
          }}
        >
          <Toggle value="parts">{gt("Fields")}</Toggle>
          <Toggle value="free">{gt("Free text")}</Toggle>
        </ToggleGroup>
      </div>
      {structured ? (
        <>
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(6rem,1fr)] items-end gap-3">
            {input("street")}
            {input("houseNumber")}
          </div>
          {input("addressExtra", "address-line2")}
          <div className="grid grid-cols-[minmax(5rem,1fr)_minmax(0,2fr)] items-end gap-3">
            {input("postalCode", "postal-code")}
            {input("city", "address-level2")}
          </div>
          {input("country", "country-name")}
          {preview && (
            <p className="border-s-2 ps-3 text-sm whitespace-pre-wrap text-muted-foreground wrap-anywhere">
              {preview}
            </p>
          )}
        </>
      ) : (
        <Textarea
          rows={3}
          maxLength={8000}
          aria-label={labels.address}
          autoComplete="street-address"
          value={get("address")}
          onChange={(event) => update("address", event.target.value)}
        />
      )}
    </div>
  );
}
