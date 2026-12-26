export type WorkspaceMode = "old" | "new";
export const WORKSPACE_MODE_KEY = "agri-bulk-test-disabled";
export const ACTIVE_FIRM_KEY = "agriledger-active-firm";
export const WORKSPACE_TAB_KEY = "agriledger-workspace-tab";
/** Keep the original persisted flag compatible with existing installations. */
export function requestedWorkspace(value:string|null):WorkspaceMode|"auto" {
  return value==="1"?"new":value==="0"?"old":"auto";
}
export function workspaceFlag(mode:WorkspaceMode):string {
  return mode==="new"?"1":"0";
}
/** Explicit tab URLs win; a separate tab must not inherit the latest switch made elsewhere. */
export function workspacePreference(href:string, tabValue:string|null, sharedValue:string|null):WorkspaceMode|"auto"{
  try {
    const mode=new URL(href).searchParams.get("workspace");
    if(mode==="old"||mode==="new")return mode;
  }catch{/* malformed location falls back to the saved preference */}
  const tab=requestedWorkspace(tabValue);
  return tab!=="auto"?tab:requestedWorkspace(sharedValue);
}
export function workspaceLocation(href:string,screen?:string,mode?:WorkspaceMode):string {
  const url=new URL(href);
  if(screen)url.searchParams.set("screen",screen);
  if(mode)url.searchParams.set("workspace",mode);
  return url.toString();
}
export function workspaceFirmKey(mode:WorkspaceMode):string {
  return ACTIVE_FIRM_KEY+":"+mode;
}
/** Separate saved selection for each workspace and browser tab. */
export function preferredFirm(mode:WorkspaceMode,tab:Pick<Storage,"getItem">,shared:Pick<Storage,"getItem">):string{
  return tab.getItem(workspaceFirmKey(mode))||shared.getItem(workspaceFirmKey(mode))||shared.getItem(ACTIVE_FIRM_KEY)||"main";
}
