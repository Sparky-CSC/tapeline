# Tapeline (web)

A web version of the Tapeline Android app for the Xiaojiang / HOTO laser measure (model QWCJY001,
advertises as `XIAOJIANG.CC_xxxx`) and Huepar Bluetooth laser measures (BLM-100-BT, S60-BT, S80-BT,
S100-BT, S120-BT and the green-beam versions; they advertise as `LDM-…` or `BLM-…`). Open it at **https://sparky-csc.github.io/tapeline/**.

It talks to the measure straight from the browser over Bluetooth. No account is needed: pairings,
readings and history stay in that browser, unless you sign in to share project measurements.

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
   A Huepar measure needs no pairing: pick it and it connects (close the Huepar app first). **Measure from
   phone** under the reading fires it from the screen.
3. Press the button on the measure. Each reading shows on **Measure** and is saved to **History**.

## Marking out

**Tools → Mark out** works out where marks go and guides the measure to each one.

- **Share out a space**: how many items, how wide each is, and what happens at the ends (the same gap, half a
  gap, or items touching both ends). Mark centers, near edges or both edges.
- **Every so far**: a mark at a set spacing, with its own distance to the first one.
- **Start marking**: aim at the wall, slide the measure and take readings. Each says how far to move, and turns
  green (with three buzzes, or spoken) within the tolerance you picked. Your place is kept if the page reloads.
- **Print the marks** prints the list, a receipt, or a label for each mark.

Readings taken while marking out aren't saved to History.

The angle tools take a typed angle or read it from the phone laid flat along the measure (`js/tilt.js`). A
phone's tilt is good to about half a degree, which is about 2 inches in 20 feet.

## Built-in guide

The **Guide** button at the top (and **Settings → Guide**) opens step-by-step help: getting started, measuring,
history and printing, and sharing. It opens by itself the first time someone uses Tapeline in a browser.
**Download (PDF)** saves the same text as [Tapeline-Guide.pdf](Tapeline-Guide.pdf).

The text is in `js/guide-data.js`. After editing it, run `node tools/guide-pdf.mjs` (needs Playwright) and commit
the new PDF; a test fails if the PDF is out of date.

## What it does

- Live readings in ft-in with fractions, feet, inches, m, cm or mm, with the other system underneath.
- **Tools** that fill from successive shots, with a diagram of where to stand and shoot: add up,
  difference, area, room volume, wall area, triangles, trapezoid, two- and three-shot heights, circle, cylinder,
  diagonal (for squaring a frame), slope, and heights from an angle. Any shot can be retaken or typed in.
- **Mark out**: share a space out evenly or put a mark every so far, then follow live "closer" and "farther"
  guidance to each one. See [Marking out](#marking-out).
- **History** with labels, notes, projects, stars and search. Select all, or everything older than 30 days
  (starred ones are left out), then delete or export. CSV export uses the same columns as the Android app.
- **Print** from History (everything shown, a selection, or one measurement) and from a tool's result:
  a full page, a receipt or labels. See [Printing](#printing).
- **Plans**: a room plan or theatre groundplan that fits itself to your readings, with a 3D view and
  printing to scale. See [Plans](#plans).
- **Photos** under History: put your readings on a photo, live camera pinning, and AR. See [Photos](#photos).
- The measure's reference edge and display unit, from Settings.
- Speak readings, vibrate, keep the screen on.
- Bluetooth log with every packet, decrypted where possible, plus a box for custom commands.
- Works offline after the first visit and can be added to the home screen.

## Shared projects

Sign in under **Settings → Shared projects** with Google, the same way as the shop's To-Do List
(it uses the To-Do List's Google sign-in, so people who already allowed that aren't asked again).
The measurements live in a Google Sheet, "Tapeline shared measurements", on the Measurements tab.
Anyone the sheet is shared with as an editor can sign in and share; nobody else can read it.

While you're signed in, every measurement that has a project is shared with everyone else who signs
in, so one person can measure and another can build from the numbers later. History shows who took
each one. Measurements with no project stay on that device only. Readings taken while signed out, or
offline, go out the next time the app syncs. Google's permission lasts about an hour; after that the
app asks you to tap **Sync now** to renew it.

The first columns of each row are there for people reading the sheet. The last column holds the
measurement itself, and that is what the app reads back, so edit measurements in the app, not the
sheet. Deleting a shared measurement deletes it for everyone. Signing out never revokes the Google
permission, because that would sign you out of the To-Do List too.

## Printing

**Print** opens a dialog with two kinds of destination.

- **Print dialog**: the device's own print dialog, so any printer it can already use works, on any
  browser including iPhone (AirPrint). Pick a layout: a full page as a table (good for a project summary:
  filter History by project, then Print), a 58 or 80 mm receipt roll, or labels, one per measurement, in
  common sizes or your own. Receipt and label printers need their driver installed for this; set the
  paper to match and margins to none.
- **A receipt or label printer added under Settings → Printers**: Tapeline sends to it directly, with no
  driver. Receipt printers use ESC/POS; label printers use TSPL (TSC, Munbyn, iDPRT, Xprinter, Rollo and
  most shipping-label printers) or ZPL (Zebra and compatibles). Connect by Bluetooth LE, USB cable, or
  on a computer a Bluetooth serial port or USB-serial port. **Test** prints a sample.

Each label has the result in large type, the label or tool, and the project and date. Thermal printers
print plain text, so ft² prints as "sq ft".

Direct printing needs Chrome or Edge. Printers that use only classic Bluetooth don't show up in the
Bluetooth list on Android; on a computer pair them in Bluetooth settings and add them as a serial port.
Brother QL and DYMO label printers use their own languages: print to them through the print dialog. On
Windows, a USB printer with a driver installed can't be reached directly; use the print dialog.

## Photos

Open **History → Photos**.

- **Take or choose a photo.** Drag across it from one end of what you're measuring to the other, then
  press the measure's button: the reading fills that line. Or tap a recent reading, or type one. A reading
  that comes in with no line waiting adds a line across the middle for you to drag into place. Tap a line
  to label it, retake it, type it or delete it, and drag it or its ends to move it.
- **Arrow** and **Note** put words on the photo without a measurement.
- Each reading on a photo is also saved in History, with the photo's project, so it's shared like any other
  measurement. The photos themselves stay on this device; they're not in the shared Sheet.
- **Save image** shares or downloads the photo with the measurements drawn on. **Print** prints the photo
  with a numbered table of the measurements under it.
- **Live camera** shows the back camera. Each reading is pinned where the laser's red dot is in the picture
  (or on the cross in the middle if the dot isn't found, which happens in bright light or far away), and the
  pin follows that spot as you move the camera. Turn on **Recognise things** to box and name what the
  camera sees; a pin is named after the thing it's on. **Snap** saves the picture and its pins as a photo
  you can then fix up. Recognition runs on the device; it downloads about 20 MB the first time.
- Limits, plainly: recognition only knows the 80 everyday things in the COCO set (chair, table, couch,
  person, TV, laptop, bottle and so on), not walls, flats, platforms or lumber. Pins are kept on their spot by
  matching the picture around them, which works on textured surfaces and slow camera moves; on a bare wall
  or after a quick turn they drift or are lost. That's not real AR.
- **AR** shows on Android phones that have Google Play Services for AR. Pins stay fixed in the room as you
  walk around: put the ring on the laser dot and take the reading. Chrome doesn't give the page the camera
  picture in AR, so there's no recognition, dot finding or Snap there; the readings go to History.

## Plans

- **Start** from a rectangle, L or T, from a theatre layout (proscenium, thrust, black box), by tapping out a
  shape, or by tracing a picture of an existing flat plan. Tracing is by hand; a photo of a room can't be
  turned into a plan automatically.
- **Measure** the walls one after another. Measured walls keep their exact length, square corners stay square
  and unmeasured walls follow. If the readings can't all be true, the walls lean and the plan says so.
- **Doors, windows, openings, nooks and open edges** go on walls; **platforms, stairs, flats, drapes and blocks**
  go on the floor. With the centre and plaster lines on, pieces are placed from those (SL/SR, US/DS), with the
  audience at the bottom of the page.
- **3D** is drawn from the same numbers with plain WebGL (`js/plan3d.js`), so it works offline: turn the room, or
  walk through it at eye height.
- **Print to scale** on Letter or A4 with a scale bar and a table of lengths, or save an image.
- **Photos** can be attached to the wall they show.
- Plans are kept in this browser (localStorage) and aren't shared through the Sheet. Their readings are
  ordinary History entries, so those are shared when the plan has a project.

`js/plan.js` has the data and the maths (tested in `test/plan.test.mjs`), `js/plan-ui.js` the screen.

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

Huepar support (`js/huepar.js`) is written from Mafketel's notes on the Huepar LDM-S60-BT Bluetooth protocol
(https://github.com/Mafketel/huepar-laser-distance-meter-ldm-s60-bt-BLE-protocol); no code was copied.
