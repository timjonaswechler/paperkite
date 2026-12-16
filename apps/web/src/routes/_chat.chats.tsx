import { createFileRoute } from "@tanstack/react-router";

// The shared layout keeps the document selection alive across workspace switches.
export const Route = createFileRoute("/_chat/chats")({ component: () => null });
