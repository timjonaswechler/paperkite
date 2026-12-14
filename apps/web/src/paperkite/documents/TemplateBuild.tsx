import {
  texBundles,
  type DocumentBuild,
  type DocumentRequest,
  type ImportSession,
  type TexBundle,
} from "@paperkite/contracts/documents";
import { useGT } from "gt-react";
import { Download, FileCode2 } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";

const engineNames = {
  pdflatex: "pdfLaTeX",
  xelatex: "XeLaTeX",
  script: "build.sh",
  writer: "LibreOffice",
};
const distribution = (build: DocumentBuild) => "TeX Live " + build.release;
const mirror = "TU Chemnitz · SHA-256";
const packageNames = (build: DocumentBuild) =>
  build.packages.map((id) => texBundles[id].name).join(", ");
export function BuildSummary({ build }: { build: DocumentBuild }) {
  return (
    <div className="space-y-1 text-xs text-muted-foreground wrap-anywhere">
      <p>
        {engineNames[build.engine]}
        {build.version && " · " + build.version}
      </p>
      {!!build.packages.length && (
        <p>
          {distribution(build)} · {packageNames(build)}
        </p>
      )}
    </div>
  );
}

export function TemplateBuild({
  data,
  missing,
  blocked,
  submit,
}: {
  data: ImportSession;
  missing: readonly string[];
  blocked: boolean;
  submit: (
    action:
      | { action: "enableScript"; confirmed: true }
      | { action: "setEngine"; engine: "pdflatex" | "xelatex" }
      | Pick<
          Extract<DocumentRequest, { action: "installTex" }>,
          "action" | "packages" | "confirmed"
        >,
  ) => void;
}) {
  const gt = useGT();
  const build = data.build;
  if (!build || build.engine === "writer" || (data.format === "zip" && !data.main)) return null;
  const packages = (Object.keys(texBundles) as TexBundle[]).filter(
    (key) =>
      !build.packages.includes(key) && missing.some((name) => texBundles[key].matches.test(name)),
  );
  return (
    <div className="space-y-3">
      {!!packages.length && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <div>
            <p className="font-medium">
              {packages
                .map((key) => texBundles[key].name + " (" + texBundles[key].size + ")")
                .join(", ")}
            </p>
            <p className="text-xs text-muted-foreground">
              {distribution(build)} · {mirror}
            </p>
          </div>
          <Button
            disabled={blocked}
            onClick={() => submit({ action: "installTex", packages, confirmed: true })}
          >
            <Download />
            {gt("Download and retry")}
          </Button>
        </div>
      )}
      {!!missing.length && !packages.length && (
        <p className="text-muted-foreground">
          {gt(
            "Include missing project files or licensed fonts (TTF, OTF) in the ZIP. You can keep editing the available text.",
          )}
        </p>
      )}
      <details className="rounded-lg border px-3 py-2">
        <summary className="cursor-pointer">
          {gt("PDF settings")}{" "}
          <span className="ml-1 text-muted-foreground">
            {engineNames[build.engine]}
            {build.packages.length > 0 && " · " + packageNames(build)}
          </span>
        </summary>
        <div className="mt-3 space-y-3">
          <label className="flex flex-wrap items-center gap-3">
            {gt("LaTeX engine")}
            <Select
              value={build.engine}
              disabled={blocked}
              onValueChange={(value) => {
                if ((value === "pdflatex" || value === "xelatex") && value !== build.engine)
                  submit({ action: "setEngine", engine: value });
              }}
            >
              <SelectTrigger aria-label={gt("LaTeX engine")}>
                {engineNames[build.engine]}
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="pdflatex">pdfLaTeX</SelectItem>
                <SelectItem value="xelatex">XeLaTeX</SelectItem>
              </SelectPopup>
            </Select>
          </label>
          {data.script ? (
            <div className="space-y-2">
              <p className="flex items-center gap-2 font-medium">
                <FileCode2 className="size-4" />
                build.sh
              </p>
              <pre
                dir="ltr"
                className="max-h-44 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap wrap-anywhere"
              >
                {data.script}
              </pre>
              <p className="text-muted-foreground">
                {gt(
                  "Only allow scripts you trust. This script runs offline for every PDF of this version and can read the filled document.",
                )}
              </p>
              {build.engine !== "script" && (
                <Button
                  disabled={blocked}
                  variant="outline"
                  onClick={() => submit({ action: "enableScript", confirmed: true })}
                >
                  {gt("Allow build.sh for this version and retry")}
                </Button>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {gt("For a custom build, include build.sh next to the main file in the ZIP.")}
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
