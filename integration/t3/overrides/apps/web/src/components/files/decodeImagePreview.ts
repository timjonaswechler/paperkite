import { msg } from "gt-react";

import { m } from "~/i18n/messages";

import { isPreviewError, type PreviewFailure } from "./previewFailure";
import { previewFailureText } from "./previewFailureMessages";
import { readBinaryPreview } from "./readBinaryPreview";
import { validateTiffMetadata } from "./tiffMetadata";

export async function decodeImagePreview(src: string, heif: boolean, signal: AbortSignal) {
  let worker: Worker | undefined;
  const controller = new AbortController();
  try {
    return await new Promise<Blob>((resolve, reject) => {
      const fail = (message: string) => reject(new Error(message));
      const abort = () => fail(m(msg("Image decoding cancelled.")));
      signal.addEventListener("abort", abort, { signal: controller.signal });
      if (signal.aborted) return abort();
      const timer = setTimeout(() => fail(m(msg("This image took too long to decode."))), 30_000);
      controller.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
      const startWorker = () => {
        const decoder = new Worker(new URL("./imageDecode.worker.ts", import.meta.url), {
          type: "module",
        });
        worker = decoder;
        decoder.addEventListener("error", () => fail(m(msg("Could not load the image decoder."))));
        decoder.addEventListener(
          "message",
          (event: MessageEvent<{ blob?: Blob; failure?: PreviewFailure }>) => {
            if (event.data.blob) resolve(event.data.blob);
            else if (event.data.failure) fail(previewFailureText(event.data.failure, m));
            else fail(m(msg("Could not decode this image.")));
          },
        );
        return decoder;
      };
      // HEIF can still load its worker while reading. TIFF metadata is cheap to reject here,
      // before paying for a worker and importing a decoder for a file it cannot accept.
      if (heif) startWorker();
      void readBinaryPreview(src, controller.signal)
        .then((bytes) => {
          if (controller.signal.aborted) return;
          if (!heif) {
            try {
              validateTiffMetadata(bytes);
            } catch (cause) {
              if (isPreviewError(cause)) {
                fail(previewFailureText({ code: cause.code, message: cause.code }, m));
                return;
              }
              throw cause;
            }
          }
          (worker ?? startWorker()).postMessage({ bytes, heif }, [bytes]);
        })
        .catch(reject);
    });
  } finally {
    controller.abort();
    worker?.terminate();
  }
}
