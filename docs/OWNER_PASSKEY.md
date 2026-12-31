# The owner's passkey (second step)

The owner's account opens every owner-only feature (`docs/LOCKED_FEATURES.md`) and the account list. A password alone should not be enough for that. With this step on, the owner signs in as usual and then confirms with a passkey: Face ID, Touch ID, Windows Hello or a security key. Nobody else is asked for anything, and nobody else is told the step exists.

**It is off until `OSAP_STEPUP` is set to `on` in Netlify.** Merging the code changes nothing on its own.

## What it does

- **Password only:** the owner's account works as an ordinary Full account. Owner-only files, the account list, the support page, codes, QA notes and preview passes all refuse, exactly as they do for anyone else.
- **After the passkey:** everything the owner has. The browser keeps a signed cookie for 7 days, then asks again. Signing out ends it.
- **Previews:** the live site hands a preview one hour of the step, good on that preview's address only. A preview's cookie is refused on the live site.
- **The server decides.** `ownerStep()` in `tools/stepup.mjs` runs before every "is this the owner?" on the server. `tests/stepup.test.mjs` fails when a new server file reads the owner without it.
- **What is stored:** public keys, a name for each device, and the dates added and last used (Netlify Blobs `osap-owner-passkeys`). The private half never leaves the device.

## Settings in Netlify

| Name | What it is |
|---|---|
| `OSAP_OWNER_RECOVERY` | A long random code, 24 characters or more, that only the owner holds. It lets a device add a passkey. The cookies are signed with a key made from it. |
| `OSAP_STEPUP` | `on` turns the step on. Unset or `off` means off. Any other value counts as on, so a typing slip never leaves the tools open. |
| `OSAP_OWNERS` | Who the owner is. For this step, name the account by its id, `id:<account id>` (Netlify > Identity > the user), rather than by email. |

They must cover production and deploy previews, and a new value takes effect with the next deploy.

## Turning it on

1. Make the recovery code in a password manager, keep it there, and set it in Netlify as `OSAP_OWNER_RECOVERY`. Deploy.
2. On each of at least two devices: sign in to OSAP, open Plan and sign-in, choose Owner passkeys, type a name and the recovery code, and add the passkey.
3. Set `OSAP_STEPUP` to `on`. Deploy.
4. Check both devices: the owner tools ask for the passkey, then open.

## Getting back in

- **One device lost:** use another device, open Owner passkeys and remove the lost one. Then change `OSAP_OWNER_RECOVERY` and deploy, because removing a passkey does not end a cookie already given. A new code ends them all; saved passkeys keep working.
- **Every device lost:** sign in with the password on a new device, choose Other ways, and add a passkey with the recovery code.
- **The code is lost too:** sign in to Netlify and set a new `OSAP_OWNER_RECOVERY`, or set `OSAP_STEPUP` to `off`, and deploy.

## Limits

- The owner's Netlify, GitHub and email accounts need their own second factor. Anyone who can change Netlify's settings can turn this off.
- Passkeys work at the live address only.
- Not checked on a real phone, or in the desktop and Android apps. Where a passkey can't be used, the account stays an ordinary Full account there.
