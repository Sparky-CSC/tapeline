// The text of Tapeline's built-in guide (the Guide button) and of Tapeline-Guide.pdf.
// After changing it, run `node tools/guide-pdf.mjs` and commit the new PDF.
export default {
  app: 'Tapeline',
  title: 'Tapeline: setup and how to use it',
  lead: 'Tapeline takes readings from the shop\'s laser measures (Xiaojiang / HOTO, and Huepar Bluetooth models such as the BLM-100-BT) over Bluetooth, does the maths for you, and keeps every measurement in a history you can print, export or share with the shop.',
  pdf: 'Tapeline-Guide.pdf',
  storageKey: 'tapeline.guideSeen',
  accent: '#f4c21b',
  onAccent: '#26292c',
  footer: 'Tapeline web: https://sparky-csc.github.io/tapeline/ · Open the guide in the app with the **Guide** button at the top.',
  sections: [
    {
      key: 'setup',
      tab: 'Get started',
      title: 'Get started',
      lead: 'Do this once on each phone, tablet or computer.',
      steps: [
        ['Use Chrome or Edge', 'Android, Windows, Mac, Linux or a Chromebook. iPhone and iPad can\'t talk to the measure (Apple blocks Bluetooth in every browser there), but you can still type lengths, use the tools and look through history.'],
        ['Add it to your home screen', '**Settings → Keep this app → Add Tapeline to your home screen**, or **Install** in the browser menu. After the first visit it works with no signal.'],
        ['Connect the measure', 'Turn the measure on, tap **Connect** at the top and pick it in Chrome\'s list (a Xiaojiang shows as `XIAOJIANG.CC_…`, a Huepar as `LDM-…` or `BLM-…`). Chrome asks each time you open the page; that\'s normal.'],
        ['Huepar measures', 'A Huepar (BLM-100-BT, S60-BT, S80-BT, S100-BT, S120-BT and the green-beam versions) needs no pairing code: pick it and it connects. Close the Huepar app first, because the measure talks to one app at a time. **Measure from phone** under the reading fires it from the screen: the first tap turns the laser on, the next one measures.'],
        ['Already using the Tapeline phone app?', 'Don\'t pair the measure again here: it remembers one app at a time. In the phone app open **Settings → Your measures → Copy for web app**, then open that link in Chrome, or paste it under **Settings → Add a pairing code**.'],
        ['Pick your units', '**Settings → Units**: ft-in with fractions, feet, inches, m, cm or mm, how finely to round, and whether to show the other system underneath.'],
        ['Optional extras', '**Settings → Readings**: read each reading out loud, vibrate, keep the screen on. **Settings → On the measure**: measure from the rear or front edge.'],
      ],
    },
    {
      key: 'measure',
      tab: 'Measuring',
      title: 'Taking measurements',
      steps: [
        ['Set the project first', 'Type or pick a **Project** on the Measure tab. Every reading is filed under it, which makes History, printing and sharing much easier.'],
        ['Press the button on the measure', 'The reading shows in large type on **Measure** and is saved to **History**. **Recent** lists the last few; **Clear** empties that list only, History keeps them.'],
        ['No Bluetooth? Type it', 'Type a length such as `6\' 9 1/4"` or `2.4 m` in **Type a length** and tap **Add**.'],
        ['Let a tool do the maths', 'Open **Tools** and pick one: add up, difference, area, room volume, wall area, triangles, trapezoid, circle, cylinder, diagonal, slope, or heights from two or three shots. The diagram shows where to stand and what to shoot; each reading fills the next shot.'],
        ['Mark out a run', '**Tools → Mark out**. **Share out a space** spaces things evenly: shoot the space, then say how many and how wide. **Every so far** puts a mark at a set spacing. Tap **Start marking**, aim at the wall and slide the measure: each reading says how much **closer** or **farther** to go, and turns green on the mark. Tap **Marked, next one**. With **Read each reading out loud** on, it says the direction, so you can keep your eyes on the floor.'],
        ['Heights from an angle', '**Height from an angle** and **Between two points** need the angle of the shot. Leave the measure where it is, lay the phone flat along it with the top edge toward the target, and tap **Read the angle with this phone**. Or type the angle. Half a degree off at 20 ft is about 2 inches, so use the two- or three-shot height when you can.'],
        ['Fix a shot', 'Tap any shot to retake it, or type it in the box under the list. **All tools** goes back to the list. Results can be printed straight from the tool.'],
      ],
    },
    {
      key: 'history',
      tab: 'History & print',
      title: 'History, printing and photos',
      steps: [
        ['Find a measurement', '**History → Measurements**: search, or filter by **Project**. Tap **★** to star one, or **Edit** to add a label or a note.'],
        ['Clean up or export', 'Tap **Select**, then **Select all** or **Older than 30 days** (starred ones are left out), then **Export** (CSV), **Print** or **Delete**. **Export all as CSV** saves everything.'],
        ['Print', '**Print** gives a full page as a table, a 58 or 80 mm receipt, or labels. **Print dialog** works on any device and any printer it already knows, iPhone included. To send straight to a receipt or label printer, add it under **Settings → Printers** (Chrome or Edge).'],
        ['Measure on a photo', '**History → Photos → Take or choose a photo**. Drag a line across what you\'re measuring, then press the measure\'s button: the reading fills the line. Tap a line to label, retake, type or delete it. **Arrow** and **Note** point things out in words. **Save image** or **Print** when done.'],
        ['Live camera and AR', '**Live camera** pins each reading where the laser dot is; **Snap** saves it as a photo. **AR** (on Android phones with Google Play Services for AR) keeps pins fixed in the room. Both are guides, not surveying tools: pins drift on bare walls.'],
      ],
    },
    {
      key: 'share',
      tab: 'Sharing',
      title: 'Sharing with the shop, and keeping your data',
      steps: [
        ['Sign in to share', '**Settings → Shared projects → Sign in with Google**, the same account you use for the To-Do List. If it says you can\'t open the sheet, ask the shop manager to share it with you.'],
        ['What gets shared', 'While you\'re signed in, every measurement **with a project** goes to everyone else who signs in, with your name on it. Measurements with no project stay on this device.'],
        ['Offline is fine', 'Readings taken offline or signed out go out the next time the app syncs. Google\'s permission lasts about an hour; after that tap **Sync now**.'],
        ['Edit in the app, not the sheet', 'The app reads its own column back. Deleting a shared measurement deletes it for everyone.'],
        ['Sign out on shared devices', 'Tap **Sign out** when you\'re done on a shop computer or tablet.'],
        ['Keep a copy', 'Unshared measurements live only in this browser. Clearing browser data erases them, so **Export all as CSV** now and then.'],
        ['If the measure won\'t connect', 'Make sure it\'s on and not connected to another phone or to the Huepar app. Under **Settings → Bluetooth log** try **Connect, showing every device**, and copy the log if you need help.'],
      ],
    },
  ],
};
