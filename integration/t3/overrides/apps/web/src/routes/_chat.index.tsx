import { createFileRoute } from "@tanstack/react-router";

// The shared layout keeps the application open while its chat changes routes.
export const Route = createFileRoute("/_chat/")({ component: () => null });
