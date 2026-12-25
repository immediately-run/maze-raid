# Maze raid

Capture the flag in a maze. You and up to seven friends play on one team, each on your own phone,
against a team of bots.

**[Play it on immediately.run](https://immediately.run/present/github/immediately-run/maze-raid/main/)**

## How to play

1. One person opens the link, taps **Host a game** and shows the QR code or sends the invite link.
2. Everyone else opens it and taps **Join the game**. No account, nothing to install.
3. Take the amber flag at the top of the maze and carry it to your pink base at the bottom.

On your own half, touching a bot sends it back to its base. On their half, they do that to you. The
corridor across the middle is safe. Three flags win, or the most after four minutes; a draw goes to
one minute of next flag wins. Bots fill your team up to three.

Now and then a **portal** opens for ten seconds: a whirl in each half of the maze. Step into one and
you come out of the other, flag and all. Its ring runs down as it closes, and the map shows where it
is. The bots use portals too.

| | |
|---|---|
| Run | Drag anywhere: a stick appears under your thumb. Or switch on **Tilt** and lean the phone. |
| Dash | The Dash button or a second finger. With tilt on, tap anywhere. |
| Call out | The speech bubble: Attack, Defend, Help, Nice one. |
| On a computer | Arrow keys or WASD, and the space bar. |

## How it works

- **The host's phone runs the match.** The others connect to it directly over WebRTC and send it
  their input 30 times a second; it sends back 15 snapshots. Each phone predicts its own avatar
  with the same movement code, so running feels immediate.
- **Meeting up needs a relay for a moment.** Phones cannot find each other by themselves, so the
  WebRTC handshake goes through the public PeerJS broker and several Nostr relays at once. It is
  encrypted with a key made from the invite code, so the relays cannot read it. Google's and
  Cloudflare's public STUN servers tell each phone its address. The game itself never passes
  through any of them.
- **Dropping out** hands your avatar to a bot until you are back. Late arrivals take over a
  friendly bot, or both teams grow by one.

## Limits

- There is no TURN server. Two phones on networks that forbid direct connections (some mobile and
  company networks) cannot play together; the same Wi-Fi usually solves it.
- The match pauses while the host's phone is locked or in another app, and ends if the host leaves.

## Develop

```bash
npm install
npm run dev     # open it in two windows to play against yourself
npm test
npm run build
npm run lint
```
