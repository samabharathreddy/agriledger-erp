export type WorkspaceMode = "old" | "new";
export const WORKSPACE_MODE_KEY = "agri-bulk-test-disabled";
export const ACTIVE_FIRM_KEY = "agriledger-active-firm";
/** Keep the original persisted flag compatible with existing installations. */
export function requestedWorkspace(value:string|null):WorkspaceMode|"auto" {
  return value==="1"?"new":value==="0"?"old":"auto";
}
export function workspaceFlag(mode:WorkspaceMode):string {
  return mode==="new"?"1":"0";
}
export function workspaceLocation(href:string,screen:string):string {
  const url=new URL(href);
  url.searchParams.set("screen",screen);
  return url.toString();
}
export function workspaceFirmKey(mode:WorkspaceMode):string {
  return ACTIVE_FIRM_KEY+":"+mode;
}
