import { useProjects } from "../../state/entities";
import { singleServerSettingsGroups } from "./singleServerSettingsScope";
export function useSettingsProjectGroups() {
  return singleServerSettingsGroups(useProjects());
}
