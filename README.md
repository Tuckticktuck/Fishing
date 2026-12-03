# Tidebound — Fishing Frontier

Tidebound is a single-player, local-first pixel-art open-world fishing RPG. Explore the connected Willowreach world from a top-down third-person perspective, fish the lake, sell your catch, upgrade your tackle, and build your angler career.

## Play

Open `index.html` in a modern browser, or publish the repository with GitHub Pages. The game uses Canvas 2D, vanilla JavaScript, and CSS. It has no build step, account, backend, package manager, or external game-asset dependency.

## Current playable build

- Seamless, scrollable pixel-art world with a lake, forest, meadow, village paths, market, tackle shop, and player cabin.
- Third-person character movement with camera follow, collisions, sprinting, and keyboard or touch controls.
- Shore fishing with casting, bite timing, hook setting, line tension, and active reeling.
- Eight fish species across common, uncommon, rare, epic, and legendary rarities.
- Fish weight, sale value, collection discoveries, personal-best tracking, and catch records.
- Fish market with bulk selling and a working coin economy.
- Tackle shop with rod, line, and lure upgrades.
- Angler XP, levels, journal, basket, cabin statistics, and save export.
- Automatic local saving with no server or account required.
- Responsive interface for desktop, Chromebook, and mobile browsers.

## Controls

| Action | Keyboard | Touch |
|---|---|---|
| Move | WASD / arrow keys | Left joystick |
| Sprint | Shift | — |
| Cast / set hook | Space / F | Fish button |
| Interact with nearby building | E | E button |
| Open fish journal | J | Journal button |
| Open fish basket | I | Bag button |
| Menu | Menu button | Menu button |

## Saving

Progress is stored in this browser using `localStorage`. It is offline and device-local; it does not automatically sync between devices. Use **Cabin → Export JSON** to download a backup. Clearing browser site data removes the local save unless you exported a backup.

## Current scope

The first focused open-world milestone includes one connected region and the complete core loop: explore, fish, collect, sell, earn XP, and upgrade equipment. Additional regions, boats, expanded business management, and more fish can be added after this foundation is tested.
