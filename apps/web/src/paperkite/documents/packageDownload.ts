import { Base64 } from "effect/encoding";
import * as Result from "effect/Result";

export function download(name: string, blob: Blob) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadPdf(name: string, data: string) {
  const bytes = Base64.decode(data);
  if (Result.isFailure(bytes)) throw new Error("Invalid PDF");
  download(name, new Blob([new Uint8Array(bytes.success)], { type: "application/pdf" }));
}
