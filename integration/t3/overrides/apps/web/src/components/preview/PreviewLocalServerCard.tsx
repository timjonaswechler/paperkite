import type { ThreadRef } from "@t3tools/contracts/single-server";
import type { MessageResolver } from "../../i18n/messages";
import type { PreviewableServer } from "./useDiscoveredLocalServers";
import { msg, useMessages } from "gt-react";
import { DiscoveryListRow } from "../ui/discovery-list";
import { PreviewFaviconIcon } from "./PreviewFaviconIcon";
interface Props {
  threadRef: ThreadRef;
  server: PreviewableServer;
  onOpen: () => void;
}
export function PreviewLocalServerCard({ threadRef, server, onOpen }: Props) {
  const m = useMessages();
  const subtitle = describeServer(server, m);
  return (
    <DiscoveryListRow
      onClick={onOpen}
      icon={<PreviewFaviconIcon threadRef={threadRef} url={server.requestedUrl} />}
      title={subtitle}
      description={`${server.host}:${server.port}`}
    />
  );
}
function describeServer(server: PreviewableServer, resolve: MessageResolver): string {
  if (server.processName) return server.processName;
  return resolve(
    msg("Listening", {
      $context: "a local server is listening on a port",
    }),
  );
}
