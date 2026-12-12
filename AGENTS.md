# Paperkite

## Naming

- **Paperkite** is our product. Use this name in the web UI, CLI, server output, CI and product documentation.
- **T3 Upstream** is the pinned dependency under `vendor/t3/`. **T3 Code** means the original application. Preserve native package names, SDK contracts, external service identities, license notices and factual attribution.
- **Paperkite Stable** serves a successful build of `main`. **Paperkite Dev** previews the selected PR or a locally published commit and otherwise follows Stable. The two instances have separate data.

## Product boundary

Paperkite is a single self-hosted server that serves a website. The web UI is the only product UI. Desktop/mobile products, multi-server federation, Peer/Relay features and managed devices, simulators or SSH-device hosts are outside the agreed product scope—not merely excluded from distribution.

This boundary does not prohibit development tooling, administrative SSH, ordinary terminal commands, server-side browser preview or audio input. Required shared algorithms and genuine Native SDK contracts/defaults may remain without exposing the corresponding upstream product features. Classify findings by actual product use and reachability; neither existing code/tests nor an unused-code diagnostic alone decides what to retain or delete.

## Required working context

Before working, read [current-work.md](current-work.md) for the working context and [the agreed architecture](docs/internals/architecture.md) for binding decisions. Reconcile them with the current user request and the product boundary above. Historical step numbers are not a current work order or permission to reopen settled scope; report stale or contradictory guidance rather than silently restoring excluded features.

T3 is an unchanged dependency, not the location for product edits. This branch is a new foundation, not a replacement ready for deployment. Do not import the old implementation, migrate data, disable retained product behavior, or start paid model work without a scoped task.

## Inherited engineering rules

The engineering guidance in [T3's AGENTS.md](vendor/t3/AGENTS.md) applies to owned Paperkite sources too: performance, native UI primitives, React Compiler, Effect services and scripts, contracts, authorization, meaningful tests and documentation. Follow its area-specific links before implementation. Inherit those engineering standards, not T3's product-feature or multi-surface obligations: the Paperkite boundary above determines which clients and services belong. Upstream contribution policy and release infrastructure do not define Paperkite product scope.

- Never edit, install dependencies in, or start services from `vendor/t3/`.
- Edit owned sources only. `.build/t3/` is disposable composition output, never an authoritative source.
- Add integrations before replacing upstream files. Every replacement needs a reason and the original file's SHA-256 in `integration/t3/composition.json`.
- Use `pnpm setup`, `pnpm compose`, `pnpm check`, `pnpm test` and `pnpm build`; see [development](docs/operations/development.md). Builds precede web typechecks because T3 generates route types during its build.
- The dependency-free bootstrap and its Node tests are the pre-install exception described in T3's scripts guidance. Application and post-install service/CLI code follow Effect conventions; do not extend the bootstrap into a domain runtime.
- After completing and checking a product change, publish it directly to Paperkite Dev on beast unless the user asks otherwise. Use the local preview procedure in `.local/t3/ops/README.md`, verify the running commit and report the Dev link. The user has authorized this Dev deployment workflow.
- Production access, deployments outside Dev, data migration and changes to the agreed access policy require separate explicit permission.
- Development state stays in this checkout's `.local/t3/`, with seeding disabled. Never read credentials into fixtures or point a process at existing Paperkite/T3 data. Track and stop only processes you started.
- Use focused checks while iterating. CI owns full suites. Do not weaken checks or hide unsupported upstream tooling behind a successful exit.
- Keep the upstream license and trademark policy intact. Paperkite is an independent, unofficial derivative. Do not present it as a T3 Tools product.

Documentation follows T3's user/internals/operations split. State what is implemented versus proposed; do not maintain a second feature catalog or duplicate upstream technical docs.
