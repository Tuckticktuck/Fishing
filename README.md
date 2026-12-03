# Tidebound — Fishing Village

Tidebound is a local-first, first-person 3D fishing and market game. It is built with vanilla HTML, CSS, JavaScript, and a small custom WebGL renderer. There is no package manager, build step, account, backend, remote 3D engine, or external game asset dependency.

## Play locally

Open `index.html` in a current browser with WebGL enabled. For the most reliable local testing, serve the folder with any static file server (for example, `python -m http.server 8000`) and open `http://localhost:8000`.

## Publish with GitHub Pages

1. Open the repository's **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Select **main** and **/(root)**, then save.
4. GitHub Pages will provide the published game URL after deployment.

## Current playable build

- First-person 3D village with a lake, shoreline, fishing dock, market, equipment shed, paths, rocks, and trees.
- Keyboard movement (WASD), mouse-look, sprint, jump, crouch, and interaction prompts.
- Touch joystick, drag-to-look, and mobile action controls.
- Cast, wait for a bite, hook, and reel in short bursts while managing line tension.
- Catch data includes species, rarity, size, weight, length, special colour variants, and sale value.
- Fish market with immediate single-fish sales and a bulk-list option.
- Fishing equipment and market upgrades that affect catch control, line recovery, bite timing, and sale value.
- Fish journal, species discoveries, personal records, XP, levels, and achievements.
- Day/night cycle, changing weather, rain/storm atmosphere, and procedural ambient audio with a mute toggle.
- Automatic local saving plus a JSON save export in the menu.
- Graphics-quality option for lower-powered devices.

## Controls

| Action | Keyboard / mouse | Touch |
|---|---|---|
| Move | WASD / arrow keys | Left joystick |
| Look | Mouse (click the world to capture) | Drag the world |
| Sprint | Shift | Hold **Run** |
| Jump | Space | **Jump** |
| Crouch | Ctrl | Hold **Crouch** |
| Interact | E | **Use** |
| Fishing | Use the on-screen fishing action | Tap the fishing action |

## Saving

Progress is stored in this browser using `localStorage`. It is offline and device-local; it does not automatically sync between devices. Use **Menu → Export** to save a backup JSON file. Clearing browser site data will remove the local save unless you exported a backup.

## Development scope

This commit establishes the playable starting village and core loop. The selected long-term design includes additional freshwater and saltwater regions, boats, larger business facilities, and more fish species; those are not represented as unlocked content in this first playable milestone yet.

## Graphics compatibility
Tidebound renders its village with WebGL when the browser produces visible scene pixels. The startup check detects a blank or lost WebGL surface and switches to a software perspective renderer that draws the same 3D village mesh with Canvas 2D. A vector landscape remains visible while the renderer starts, so the game never intentionally presents an empty world behind its controls. The software renderer is capped for mobile performance.
