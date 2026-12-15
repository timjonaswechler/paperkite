import { Link } from "@tanstack/react-router";
import { T } from "gt-react";
import { ArrowLeft } from "lucide-react";
import { Button } from "../components/ui/button";

export function PromptLink({ target }: { target: "prompt-cover" | "prompt-title" }) {
  return (
    <Button
      size="sm"
      variant="ghost-muted"
      render={<Link to="/settings/prompts" hash={target} hashScrollIntoView={false} />}
    >
      <ArrowLeft />
      <T>View prompts</T>
    </Button>
  );
}
