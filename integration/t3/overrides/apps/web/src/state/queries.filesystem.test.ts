import { expect, it, vi } from "vite-plus/test";
import { useComposerPathSearch, useProjectContentSearch } from "./queries";
const state = vi.hoisted(() => ({
  access: { canReadFiles: true, isPending: false, error: null as string | null },
  searchAtom: {},
  contentAtom: {},
  searchRequests: vi.fn(),
  contentRequests: vi.fn(),
  contentData: {
    matches: [{ path: "src/index.ts", lineNumber: 3, lineContent: "a match", matchRanges: [] }],
    truncated: false,
  },
}));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useEffect: () => {},
  useState: <A>(value: A) => [value, vi.fn()],
}));
vi.mock("./filesystem", () => ({ useFilesystemReadAccess: () => state.access }));
vi.mock("./projects", () => ({
  projectCommands: {
    searchEntries: (input: unknown) => {
      state.searchRequests(input);
      return state.searchAtom;
    },
  },
  projectContentSearch: (input: unknown) => {
    state.contentRequests(input);
    return state.contentAtom;
  },
}));
vi.mock("./orchestration", () => ({ orchestration: {} }));
vi.mock("./threads", () => ({ threadFamilies: {} }));
vi.mock("./shell", () => ({ serverShell: {} }));
vi.mock("../rpc/atomRegistry", () => ({ appAtomRegistry: {} }));
vi.mock("./query", () => ({
  useServerQuery: (atom: unknown) => ({
    data:
      atom === state.searchAtom
        ? { entries: [{ path: "src/index.ts", kind: "file" }] }
        : atom === state.contentAtom
          ? state.contentData
          : null,
    error: null,
    failure: null,
    isPending: false,
    refresh: vi.fn(),
  }),
}));
function setup() {
  state.access = { canReadFiles: true, isPending: false, error: null };
  state.searchRequests.mockClear();
  state.contentRequests.mockClear();
}
it.each([
  { query: "", expected: "" },
  { query: "src", expected: "src" },
  { query: "a".repeat(256), expected: "a".repeat(256) },
  { query: `${"a".repeat(255)}😀/boundary.ts`, expected: "a".repeat(255) },
  { query: `${"a".repeat(254)}😀/boundary.ts`, expected: `${"a".repeat(254)}😀` },
])(
  "bounds the direct path query without truncating a UTF-16 pair: $query",
  ({ query, expected }) => {
    setup();
    const result = useComposerPathSearch({ cwd: "/folder", query: ` ${query} ` });
    expect(state.searchRequests).toHaveBeenCalledExactlyOnceWith({
      cwd: "/folder",
      query: expected,
      limit: 80,
    });
    expect(result.searchedQuery).toBe(query);
  },
);
it("preserves content whitespace and does not send overlong or unavailable requests", () => {
  setup();
  const input = {
    cwd: "/folder",
    query: " a match ",
    caseSensitive: true,
    wholeWord: true,
    useRegex: false,
  };
  expect(useProjectContentSearch(input).matches).toEqual(state.contentData.matches);
  expect(state.contentRequests).toHaveBeenCalledExactlyOnceWith({ ...input, limit: 500 });
  state.contentRequests.mockClear();
  expect(useProjectContentSearch({ ...input, query: "a".repeat(257) }).error).toMatch(/256/);
  expect(state.contentRequests).not.toHaveBeenCalled();
  state.access = { canReadFiles: false, isPending: false, error: "The server is not connected." };
  expect(useProjectContentSearch(input)).toMatchObject({
    canReadFiles: false,
    matches: [],
    error: state.access.error,
    isPending: false,
  });
  expect(state.contentRequests).not.toHaveBeenCalled();
});
