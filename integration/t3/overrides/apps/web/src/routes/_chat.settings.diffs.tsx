import { createFileRoute } from "@tanstack/react-router";

// The parent settings route redirects old links to Appearance, preserving the row anchor.
export const Route = createFileRoute("/_chat/settings/diffs")({});
