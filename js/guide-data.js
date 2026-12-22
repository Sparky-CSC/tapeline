// The text of Tapeline's built-in guide (the Guide button) and of Tapeline-Guide.pdf.
// After changing it, run `node tools/guide-pdf.mjs` and commit the new PDF.
export default {
  app: 'Tapeline',
  title: 'Tapeline: setup and how to use it',
  lead: 'Tapeline takes readings from the shop\'s laser measure (Xiaojiang / HOTO) over Bluetooth, does the maths for you, and keeps every measurement in a history you can print, export or share with the shop.',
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
        ['Connect the measure', 'Turn the measure on, tap **Connect** at the top and pick it in Chrome\'s list (it shows as `XIAOJIANG.CC_…`). Chrome asks each time you open the page; that\'s normal.'],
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
        ['Let a tool do the maths', 'Open **Tools** and pick one: add up, difference, area, room volume, wall area, triangle, two- and three-shot heights or circle. The diagram shows where to stand and what to shoot; each reading fills the next shot.'],
        ['Fix a shot', 'Tap any shot to retake it, or type it in the box under the list. **All tools** goes back to the list. Results can be printed straight from the tool.'],
      ],
    },
    {
      key: 'plans',
      tab: 'Plans',
      title: 'Room plans and theatre groundplans',
      steps: [
        ['Start a plan', '**Plans**, then pick the closest shape. The theatre layouts (proscenium, thrust, black box) come with a centre line and a plaster line. Or use **Draw your own shape**, or **Trace a picture of a plan**: tap round the corners on a photo or screenshot of a flat drawing.'],
        ['Measure round the room', 'The blue wall is waiting. Shoot along it corner to corner and press the button: the length goes on, the plan fits itself, and the next wall turns blue. Tap any wall to do it out of order. **~** marks a length that is only sketched.'],
        ['Add doors, windows and set pieces', 'Tap a wall, then **Add door**, **Add window** or **Add opening**, and measure each size. **Add to the room** has platforms, stairs, flats, drapes and blocks. Drag them into place, or measure from the centre and plaster lines.'],
        ['Look at it in 3D', '**See it in 3D**: drag to turn the room, or **Walk in** to stand in it at eye height. Hold the arrows to move; you can step up on low platforms and climb stairs.'],
        ['Print to scale', '**Print to scale** picks the largest usual scale that fits the page. Print at 100% and check the bar with a ruler. The lengths print on the next page.'],
        ['Good to know', 'If readings can\'t all be true, the plan says which walls to check. Plans stay on this device; their readings go in History and are shared with the project. The plan is a guide: check critical sizes before you cut.'],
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
        ['Measure on a photo', '**History → Photos → Take or choose a photo**. Drag a line across what you\'re measuring, then press the measure\'s button: the reading fills the line. Tap a line to label, retake, type or delete it. **Save image** or **Print** when done.'],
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
        ['If the measure won\'t connect', 'Make sure it\'s on and not connected to another phone. Under **Settings → Bluetooth log** try **Connect, showing every device**, and copy the log if you need help.'],
      ],
    },
  ],
};
