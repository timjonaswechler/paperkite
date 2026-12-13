import {
  exceedsLimits,
  validatePlan,
  type Measurement,
  type PackageRequest,
  type PackageResult,
  type PackagePlan,
  type PackageRecord,
} from "@paperkite/contracts/packages";
import { makePackageStore } from "@paperkite/core/PackageStore";
import { makeAttachmentStore } from "@paperkite/core/AttachmentStore";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as Documents from "./Documents.ts";
import { composePdf, reducePdf, type Input } from "./PackageRenderer.ts";

export class Packages extends Context.Service<
  Packages,
  {
    readonly execute: (request: PackageRequest) => Effect.Effect<PackageResult>;
  }
>()("t3/paperkite/integration/Packages") {}

const limit = Effect.fail("limit" as const);
const conflict = Effect.fail("conflict" as const);
const renderer = Effect.fail("renderer" as const);
const mb = 1024 * 1024;
type Rendered = { bytes: Uint8Array; count: number };

export const fitPdfs = Effect.fn("Packages.fit")(function* (
  plan: PackagePlan,
  originals: readonly Rendered[],
  image: string,
  reduce: typeof reducePdf,
) {
  const files: Measurement[] = originals.map((f) => ({
    bytes: f.bytes.length,
    initial: f.bytes.length,
    count: f.count,
    dpi: 0,
  }));
  const buffers = originals.map((f) => f.bytes);
  let total = files.reduce((sum, f) => sum + f.bytes, 0);
  for (const dpi of [200, 150, 120, 96, 72]) {
    const order = files.map((_, i) => i).sort((a, b) => files[b]!.bytes - files[a]!.bytes);
    for (const i of order) {
      const current = files[i]!;
      if (
        !(plan.compact && dpi === 150) &&
        current.bytes <= (plan.outputs[i]!.maxBytes ?? Infinity) &&
        total <= (plan.maxBytes ?? Infinity)
      )
        continue;
      const trial = yield* reduce(image, originals[i]!.bytes, dpi);
      if (trial.count !== current.count) return yield* renderer;
      if (trial.bytes.length >= current.bytes) continue;
      total -= current.bytes - trial.bytes.length;
      files[i] = { ...current, bytes: trial.bytes.length, dpi };
      buffers[i] = trial.bytes;
    }
    if (!exceedsLimits(plan, files) && (!plan.compact || dpi <= 150)) break;
  }
  return { files, buffers, total };
});

const make = Effect.gen(function* () {
  const store = yield* makePackageStore;
  const attachments = yield* makeAttachmentStore;
  const documents = yield* Documents.Documents;
  const env = yield* HostProcess.Environment;
  const path = yield* Path.Path;
  const gate = yield* Semaphore.make(1);
  const image = env.PAPERKITE_ROOT
    ? path.join(env.PAPERKITE_ROOT, ".local/t3/package-renderer")
    : undefined;
  const build = Effect.fn("Packages.build")(function* ({
    applicationId,
    id,
    plan,
  }: Extract<PackageRequest, { action: "build" }>) {
    const previous = yield* store.existing(applicationId, id, plan);
    if (previous) return { type: "created", record: previous } as const;
    if (!image) return yield* renderer;
    const available = yield* store.sources(applicationId);
    const problem = validatePlan(plan, available);
    if (problem) return yield* Effect.fail<typeof problem>(problem);
    const used = new Set(plan.outputs.flatMap((o) => o.parts.map((p) => p.key)));
    const sources = available.filter((s) => used.has(s.key));
    const inputs = new Map<string, Input>();
    let inputBytes = 0;
    for (const source of sources) {
      const key = source.key;
      let bytes: Uint8Array;
      if (key === "cover" || key === "cv") {
        const pdf = yield* documents.execute({
          action: "pdf",
          applicationId,
          kind: key,
          revision: Number(source.version),
        });
        if (pdf.type !== "pdf")
          return yield* pdf.type === "error" && pdf.reason === "conflict" ? conflict : renderer;
        bytes = Buffer.from(pdf.data, "base64");
      } else {
        if (inputBytes + (source.size ?? 0) > 96 * mb) return yield* limit;
        bytes = (yield* attachments.read(applicationId, key)).data;
      }
      inputBytes += bytes.length;
      if (inputBytes > 96 * mb) return yield* limit;
      inputs.set(key, { bytes, source });
    }
    let initial = 0;
    const originals: Rendered[] = [];
    for (const file of plan.outputs) {
      const output = yield* composePdf(image, file, inputs);
      initial += output.bytes.length;
      if (initial > 128 * mb) return yield* limit;
      originals.push(output);
    }
    inputs.clear();
    const { files, buffers, total } = yield* fitPdfs(plan, originals, image, reducePdf);
    if (exceedsLimits(plan, files)) return { type: "oversize", files } as const;
    if (total > 64 * mb || files.some((f) => f.bytes > 24 * mb)) return yield* limit;
    const record: PackageRecord = {
      id,
      created: yield* Clock.currentTimeMillis,
      plan,
      sources,
      files,
    };
    yield* store.save(applicationId, record, buffers);
    return { type: "created", record } as const;
  });
  const process = Effect.fn("Packages.process")(function* (request: PackageRequest) {
    if (request.action === "list") return yield* store.list(request.applicationId, request.before);
    if (request.action === "read") {
      const bytes = yield* store.read(request.applicationId, request.id, request.index);
      return { type: "pdf", data: Buffer.from(bytes).toString("base64") } as const;
    }
    return yield* build(request).pipe(Effect.timeout("180 seconds"), gate.withPermits(1));
  });
  const services = yield* Effect.context<Effect.Services<ReturnType<typeof process>>>();
  return Packages.of({
    execute: (request) =>
      process(request).pipe(
        Effect.provide(services),
        Effect.catch((error) =>
          Effect.succeed<PackageResult>({
            type: "error",
            reason:
              typeof error === "string"
                ? error
                : error._tag === "TimeoutError"
                  ? "renderer"
                  : "storage",
          }),
        ),
      ),
  });
});
export const layer = Layer.effect(Packages, make).pipe(Layer.provideMerge(Documents.layer));
