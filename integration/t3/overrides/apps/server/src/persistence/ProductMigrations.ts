import { createSubmissions } from "@paperkite/core/SubmissionStore";
import { createPackages } from "@paperkite/core/PackageStore";
import { createSetup } from "@paperkite/core/Setup";
import { addAttachmentMetadata, createAttachments } from "@paperkite/core/AttachmentStore";
import {
  addDocumentBuilds,
  createDocumentPreferences,
  createCoverLetters,
  createDocuments,
  createImports,
  createTemplateVersions,
} from "@paperkite/core/DocumentStore";
import { createChatContext } from "../paperkite/integration/ChatContext.ts";
import {
  createApplications,
  createApplicationReceipts,
  createPostingAnalyses,
} from "../paperkite/integration/Applications.ts";
import { coreMigrationEntries } from "./CoreMigrationCatalog.ts";
import { createMigrationRunner } from "./MigrationRunner.ts";
import Workflows from "./Migrations/SingleServerWorkflows.ts";

// A fresh format catalog: absent peer entries are not executed or recorded as successful.
const binding = createMigrationRunner(
  [
    ...coreMigrationEntries,
    [110, "Workflows", Workflows] as const,
    [112, "Applications", createApplications] as const,
    [113, "Documents", createDocuments] as const,
    [114, "TemplateImports", createImports] as const,
    [115, "TemplateVersions", createTemplateVersions] as const,
    [116, "Attachments", createAttachments] as const,
    [117, "ApplicationPackages", createPackages] as const,
    [118, "AttachmentMetadata", addAttachmentMetadata] as const,
    [119, "DocumentBuilds", addDocumentBuilds] as const,
    [120, "DocumentPreferences", createDocumentPreferences] as const,
    [121, "ChatContext", createChatContext] as const,
    [122, "PostingAnalyses", createPostingAnalyses] as const,
    [123, "CoverLetters", createCoverLetters] as const,
    [124, "ApplicationReceipts", createApplicationReceipts] as const,
    [125, "Setup", createSetup] as const,
    [126, "Submissions", createSubmissions] as const,
  ].toSorted(([a], [b]) => a - b),
);

export const { migrationManifest, hasPendingMigrations, runMigrations } = binding;
