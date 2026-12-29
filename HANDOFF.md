# From Jot to Ennous

How an item sent from Ennous Jot reaches a desk in Ennous. This file is the same in both repositories.

A sent item is a copy. The original stays in Jot (in its Archive, unless Settings says otherwise), so nothing here can lose anything.

## Two ways

| The desk is kept | How it gets there | When it is there |
|---|---|---|
| In Ennous's iCloud container | Jot writes the file into the desk's `Inbox/`, images into its `Images/` | As soon as iCloud has it. Ennous takes it in like any file another device wrote |
| Inside Ennous on one device, or in a folder the user picked | Jot leaves it in the mailbox, addressed to that device | When Ennous is next on screen on that device |

Both need iCloud, and Jot has to be signed for Ennous's container (`iCloud.io.natelaffan.ennouswriter`) beside its own. The two apps belong to one developer team, which is what makes that possible.

On a Mac, between builds that aren't sandboxed, there is a second mailbox on the disk, so desks on that Mac can be sent to without iCloud: `~/Library/Application Support/io.natelaffan.ennouswriter/handoff/`.

## The mailbox

```text
<Ennous's container>/Handoff/
  jot.json                    Jot: the mailbox is wanted
  desks/<deviceId>.json       Ennous: the desks only this device has
  outbox/<sendId>/            Jot: one item
    request.json
    body.md | body.ennousnote
    cow-1f2e3d4c.png …
```

It is outside `Documents/`, so it isn't shown in iCloud Drive.

**Jot makes the folder.** Ennous does nothing until there is one, so nothing is written for people without Jot. A new installation therefore goes: open Jot, open Ennous, and its desks are in Jot's list.

**`deviceId`** is the same in both apps on one device, so Jot can say "On this device": the first 16 hex digits of the SHA-256 of `ennous-handoff:` and `identifierForVendor` (iOS) or `gethostuuid` in lower-case hex (macOS).

`desks/<deviceId>.json`:

```json
{ "version": 1, "deviceId": "3f0c…", "deviceName": "iPad", "seen": 1767000000000,
  "desks": [{ "id": "b1f2…", "name": "Garden" }] }
```

Desks in iCloud aren't listed: Jot sees those by itself. The file is written when it would say something new, and once a day so `seen` (ms) stays recent. Jot leaves out a device it hasn't heard of for 60 days, because a device that was wiped never takes its list back.

`request.json`:

```json
{ "version": 1, "id": "19b6…-k3f9a2bc", "deviceId": "3f0c…", "deskId": "b1f2…",
  "kind": "doc", "title": "A plan", "created": 1767000000000,
  "body": { "name": "body.md", "sha256": "…" },
  "images": [{ "name": "cow-1f2e3d4c.png", "sha256": "…" }] }
```

`kind` is `doc` (Markdown) or `notebook` (`.ennousnote`, images inside it). Every file in the folder is named with its hash.

## Rules

1. **Whole or not at all.** iCloud delivers files one at a time, in any order. Jot builds the folder under a name that starts with a dot and renames it; Ennous waits until every file is there and matches its hash, and asks iCloud for the ones that aren't.
2. **Only the device it is addressed to** takes an item, and deletes the folder once the item is in the desk.
3. **Images before the body,** so a doc is never in a desk without them.
4. **A taken name gets a number:** `A plan 2`. Not `A plan (2)`, which Ennous reads as a collision of one document. A file already there with the same bytes is the same item, filed before a quit.
5. **A desk that is gone** (deleted since the list was written): the item goes to the desk on screen, and Ennous says which.
6. **An unknown version is left alone,** for an Ennous that knows it.

Ennous: `src-tauri/src/handoff.rs`, `src/sync/handoff.js`. Jot: `src-tauri/core/src/handoff.rs`, `src-tauri/core/src/desks.rs`.

## Not covered

- An item addressed to a device that never opens Ennous again stays in the outbox. The original is in Jot.
- iOS gives apps no device name but "iPhone" or "iPad", so two iPads are told apart only by "On this device" and by their desks.
