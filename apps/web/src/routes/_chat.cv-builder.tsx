import { createFileRoute } from "@tanstack/react-router";
import { CvBuilder } from "../paperkite/documents/builder/CvBuilder";

export const Route = createFileRoute("/_chat/cv-builder")({
  component: CvBuilder,
});
