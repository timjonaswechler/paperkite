import type { TexBundle } from "@paperkite/contracts/documents";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

// Frozen TeX Live snapshot. Only these archives can be requested. Never resolve a
// filename from a compiler log, URL from an upload or mutable "latest" package.
const archive =
  "https://ftp.tu-chemnitz.de/pub/tug/historic/systems/texlive/2025/tlnet-final/archive/";
const digests = {
  "cm-super": "70867904e38451ab1a11ba4677dd5891914f128170b53fac26d3e9dca9d326e4",
  cmbright: "71d2d6ed296bcdd46e5b1bea3d74560f84a4f26a7d223aeeb260c037615f516d",
  fontawesome5: "1af05661507967ed1eb952187fa1bcd59f1d7e23d9aa8e4362bfde27570c1143",
  hfbright: "6db651416b07dbb7946e46f7bb7ab141d2bb1cf099de3f6daf7c91a95b0269a8",
  libertine: "ac0e5f04203a61a8c119cd3c7268cc4c2d3eb7d6d5f78d16588497bd245ecbc1",
  mweights: "1e8862b120eca1e05de7a85809ca405c1facc7709a8d69b6a0172906b6247738",
};
type Package = keyof typeof digests;
const bundles: Record<TexBundle, readonly Package[]> = {
  "cm-super": ["cm-super"],
  cmbright: ["cmbright", "hfbright"],
  fontawesome5: ["fontawesome5"],
  libertine: ["libertine", "mweights"],
};
const resolve = (requested: readonly TexBundle[]) => [
  ...new Set(requested.flatMap((id) => bundles[id])),
];
const cache = (image: string) => image + "-packages";
const failure = Effect.fail("download" as const);
const download = Effect.fn("TexPackages.download")(
  function* (image: string, name: Package) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const directory = cache(image);
    const target = path.join(directory, digests[name]);
    if (yield* fs.exists(target)) return;
    yield* fs.makeDirectory(directory, { recursive: true, mode: 0o700 });
    const staging = yield* fs.makeTempDirectoryScoped({ directory });
    const file = path.join(staging, "archive.tar.xz");
    const env = { PATH: "/usr/bin:/bin" };
    const result = yield* spawner.exitCode(
      ChildProcess.make(
        "/usr/bin/curl",
        [
          "--disable",
          "--fail",
          "--silent",
          "--proto",
          "=https",
          "--connect-timeout",
          "10",
          "--max-time",
          "240",
          "--max-filesize",
          "66000000",
          "--output",
          file,
          archive + name + ".tar.xz",
        ],
        { env },
      ),
    );
    if (result !== 0) return yield* failure;
    const bytes = yield* fs.readFile(file);
    const digest = yield* Effect.promise(() =>
      crypto.subtle.digest("SHA-256", Uint8Array.from(bytes)),
    );
    if (Buffer.from(digest).toString("hex") !== digests[name]) return yield* failure;

    // Extract only verified distribution data, without executing any package installers.
    const data = path.join(staging, "data");
    yield* fs.makeDirectory(data);
    const unpacked = yield* spawner.exitCode(
      ChildProcess.make(
        "/usr/bin/tar",
        [
          "--extract",
          "--xz",
          "--no-same-owner",
          "--no-same-permissions",
          "--directory",
          data,
          "--file",
          file,
        ],
        { env },
      ),
    );
    if (unpacked !== 0) return yield* failure;
    yield* fs
      .rename(data, target)
      .pipe(
        Effect.catch((error) =>
          fs
            .exists(target)
            .pipe(Effect.flatMap((exists) => (exists ? Effect.void : Effect.fail(error)))),
        ),
      );
  },
  Effect.scoped,
  Effect.timeout("255 seconds"),
  Effect.mapError(() => "download" as const),
);

export const installPackages = Effect.fn("TexPackages.install")(function* (
  image: string,
  requested: readonly TexBundle[],
) {
  yield* Effect.forEach(resolve(requested), (name) => download(image, name), {
    concurrency: 2,
    discard: true,
  });
});

export function packageMounts(image: string, requested: readonly TexBundle[]) {
  const names = resolve(requested);
  if (!names.length) return [];
  const paths = names.map((name) => "/tmp/packages/" + name);
  return [
    ...names.flatMap((name, i) => ["--ro-bind", cache(image) + "/" + digests[name], paths[i]!]),
    "--setenv",
    "TEXMFHOME",
    paths.length === 1 ? paths[0]! : "{" + paths.join(",") + "}",
  ];
}
