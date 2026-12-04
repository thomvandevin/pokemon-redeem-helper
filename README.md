# pokemon-redeem-helper

A userscript for the Pokémon TCG Live code page, [redeem.tcg.pokemon.com](https://redeem.tcg.pokemon.com). It submits every code you scan with the page's camera and presses Redeem each time 10 codes are in the table, so you can go through a stack of code cards without tapping Submit or Redeem yourself.

![The helper's panel while scanning, while redeeming a batch, and after a batch is redeemed](docs/panel.png)

It isn't made by or affiliated with The Pokémon Company or Nintendo.

## Install

On iPhone or iPad, use the [Userscripts](https://apps.apple.com/us/app/userscripts/id1463298887) app for Safari:

1. Install Userscripts, then turn on its extension in Safari's extension settings (Settings > Apps > Safari > Extensions on iOS 18 and later) and allow it on redeem.tcg.pokemon.com.
2. Open the install link in Safari: [pokemon-redeem-helper.user.js](https://raw.githubusercontent.com/thomvandevin/pokemon-redeem-helper/main/dist/pokemon-redeem-helper.user.js)
3. Open the Userscripts extension from Safari's address bar and tap Install.

On a computer, install Tampermonkey or Violentmonkey and open the same link. The extension asks you to confirm the install.

The script has update URLs, so your userscript manager picks up new versions from this repository when it checks for updates.

## Use

Sign in on redeem.tcg.pokemon.com and start the page's camera scanner. A panel appears under Submit Code. Your first tap on the page (starting the camera counts) lets the helper play sounds and keep the screen from locking.

Scan cards one at a time. A short high beep means the code was added. The camera outline is green while you can scan, orange while a batch is being redeemed and red when the helper has stopped.

When 10 codes are in the table, the helper presses Redeem. Keep the next card in front of the camera while the bar sweeps: a code scanned during the redeem waits in the code box and goes into the next batch. A two-note chime means the batch is done.

If the site lists a code as already redeemed, the helper removes that row from the table, plays a low beep and doesn't count it toward the 10. Put that card aside. Codes redeemed through the helper are remembered on the device, so scanning one again is caught without asking the site.

For a last batch of fewer than 10, press the page's own Redeem button. The helper follows that redeem too.

## When it stops

The helper stops and waits for you to tap Resume when reCAPTCHA refuses a code check or a redeem, or when the page shows a reCAPTCHA check. It doesn't retry anything and doesn't try to get around reCAPTCHA. A code that was refused isn't used up: it stays in the box, and it goes in when you tap Resume. Give it a minute or solve the check first. If reCAPTCHA keeps refusing, submit codes by hand for a while.

It also stops when a redeem leaves codes in the table, and when a rejected code can't be removed from the table. The panel says which one it is.

Pause stops it at any time. Scanned codes then stay in the box until you tap Resume.

## Development

You need Node.js 22 or later.

```sh
npm install
npm run build      # writes dist/pokemon-redeem-helper.user.js and dist/pokemon-redeem-helper.meta.js
npm test           # builds, then runs the helper against a mock of the redeem page
npm run typecheck
```

The source is TypeScript in `src/`. `site.ts` reads the redeem page, `helper.ts` decides what to submit, remove or redeem on each tick, and `view.ts` turns that state into what the panel says. `panel.ts` draws the panel in a Shadow DOM so its styles and the page's styles stay apart, and `feedback.ts` handles the sounds and the screen wake lock.

The panel uses [HeroUI](https://heroui.com)'s CSS-only package `@heroui/styles` (no React), compiled with Tailwind CSS 4 in `scripts/build.mjs`. The redeem page sets its root font size to 10px, so the build converts rem units to px.

`dist/` is committed because the install and update links point to it. To release, bump `version` in `package.json`, run `npm run build` and commit the source and `dist/` together.

## License

MIT, see [LICENSE](LICENSE). The built userscript includes compiled CSS from HeroUI (Apache-2.0) and Tailwind CSS (MIT); their license texts are at the end of `dist/pokemon-redeem-helper.user.js`.
