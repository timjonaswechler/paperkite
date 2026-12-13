import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/settings/attachments")({
  beforeLoad: () => {
    throw redirect({
      to: "/settings/profile",
      hash: "attachment-library",
      search: true,
      replace: true,
    });
  },
});
