/**
 * Installing Traike as a phone app (the manifest already makes the site installable, with the Traike icon).
 * Chrome and Samsung Internet fire `beforeinstallprompt` once per page load, often before React mounts, so this head
 * script keeps the event on window; the install button then opens the browser's own install dialog from it.
 * iPhone has no such event: there the button explains Share > Add to Home Screen.
 */
export const INSTALL_INIT_SCRIPT = `(function(){function ping(){window.dispatchEvent(new Event("tk-install"))}window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__tkInstall=e;ping()});window.addEventListener("appinstalled",function(){window.__tkInstall=null;window.__tkInstalled=true;ping()})})()`;

export type InstallMode = "installed" | "prompt" | "ios" | "manual";

/** What the install button does: nothing (already an app), the browser's dialog, or how-to steps. */
export function installMode(env: { standalone: boolean; installed: boolean; hasPrompt: boolean; ios: boolean }): InstallMode {
  if (env.standalone || env.installed) return "installed";
  if (env.hasPrompt) return "prompt";
  return env.ios ? "ios" : "manual";
}
