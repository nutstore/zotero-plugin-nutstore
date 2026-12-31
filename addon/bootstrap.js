/**
 * Most of this code is from Zotero team's official Make It Red example[1]
 * or the Zotero 7 documentation[2].
 * [1] https://github.com/zotero/make-it-red
 * [2] https://www.zotero.org/support/dev/zotero_7_for_developers
 */

var chromeHandle;

function install(data, reason) { }

async function startup({ id, version, resourceURI, rootURI }, reason) {
  var aomStartup = Components.classes[
    "@mozilla.org/addons/addon-manager-startup;1"
  ].getService(Components.interfaces.amIAddonManagerStartup);
  var manifestURI = Services.io.newURI(rootURI + "manifest.json");
  chromeHandle = aomStartup.registerChrome(manifestURI, [
    ["content", "__addonRef__", rootURI + "content/"],
  ]);

  /**
   * Global variables for plugin code.
   * The `_globalThis` is the global root variable of the plugin sandbox environment
   * and all child variables assigned to it is globally accessible.
   * See `src/index.ts` for details.
   */
  Components.utils.importGlobalProperties(["crypto", "fetch", "TextEncoder", "URL", "URLSearchParams", "btoa"]);
  const ctx = { rootURI, crypto, fetch, Response, TextEncoder, URL, URLSearchParams, btoa };
  if ("__testBuild__" === "true") {
    Components.utils.importGlobalProperties(["DOMParser"]);
    ctx.DOMParser = DOMParser;
  }
  ctx._globalThis = ctx;

  Services.scriptloader.loadSubScript(
    `${rootURI}/content/scripts/__addonRef__.js`,
    ctx,
  );
  await Zotero.__addonInstance__.hooks.onStartup();
}

async function onMainWindowLoad({ window }, reason) {
  await Zotero.__addonInstance__?.hooks.onMainWindowLoad(window);
}

async function onMainWindowUnload({ window }, reason) {
  await Zotero.__addonInstance__?.hooks.onMainWindowUnload(window);
}

async function shutdown({ id, version, resourceURI, rootURI }, reason) {
  if (reason === APP_SHUTDOWN) {
    return;
  }

  await Zotero.__addonInstance__?.hooks.onShutdown();

  if (chromeHandle) {
    chromeHandle.destruct();
    chromeHandle = null;
  }
}

function uninstall(data, reason) {
  // Preserve the WebDAV settings managed by Zotero itself, but remove the
  // plugin's own authorization and state when the user explicitly uninstalls.
  if (reason !== ADDON_UNINSTALL) {
    return;
  }

  const prefsPrefix = "extensions.zotero.zotero-plugin-nutstore";
  const pluginPrefs = [
    "nutstore-sso-token",
    "nutstore-webdav-force-set",
    "nutstore-env-mode",
    "metering-reminders",
  ];

  for (const key of pluginPrefs) {
    const pref = `${prefsPrefix}.${key}`;
    if (Services.prefs.prefHasUserValue(pref)) {
      Services.prefs.clearUserPref(pref);
    }
  }
}
