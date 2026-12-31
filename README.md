# Nutstore for Zotero

Set up WebDAV attachment syncing for **My Library** without entering a server address or password manually. The plugin fills in the settings once you confirm. Zotero handles server verification and file transfers.

<img src="./doc/nutstore_logo.svg" alt="Nutstore" width="240">

## Installation

The plugin supports Zotero 7–11.

1. Download the `.xpi` file from the [latest release](https://github.com/nutstore/zotero-plugin-nutstore/releases/latest).
2. In Zotero, open **Tools → Plugins**.
3. Use the gear menu to install a plugin from a file, then select the downloaded `.xpi`.

## Set up attachment sync

1. In Zotero’s **Settings → Sync**, sign in to Zotero and enable file syncing for **My Library**.
2. Open **Settings → Nutstore Sync Assistant**. The plugin selects a mode at startup.
   - **Standard mode** — Click **Sign In to Nutstore**, authorize in your browser, and allow it to open Zotero. If you’re already signed in, click **Set Up Sync**.
   - **Enhanced mode (Windows only)** — If the plugin detects a valid Nutstore desktop configuration, it uses the local WebDAV service. Keep the desktop app running and signed in, then click **Set Up Sync**.
3. Check the account in the confirmation dialog. Click **Set Up Sync** to replace the current attachment sync settings for **My Library**, or **Cancel** to keep them.

After **Settings saved** appears, use **Verify Server** in Zotero’s sync settings to check the connection.

The plugin never updates your settings automatically. If the desktop app’s port or credentials change, run **Set Up Sync** again. Signing out of the plugin or uninstalling it leaves Zotero’s sync settings intact.

## Account usage and reminders

In standard mode, **Nutstore Sync Assistant** shows the signed-in account’s plan, usage, and last successful update. Automatic reminders apply when **My Library** attachment syncing uses the same Nutstore WebDAV account.

The first confirmed traffic limit, full storage quota, expired plan, or frozen account triggers a reminder. While the account remains affected, it can trigger at most one reminder every 72 hours, even across Zotero restarts. A successful check that finds the account healthy resets the reminder. See [Account checks and reminders](./doc/architecture.md#account-checks-and-reminders) for query and retry intervals.

## Development

See [Plugin architecture](./doc/architecture.md) for the configuration workflow and credential handling.

Use Node.js 22 or later and pnpm 10. Set `NUTSTORE_PAT` to a GitHub token with read access to the `@nutstore` packages on GitHub Packages.

```sh
pnpm install
pnpm build
node --test test/webdav.test.mjs
```

The build produces `.scaffold/build/nutstore.xpi`.

## License

[AGPL-3.0-or-later](./LICENSE)
