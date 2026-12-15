import { previewTailorPrompt } from "@paperkite/core/ApplicationPrompts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { createDocuments, makeStore } from "@paperkite/core/DocumentStore";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { vi } from "vite-plus/test";
import { createApplications } from "./Applications.ts";
import { tailorDocument } from "./DocumentAnalysis.ts";
import { analyzeText } from "./StructuredAnalysis.ts";

vi.mock(import("./StructuredAnalysis.ts"), () => ({ analyzeText: vi.fn() }));

it.effect(
  "uses all stored notes for CV and cover suggestions without modifying facts or hidden rows",
  () =>
    Effect.gen(function* () {
      yield* createApplications;
      yield* createDocuments;
      const store = yield* makeStore;
      const entry = {
        id: "11111111-2222-4333-8444-555555555555",
        text: "Studio",
        note: "Projekt Übersee\nTeam 5",
      };
      const experience = { key: "experience", label: "Roles", entries: [entry] };
      const privateFields = [
        { key: "street", label: "Street", entries: ["Private Lane"] },
        { key: "recipientAddress", label: "Recipient", entries: ["Private Office"] },
        { key: "signature", label: "Signature", entries: [""], signature: "private-pixels" },
      ];
      const profile = {
        revision: 0,
        fields: [
          experience,
          ...privateFields.filter((f) => f.key !== "recipientAddress"),
          { key: "email", label: "Mail", entries: ["private@example.org"] },
        ],
      };
      yield* store.saveProfile(profile);
      const application = { company: "A", position: "Role", posting: "Open-54" };
      const draft = { key: "text:Letter", label: "Letter", entries: ["Draft"] };
      const hidden = { key: "experience", label: "Roles", entries: ["Hidden role"], hidden: [0] };
      const model = vi.mocked(analyzeText);
      model.mockReset();
      model.mockReturnValue(
        Effect.succeed(
          '{"fields":[{"key":"text:Letter","label":"Letter","entries":["Suggestion"]},{"key":"experience","label":"Roles","entries":[]}]}',
        ),
      );
      const request = {
        action: "tailor",
        applicationId: entry.id,
        kind: "cover",
        fields: [draft, hidden, ...privateFields],
      } as const;
      for (const kind of ["cv", "cover"] as const) {
        const proposed = yield* tailorDocument({ ...request, kind }, application);
        expect(proposed).toEqual([{ ...draft, entries: ["Suggestion"] }, hidden, ...privateFields]);
        const prompt = model.mock.calls.at(-1)?.[0];
        const preview = previewTailorPrompt(kind, true);
        expect(preview).not.toContain("Übersee");
        expect(
          preview
            .replace('["{{profile}}"]', JSON.stringify([experience]))
            .replace('["{{savedCV}}"]', "[]")
            .replace(
              '["{{fields}}"]',
              JSON.stringify([draft, { key: "experience", label: "Roles", entries: [] }]),
            )
            .replace("{{company}}", application.company)
            .replace("{{position}}", application.position)
            .replace("{{posting}}", application.posting),
        ).toBe(prompt);
        expect(prompt).toContain("Open-54");
        expect(prompt).toContain("Projekt Übersee");
        expect(prompt).toContain("Team 5");
        expect(prompt).not.toContain("private@example.org");
        expect(prompt).not.toMatch(/Private Lane|Private Office|private-pixels/);
      }
      expect((yield* store.readProfile()).fields).toEqual(profile.fields);
      yield* store.saveProfile({
        revision: 1,
        fields: [
          {
            ...experience,
            entries: Array.from({ length: 16 }, (_, i) => ({
              ...entry,
              id: entry.id.slice(0, -2) + String(i).padStart(2, "0"),
              note: "x".repeat(8000),
            })),
          },
        ],
      });
      expect(yield* Effect.flip(tailorDocument(request, application))).toBe("contextLimit");
      expect(model).toHaveBeenCalledTimes(2);
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.merge(NodeSqliteClient.layer({ filename: ":memory:" }), NodeServices.layer),
      ),
    ),
);
