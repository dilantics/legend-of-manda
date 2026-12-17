# Legend of Manda

A roguelike pixel side-scroller prototype: a tall girl with brown hair feeds hungry wild animals to befriend them, fighting with animal friends as weapons. Five stacked platforms, each playing a note; 47 animal weapons, 45 passive items, 5 active items, synergies, rarity, animal and item chests with a slot machine, a shop every third stage, ammo, 8 biomes and a 12-theme chiptune soundtrack.

Play: https://YOUR-USERNAME.github.io/legend-of-manda/

## Files

- `index.html`: the whole game in one file (no build step, no dependencies).
- `tests/game.test.mjs`: headless tests that play through every animal, item, active, stage reward, the shop, the swap screen, game over and every music theme.
- `.github/workflows/deploy.yml`: on every push to `main`, runs the tests and, only if they pass, deploys `index.html` to GitHub Pages.

## Run the tests locally

Needs Node 22 or newer.

```
npm test
```

## Controls

Keyboard: W/S or Up/Down hop between platforms, A/D or Left/Right move, Q/E or 1-0 swap animal, Tab opens the animal bag, Space or F uses the active item, P pauses, Esc opens the volume menu, M mutes, N toggles music.

Phone (held sideways): tap the top or bottom half to hop, drag sideways to move; in the top bar tap the hearts to pause, the box next to them for the active item, the animal name for the bag, the speaker for the volume menu.

## Online leaderboard (Supabase)

The game uses Supabase if it finds `supabase-config.js` next to `index.html`; without that file, scores stay on each device.

If you set up the table before endless runs existed, run `supabase/add-endless.sql` once in the Supabase SQL Editor so the ENDLESS board is accepted.

1. In your Supabase project, open **SQL Editor → New query**, paste all of `supabase/setup.sql`, and click **Run**.
2. Copy `supabase-config.example.js` to `supabase-config.js` and fill in your **Project URL** and **anon public** key (Project Settings → API). Never put the database password or the `service_role` key in it.
3. Commit and push. Updated zips from Claude never include `supabase-config.js`, so yours is never overwritten.
