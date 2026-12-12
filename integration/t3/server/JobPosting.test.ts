import { expect, it } from "@effect/vitest";
import { postingText, postingUrl, usablePosting } from "./JobPosting.ts";

it("rechecks redirects and rejects local, credentialed and non-HTTPS targets", () => {
  const base = postingUrl("https://jobs.paperkite.com/jobs");
  expect(postingUrl("/design", base).pathname).toBe("/design");
  for (const url of [
    "http://jobs.paperkite.com",
    "https://red:blue@jobs.paperkite.com",
    "https://localhost",
    "//127.0.0.1",
    "//[::1]",
    "//100.87.54.242",
    "//jobs.paperkite.com:8080",
  ]) {
    expect(() => postingUrl(url, base)).toThrow();
  }
});

it("keeps job metadata and readable text while discarding scripts and styles", () => {
  expect(
    postingText(
      '<style>hidden</style><script>noise</script><script type="application/ld+json">{"title":"UX"}</script><p>A &amp; B</p>',
    ),
  ).toBe('{"title":"UX"} A & B');
  expect(() => postingText("<script>empty</script>")).toThrow();
});

it("does not present an error page or an impossible deadline as extracted data", () => {
  const fields = { company: "", position: "", deadline: "2026-02-29", contact: "", posting: "" };
  expect(usablePosting(fields)).toBeNull();
  expect(usablePosting({ ...fields, company: "Orbit" })?.deadline).toBe("");
  expect(usablePosting({ ...fields, position: "Design", deadline: "2028-02-29" })?.deadline).toBe(
    "2028-02-29",
  );
});
