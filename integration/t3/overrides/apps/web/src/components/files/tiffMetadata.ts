import { PreviewError } from "./previewFailure";

export function validateTiffMetadata(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  if (bytes.byteLength < 8) throw new PreviewError({ code: "tiff-metadata-invalid" });
  const order = view.getUint16(0);
  const littleEndian = order === 0x4949;
  if (![0x4949, 0x4d4d].includes(order) || view.getUint16(2, littleEndian) !== 42)
    throw new PreviewError({ code: "tiff-metadata-invalid" });
  const visited = new Set<number>();
  let entries = 0;
  let allocation = 0;
  const inspect = (offset: number, depth: number) => {
    if (depth > 8 || visited.has(offset) || offset < 8 || offset + 2 > bytes.byteLength)
      throw new PreviewError({ code: "tiff-metadata-invalid" });
    visited.add(offset);
    const count = view.getUint16(offset, littleEndian);
    entries += count;
    if (entries > 2048 || offset + 2 + count * 12 + 4 > bytes.byteLength)
      throw new PreviewError({ code: "tiff-metadata-truncated" });
    for (let index = 0; index < count; index++) {
      const entry = offset + 2 + index * 12;
      const tag = view.getUint16(entry, littleEndian);
      const type = view.getUint16(entry + 2, littleEndian);
      const values = view.getUint32(entry + 4, littleEndian);
      const width = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4][type];
      if (!width) throw new PreviewError({ code: "tiff-metadata-type" });
      const length = values * width;
      const start = length > 4 ? view.getUint32(entry + 8, littleEndian) : entry + 8;
      // The decoder retains a separate array or string for every tag, including aliases.
      allocation += values * Math.max(16, width);
      if (start + length > bytes.byteLength || allocation > 8 * 1024 * 1024)
        throw new PreviewError({ code: "tiff-metadata-truncated" });
      if (tag === 0x8769 || tag === 0x8825) {
        if ((type !== 4 && type !== 13) || values !== 1)
          throw new PreviewError({ code: "tiff-metadata-pointer" });
        inspect(view.getUint32(entry + 8, littleEndian), depth + 1);
      }
    }
  };
  inspect(view.getUint32(4, littleEndian), 0);
}
