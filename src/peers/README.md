# A stand-in for peer rooms

The platform plans to offer peer rooms: live messages between people in the same app, over WebRTC connections
that the platform owns. They do not exist yet. This folder has the proposed API over the game's own WebRTC, so the rest
of the game is ready for it. **It is no safer than before:** the page still makes its own connections and still talks
to public servers.

`index.ts` is all that the game imports. `hubRoom.ts` and `guestRoom.ts` are the two sides of a room, `wire.ts`
is what they say to each other, and the rest is the connection and the handshake.

## Moving to `@immediately-run/sdk/peers`

1. Import from the SDK instead of `src/peers/index.ts`, and delete this folder, `test/room.test.ts`'s first two tests and the
   `@noble/curves` dependency.
2. In `App.tsx`, take the invite from `usePeerInvite()` instead of the `/j/<code>` path, and drop `code`. Old links stop working.
3. In `Lobby.tsx`, replace the QR code and link with a button that calls `room.showInvite()`. `Invite`, `QrCode`, `copyText`, `inviteUrl` and
   the `uqr` dependency go. The platform shows the link, and the app never sees it.
4. Declare the capability in `package.json`.

`HostSession`, `GuestSession` and the messages should not have to change.

## Left out here

`showInvite`, `remove`, `setOpen`, `setSuccessor`, `currentPeerRoom`, `getPeerInvite`, messages between two guests, size and rate
limits, and coming back after a reload. The game uses none of them today. A guest's `peers` lists only the hub and itself.

Two things here are not in the proposal. `joinPeerRoom` takes the code and an `AbortSignal`, for the Cancel button. The
hub's side tells guests when its page is hidden, so that they keep the connection until it is back.
