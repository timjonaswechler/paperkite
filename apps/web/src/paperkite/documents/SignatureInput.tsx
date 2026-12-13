import { useGT } from "gt-react";
import { PenLine, FileUp, Undo2, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogPanel,
  DialogFooter,
} from "../../components/ui/dialog";
import { Spinner } from "../../components/ui/spinner";
import { SignaturePadArea, drawSignature, type SignaturePadStroke } from "./SignaturePad";

async function loadImage(file: File) {
  if (file.size > 5 * 1024 * 1024) return;
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => header[i] === v);
  if (!png && !(header[0] === 255 && header[1] === 216 && header[2] === 255)) return;
  const image = await createImageBitmap(file);
  try {
    if (image.width * image.height > 16_000_000) return;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1440 / image.width, 960 / image.height);
    const width = (canvas.width = Math.max(1, Math.round(image.width * scale)));
    const height = (canvas.height = Math.max(1, Math.round(image.height * scale)));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let left = width,
      top = height,
      right = 0,
      bottom = 0,
      ink = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3]! <= 32 || Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) >= 220)
        continue;
      const x = (i / 4) % width;
      const y = Math.floor(i / 4 / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      ink++;
    }
    if (ink < 12 || right - left < 3 || bottom - top < 1) return;
    const w = right - left + 1,
      h = bottom - top + 1;
    const output = document.createElement("canvas");
    // Discard metadata and unused margins. Bound noisy images as well as pen strokes.
    for (let fit = Math.min(1, 720 / w, 240 / h); ; fit *= 0.75) {
      output.width = Math.max(1, Math.round(w * fit));
      output.height = Math.max(1, Math.round(h * fit));
      const target = output.getContext("2d")!;
      target.imageSmoothingQuality = "high";
      target.drawImage(canvas, left, top, w, h, 0, 0, output.width, output.height);
      const data = output.toDataURL("image/png").split(",")[1];
      if (!data || data.length <= 349524) return data;
    }
  } finally {
    image.close();
  }
}

export function SignaturePreview({ value }: { value: string }) {
  const gt = useGT();
  return (
    <div className="flex h-24 items-center justify-center rounded-lg border bg-white p-3">
      <img
        alt={gt("Signature")}
        className="max-h-full max-w-full object-contain"
        src={"data:image/png;base64," + value}
      />
    </div>
  );
}

function SignatureDialog({
  onClose,
  onUse,
}: {
  onClose: () => void;
  onUse: (value: string) => void;
}) {
  const gt = useGT();
  const file = useRef<HTMLInputElement>(null);
  const [strokes, setStrokes] = useState<SignaturePadStroke[]>([]);
  const [upload, setUpload] = useState<string>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState(false);
  const select = async (image: File) => {
    setReading(true);
    const data = await loadImage(image).catch(() => undefined);
    setError(!data);
    setUpload(data);
    setReading(false);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{gt("Signature")}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">
              {gt("Sign with your mouse, finger or pen, or upload a PNG or JPEG up to 5 MiB.")}
            </p>
            {upload ? (
              <SignaturePreview value={upload} />
            ) : (
              <SignaturePadArea
                strokes={strokes}
                onValueChange={(next) => {
                  setStrokes(next);
                  setError(false);
                }}
              />
            )}
            <div className="flex flex-wrap gap-2">
              {upload ? (
                <Button variant="outline" size="sm" onClick={() => setUpload(undefined)}>
                  <PenLine />
                  {gt("Draw")}
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="ghost-muted"
                    disabled={!strokes.length}
                    onClick={() => setStrokes(strokes.slice(0, -1))}
                  >
                    <Undo2 />
                    {gt("Undo")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost-muted"
                    disabled={!strokes.length}
                    onClick={() => setStrokes([])}
                  >
                    {gt("Clear")}
                  </Button>
                </>
              )}
              <input
                ref={file}
                type="file"
                accept="image/png,image/jpeg"
                hidden
                onChange={(event) => {
                  const image = event.target.files?.[0];
                  event.target.value = "";
                  if (image) void select(image);
                }}
              />
              <div className="ms-auto">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={reading}
                  onClick={() => file.current?.click()}
                >
                  {reading ? <Spinner /> : <FileUp />}
                  {gt("Upload image")}
                </Button>
              </div>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {gt(
                  "No readable signature. Draw again or choose a PNG or JPEG with visible ink, up to 5 MiB and 16 megapixels.",
                )}
              </p>
            )}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {gt("Cancel")}
          </Button>
          <Button
            disabled={reading || (!upload && !strokes.length)}
            onClick={() => {
              const value = upload ?? drawSignature(strokes);
              if (value && value.length <= 349524) onUse(value);
              else setError(true);
            }}
          >
            {gt("Use signature")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function SignatureInput({
  value,
  onChange,
  required = false,
}: {
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  required?: boolean;
}) {
  const gt = useGT();
  const [edit, setEdit] = useState(false);
  return (
    <div className="grid gap-2">
      {value ? (
        <SignaturePreview value={value} />
      ) : (
        required && (
          <p role="alert" className="text-sm text-destructive">
            {gt("This template requires a signature.")}
          </p>
        )
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => setEdit(true)}>
          <PenLine />
          {value ? gt("Replace signature") : gt("Add signature")}
        </Button>
        {value && (
          <Button variant="ghost-destructive" size="sm" onClick={() => onChange(undefined)}>
            <Trash2 />
            {gt("Remove signature")}
          </Button>
        )}
      </div>
      {edit && (
        <SignatureDialog
          onClose={() => setEdit(false)}
          onUse={(value) => {
            onChange(value);
            setEdit(false);
          }}
        />
      )}
    </div>
  );
}
