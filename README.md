![BondBot](./docs/brand/bondbot-banner.png)

BondBot is a self-hosted crew of AI teammates. Each one has its own memory, routines, apps and
computer. It runs on your own machine, with your own model keys.

## Features

- **A computer for every bot.** Browser, terminal, files and a full desktop. Watch it work, take
  control to sign in, then hand it back.
- **Bots that work together.** Put them in a group, @mention them, and they split the work.
- **Routines.** Run a bot on a schedule, from an email or from a webhook.
- **Voice notes and calls.** Record offline; it sends and transcribes when you are back.
- **VPN per bot,** with a kill switch. Upload your VPN's WireGuard files in Settings and test
  them in one click ([setup](./docs/bondbot/VPN.md)). Each bot's panel shows its public IP and
  country, and BondBot warns you when two bots share an IP, a VPN drops or comes out in the wrong
  country.
- **Multiview.** Up to four bots side by side, each screen above its chat ([more](#multiview)).
- **Live reasoning** under each reply, and one-tap model switching.
- **Phone friendly.** Split view with the bot's screen docked above the chat.
- **The look.** A pixel skull that builds itself out of code, a Quake-font wordmark, pixel cursor
  effects, and twelve colour themes from true Black and Neon to warm Paper.
- **PIN sign-in.** Pick a 6-digit PIN instead of a password, with dial-up tones.

## Multiview

Watch up to four bots at once. Each tile shows a bot's live computer screen with its own chat
underneath, so you can follow several jobs and step into any of them without switching chats.

![Multiview with four example bots](./docs/brand/multiview-preview.svg)

<sub>An illustration with made-up bots, not a screenshot.</sub>

- **2, 3 or 4 tiles,** in columns, a 2×2 grid, or one large tile beside two small ones.
- **Three views:** big screens with chat drawers, chat columns with a small screen each, or chat
  only for when you just want the conversation.
- **A real chat in every tile.** Send, stop and read replies there; drag its edge to resize it or
  fold it away. One click opens the full chat.
- **Hands on when you need it.** Double-click a screen to take control (to sign in, say), maximise
  a tile, or open the screen full size.
- **Status at a glance:** what each bot is doing and which VPN its computer is on.
- **Arranged your way.** Drag bots in from the sidebar or pick one from a tile's menu; snap tile
  dividers into line. The layout is remembered for each Space.
- **On a phone** it pages through two tiles at a time.

Turn it on or off in Settings › BondBot › Workspace.

## Run from source

You need Node.js 24.15+ (24.x) or 26+, pnpm 12 and Docker.

```bash
pnpm install
```

```bash
cp .env.example .env
```

```bash
pnpm sandbox:build
```

```bash
pnpm dev
```

Server images build from [infra/compose/Dockerfile](./infra/compose/Dockerfile).

A 6-digit PIN is much weaker than a password. Keep a server that allows it on a private network.

## Docs

- [What changed](./docs/bondbot/CHANGELOG-BONDBOT.md)
- [Deploy notes and gotchas](./docs/bondbot/LOCAL-PATCHES.md)
- [Guides](./docs)

## License

Apache-2.0. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
