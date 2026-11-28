---
name: lift-expo-iphone
description: Start, restart or check the Expo dev server so the owner can test LIFT in Expo Go on their iPhone or Android phone, over the home LAN or Tailscale.
---

# Expo dev server for the owner's phones (macOS)

Always go through `scripts/expo-dev.sh`. It runs Expo as a launchd **user agent**
(`app.lift.expo`): starts at login, restarts if it crashes, listens on all
interfaces, and serves the **home LAN and Tailscale addresses at once**.

Do NOT set `REACT_NATIVE_PACKAGER_HOSTNAME` and do not start a second
`npx expo start` by hand: the variable pins one address, so a phone on the other
network gets a bundle URL it can't reach. Unset, Expo builds the bundle URL from
the address the phone connected on.

```bash
scripts/expo-dev.sh status      # checks BOTH addresses end to end, prints the exp:// URLs
scripts/expo-dev.sh restart     # e.g. after a dependency change
scripts/expo-dev.sh logs        # follow ~/Library/Logs/lift-expo.log
scripts/expo-dev.sh install     # first time on a new Mac (writes ~/Library/LaunchAgents/app.lift.expo.plist)
scripts/expo-dev.sh stop|start|uninstall
```

`status` asks for the manifest the way Expo Go does, via each address, and fails
if the server is unreachable there or hands back a bundle URL for another address.

Tell the owner to open in Expo Go:
- **Home Wi-Fi:** `exp://<lan-ip>:8081`
- **Away:** `exp://<tailscale-ip>:8081`, with Tailscale on (Mac and phone).

`status` prints both real addresses; don't write them into the repo (it's public).

Gotchas:
- Expo CLI must be signed in (`npx expo login`) as the same Expo account as Expo
  Go on the phone (or Expo Go signed out), or the phone is refused.
- Expo Go must be the SDK 58 build on both phones (see `docs/ops/ENVIRONMENT.md`).
- Expo Go only; native iOS builds need Xcode, which this setup doesn't use.
