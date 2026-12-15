import { createFileRoute, redirect } from "@tanstack/react-router";

// Keep bookmarks to the former prompt catalog working without a second settings page.
export const Route = createFileRoute("/_chat/settings/prompts")({
  beforeLoad: ({ location }) => {
    const hash = location.hash;
    if (hash === "prompt-title") {
      throw redirect({
        to: "/settings/threads",
        search: true,
        hash: "thread-title-instructions",
        replace: true,
      });
    }
    throw redirect({
      to: "/settings/document-templates",
      search: true,
      hash:
        hash === "prompt-cover"
          ? "cover-letter-instructions"
          : hash === "prompt-import"
            ? "template-analysis-model"
            : "",
      replace: true,
    });
  },
});
