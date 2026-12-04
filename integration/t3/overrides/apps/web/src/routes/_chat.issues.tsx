import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_chat/issues")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
