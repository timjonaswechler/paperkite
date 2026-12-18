import {
  type AnalysisCommand,
  AnalysisResult,
  type PostingAnalysis,
  PostingSummary,
  isAnalyzing,
} from "@t3tools/contracts/single-server/applications";
import { LetterStatus, isWriting } from "@paperkite/contracts/documents";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { useEffect, useState } from "react";
import { runtime } from "../lib/runtime";

const endpoint = "/api/paperkite/applications/";
const list = HttpClient.get(endpoint + "preparations").pipe(
  Effect.flatMap(HttpClientResponse.filterStatusOk),
  Effect.flatMap(
    HttpClientResponse.schemaBodyJson(
      Schema.Struct({
        postings: Schema.Array(PostingSummary),
        letters: Schema.Array(LetterStatus),
      }),
    ),
  ),
  Effect.timeout("10 seconds"),
);

function send(command: AnalysisCommand, signal?: AbortSignal) {
  return runtime.runPromise(
    HttpClientRequest.post(endpoint + "analysis").pipe(
      HttpClientRequest.bodyJson(command),
      Effect.flatMap(HttpClient.execute),
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(AnalysisResult)),
      Effect.timeout("15 seconds"),
    ),
    { signal },
  );
}

export function usePostingAnalyses(enabled = true) {
  const [letters, setLetters] = useState<ReadonlyMap<string, LetterStatus>>(new Map());
  const [rows, setRows] = useState<readonly PostingSummary[]>([]);
  const [current, setCurrent] = useState<PostingAnalysis | null>(null);
  const [offline, setOffline] = useState(false);
  const [request, setRequest] = useState(() => list);
  const reload = () => setRequest(() => Effect.suspend(() => list));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follow server-owned jobs across routes and reloads. Never replay a mutation on reconnect.
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    let fetching = false;
    async function poll() {
      if (fetching || signal.aborted) return;
      window.clearTimeout(timer);
      fetching = true;
      let delay = 5000;
      try {
        const { postings: next, letters: jobs } = await runtime.runPromise(request, { signal });
        if (signal.aborted) return;
        setLetters((previous) =>
          previous.size === jobs.length &&
          jobs.every((job) => {
            const old = previous.get(job.applicationId);
            return old?.revision === job.revision && old.state === job.state;
          })
            ? previous
            : new Map(jobs.map((job) => [job.applicationId, job])),
        );
        setRows((previous) =>
          previous.length === next.length &&
          previous.every((row, index) => {
            const item = next[index];
            return item?.id === row.id && row.version === item.version && row.state === item.state;
          })
            ? previous
            : next,
        );
        // Read the full proposal once when an open preparation finishes. A different
        // user revision must never replace a form that is being edited in this tab.
        if (current && isAnalyzing(current)) {
          const latest = next.find((row) => row.id === current.id);
          if (latest?.version === current.version && latest.state !== current.state) {
            const result = await send({ action: "read", id: current.id }, signal);
            if (signal.aborted) return;
            if (typeof result !== "string" && result.version === current.version)
              setCurrent(result);
          }
        }
        setOffline(false);
        delay = next.some(isAnalyzing) || jobs.some(isWriting) ? 2000 : 30000;
      } catch {
        if (!signal.aborted) setOffline(true);
      }
      fetching = false;
      if (!signal.aborted && !document.hidden) timer = window.setTimeout(wake, delay);
    }
    function wake() {
      if (!document.hidden) void poll();
    }
    wake();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [current, request, enabled]);

  async function execute(command: AnalysisCommand) {
    const result = await send(command).finally(reload);
    if (typeof result !== "string") {
      const { id, version, host, company, position, state, startedAt } = result;
      const summary = { id, version, host, company, position, state, startedAt };
      setRows((old) =>
        old.some((row) => row.id === id)
          ? old.map((row) => (row.id === id ? summary : row))
          : [summary, ...old],
      );
    }
    return result;
  }
  function forget(id: string) {
    setRows((old) => old.filter((row) => row.id !== id));
    setCurrent(null);
    reload();
  }
  const stale =
    current !== null &&
    !rows.some((row) => row.id === current.id && row.version === current.version);
  return { letters, rows, current, setCurrent, offline, stale, reload, execute, forget };
}
