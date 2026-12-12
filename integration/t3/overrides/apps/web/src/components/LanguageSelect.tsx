import { nativeLanguageName, SYSTEM_LANGUAGE } from "@t3tools/client-runtime/locales";
import { msg, useGT, useMessages } from "gt-react";
import { SUPPORTED_LOCALES } from "../i18n/locales";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "./ui/select";

const systemDefaultLabel = msg("System default");

export function LanguageSelect({
  language,
  onChange,
}: {
  readonly language: string;
  readonly onChange: (language: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const systemDefault = m(systemDefaultLabel);
  const languageValue = SUPPORTED_LOCALES.includes(language) ? language : SYSTEM_LANGUAGE;
  return (
    <Select
      value={languageValue}
      onValueChange={(value) => {
        if (value) {
          onChange(value);
        }
      }}
    >
      <SelectTrigger size="sm" className="w-full sm:w-40" aria-label={gt("Language")}>
        <SelectValue>
          {languageValue === SYSTEM_LANGUAGE ? systemDefault : nativeLanguageName(languageValue)}
        </SelectValue>
      </SelectTrigger>
      <SelectPopup align="end" alignItemWithTrigger={false}>
        <SelectItem hideIndicator value={SYSTEM_LANGUAGE}>
          {systemDefault}
        </SelectItem>
        {SUPPORTED_LOCALES.map((locale) => (
          <SelectItem hideIndicator key={locale} value={locale}>
            {nativeLanguageName(locale)}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
