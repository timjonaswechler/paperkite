import * as Schema from "effect/Schema";
import { strictStruct } from "./strictStruct.ts";
import { ProjectId, ThreadId } from "../baseSchemas.ts";

export const ThreadRef = Schema.Struct({ threadId: ThreadId }).pipe(strictStruct);
export type ThreadRef = typeof ThreadRef.Type;

export const ProjectRef = Schema.Struct({ projectId: ProjectId }).pipe(strictStruct);
export type ProjectRef = typeof ProjectRef.Type;
