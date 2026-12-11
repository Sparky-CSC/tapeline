# Tapeline (web)

A web version of the Tapeline Android app for the Xiaojiang / HOTO laser measure (model QWCJY001,
advertises as `XIAOJIANG.CC_xxxx`). Open it at **https://sparky-csc.github.io/tapeline/**.

It talks to the measure straight from the browser over Bluetooth. No account, no server: pairings,
readings and history stay in that browser.

## Where it works

Chrome or Edge on Android, Windows, Mac, Linux and Chromebooks. Not on iPhone or iPad, because Apple
doesn't allow Web Bluetooth in any browser there. Without Bluetooth you can still type lengths, use the
tools and look through history.

## Using it

1. Tap **Connect** and pick the measure in Chrome's list. Chrome asks each time you open the page.
2. If the measure is already paired with the Tapeline app, don't pair it again here (a measure remembers
   one app at a time). In the Tapeline app open **Settings → Your measures → Copy for web app**, then open
   that link in Chrome or paste it under **Settings → Add a pairing code**. Both can then use the measure,
   one at a time.
3. Press the button on the measure. Each reading shows on **Measure** and is saved to **History**.

## What it does

- Live readings in ft-in with fractions, feet, inches, m, cm or mm, with the other system underneath.
- **Tools** that fill from successive shots, with a diagram of where to stand and shoot: add up,
  difference, area, room volume, wall area, triangle, two- and three-shot heights, circle. Any shot can be
  retaken or typed in.
- **History** with labels, notes, projects, stars and search. Select all, or everything older than 30 days
  (starred ones are left out), then delete or export. CSV export uses the same columns as the Android app.
- The measure's reference edge and display unit, from Settings.
- Speak readings, vibrate, keep the screen on.
- Bluetooth log with every packet, decrypted where possible, plus a box for custom commands.
- Works offline after the first visit and can be added to the home screen.

## Pairing links

`https://sparky-csc.github.io/tapeline/#pair=<24 hex>&name=<advertised name>&label=<your name>`

The secret sits after the `#`, which browsers never send to a server, and the page removes it from the
address bar as soon as it reads it. Anyone with the link can use that measure, so send it only to your
own devices.

## Development

Plain ES modules, no build step. Tests run with Node 20+:

```
node --test test/*.test.mjs
```

## Credits

The Bluetooth protocol and login code are ported from [Zamer](https://github.com/yelloduxx/zamer) by
yelloduxx, under the Apache License 2.0. See [THIRD_PARTY.md](THIRD_PARTY.md).
