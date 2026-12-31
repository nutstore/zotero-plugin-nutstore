# Nutstore Sync Assistant architecture

The plugin configures WebDAV attachment syncing for **My Library**.
It changes Zotero’s file sync settings only after the user confirms **Set Up Sync**.
Zotero handles server verification and file transfers.

## Mode selection

At startup, the plugin checks for a valid Nutstore desktop client configuration
on Windows. If it finds one, it selects enhanced mode. Otherwise, it selects
standard mode. The choice stays in memory until the plugin restarts.

| Mode | WebDAV server | Credential source |
| --- | --- | --- |
| Standard | Nutstore over HTTPS | Browser sign-in through Nutstore SSO |
| Enhanced (Windows) | Local WebDAV service | Nutstore desktop client configuration file |

Both sources provide the same four fields: `scheme`, `url`, `username`, and
`password`. The URL excludes the scheme.

## Setup workflow

```mermaid
flowchart TD
    Login[Successful browser sign-in] --> SSO[Use saved SSO credentials]
    Click[Set Up Sync] --> Mode{Active mode}
    Mode -->|Standard| SSO
    Mode -->|Enhanced| File[Read desktop client settings]
    SSO --> Confirm{Confirm the displayed account?}
    File -->|Valid| Confirm
    File -->|Unavailable| Hint[Show client guidance and disable setup]
    Confirm -->|Cancel| Keep[Keep existing Zotero settings]
    Confirm -->|Set Up Sync| Write[Enable attachment sync and save WebDAV settings]
```

The [preferences pane](../src/modules/preference.ts) binds controls on `load`
and refreshes its display on `showing`. If the user has not signed in to Zotero
or has disabled attachment syncing for My Library, the pane shows setup instructions.
Opening the pane or restoring a saved login never triggers a confirmation or write.

The plugin does not monitor or automatically repair Zotero’s WebDAV
settings. Users can run **Set Up Sync** again to apply new settings.

## Configuration sources

### Standard mode

The [SSO flow](../src/utils/sso-pkce.ts) opens the browser and keeps the PKCE
verifier in memory. The [protocol handler](../src/modules/protocol.ts) receives
the `zotero://nutstore-sync` callback. The plugin exchanges the callback token
and verifier for a username and an access token, which serves as the WebDAV password.

The plugin [encrypts and saves](../src/utils/sso-credentials.ts) its own copy
of the credentials before asking for confirmation. Canceling setup keeps the
user signed in. Closing the pane clears the in-memory credential cache.
Signing out clears the plugin’s saved login and cancels pending authorization.
Neither signing out nor uninstalling the plugin removes Zotero’s WebDAV settings
or password.

### Enhanced mode

The desktop client manages sign-in and must remain running for file sync.
The [configuration reader](../src/utils/enhanced-config.ts) reads
`%USERPROFILE%\AppData\Roaming\Nutstore\Zotero\appsettings.json`.
The [example file](../test/fixtures/enhanced/appsettings.json) shows the
expected `WebDavServer` structure. The reader accepts `http` or `https` for
`Scheme` and requires nonempty strings for `Url`, `Credentials.Username`,
and `Credentials.Password`. The URL must remain nonempty after Zotero-style
normalization.

The plugin reads the file to display the account and reads it again when the
user starts setup. This picks up a changed port or password even if the pane
has stayed open. If the file becomes unavailable, reopening the pane retries
the read without switching modes.

## Writing to Zotero

The [shared confirmation flow](../src/modules/webdav.ts) displays the account
from the same settings object that the [WebDAV writer](../src/utils/zotero-webdav.ts)
uses after confirmation.

1. Read the previous storage target, clear cached WebDAV credentials, and
   reset the verification flag and storage controller where supported.
2. Enable attachment syncing for My Library and write the WebDAV settings.
   If the protocol changed or the stored URL differs from the normalized new
   URL, call Zotero’s `resetAllSyncStates()` for My Library.
3. After a reset, stop if the protocol, scheme, URL, or username changed
   while waiting. Otherwise, save the password. The
   [compatibility helper](../src/utils/zotero-compat.ts) uses `setPassword()`
   when available and the legacy `password` property otherwise.
4. Recheck the target after saving the password and after refreshing the
   native sync pane, if loaded. On Zotero 10 and later, fill the password
   field only if the target still matches.

The success indicator means Zotero accepted the settings. A native pane
refresh failure does not change that result. If a write fails, earlier changes
may remain in place. If the history reset fails, the plugin asks the user to
reset file sync history in Zotero before retrying setup.
