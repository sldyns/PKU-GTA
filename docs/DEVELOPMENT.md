# Developing PKU-GTA

The game has its own controls, character animation, HUD, sound, map and Pages site. PKU-3D supplies the campus geometry, materials, terrain, roads and walking surfaces. The game repository owns the shared character originals. Both projects verify the character assets when the campus snapshot changes.

## Work with a standalone checkout

A plain checkout contains the assets and prebuilt JavaScript needed to play. Build with `python3 scripts/campus.py build`, then serve `dist/` with `python3 -m http.server 4173 --bind 127.0.0.1 --directory dist`. For the release entry points and controls, see the [English](../README.md) or [Chinese](../README.zh-CN.md) player guide.

Run `npm test` for the Node and Python suites. Run `python3 scripts/campus.py verify` to verify the imported files and shared actor provenance. Install the locked Node development dependencies with `npm ci` when regenerating assets or rebuilding the bundled JavaScript.

## Update the shared campus

The [campus lockfile](../campus/campus.lock.json) records the upstream repository, version, scene hash, entry scripts and SHA-256 of each imported file. The imported commit records the checkout at the time of the build. The file hashes also account for local edits in that checkout.

1. Keep the PKU-3D and PKU-GTA checkouts alongside each other as `pku/` and `pku-gta/`. A normal upstream campus build can update the paired game. In the game checkout, `npm run build` detects that layout and compares the upstream distribution with the game snapshot. For another layout, pass the upstream checkout explicitly with `python3 scripts/campus.py build /path/to/PKU-3D` after building PKU-3D.
2. Install the game development dependencies before importing changed geometry so the simplified scenery can be regenerated. The importer stages and checks the campus files before replacing the snapshot. The adapter splits the shared renderer from the upstream viewer entry and checks the expected boundary when doing so.
3. Run `npm run verify:campus` to verify the snapshot and, for paired checkouts, compare it with the upstream build. Review the lockfile and asset changes together. Try the West Gate and Alumni Bridge on a bike, turn the camera beside Weiming Lake, then take off and parachute from the east lawn.

The v0.2.0 game snapshot uses PKU-3D 2.1.0. Its road and paving meshes are clipped at junctions. The flight and parachute cameras adapt their depth range to the terrain, roofs and vehicle, reducing flicker when looking down from altitude. See the [game release](https://github.com/sldyns/PKU-GTA/releases/tag/v0.2.0) and the [corresponding campus release](https://github.com/sldyns/PKU-3D/releases/tag/v2.1.0).

## Scene loading and rendering

The West Gate start streams a compact packet of original meshes and walking data, including tree instances beyond the gate. Moving inland starts the full-campus download in the background. Distant buildings initially use outlines derived from the same campus data. The game replaces them with their full models as the scene becomes available. Pedestrians and scenery detail load after startup. The surroundings outside the campus load when boarding the helicopter.

Close surfaces retain their source geometry and materials. Distant buildings can share draws, and supported meshes use distance tiers selected by projected error. Opaque campus surfaces can occlude other draws. At the lake, the renderer captures reflection colour and depth and reprojects them for the current camera. The campus renderer manages the GPU frame queue. Clear mode uses a fixed high-resolution target. Dynamic mode adjusts it to measured frame time. Both use 4× multisample antialiasing where the hardware supports it. The separate distant-detail control selects the game optimizations or the original campus detail.

## Characters, vehicles and surrounding scenery

- The student and campus pedestrians use textured, rigged Rocketbox characters. Walking and running use separate motion clips. Bicycle poses constrain the hands and feet to the handlebar and pedals. Pedestrians follow campus paths. On the sports fields, match simulations supply movement, hand targets and jumps for players and referees. The game renders character detail tiers in the main view and its reflections.
- The road bike and EC135 have three model tiers. The helicopter uses an arcade flight model and approximate building collisions. Exiting in flight opens the canopy and sends the empty helicopter back to its lawn. The parachute simulates steering and braking.
- The terrain beyond the campus uses a pinned OpenFreeMap / OpenMapTiles snapshot derived from OpenStreetMap. The 25 source tiles and the generated geometry live in [art/surroundings](../art/surroundings/). Building heights use tile attributes where present and approximate massing elsewhere. The campus defines the play boundary.

| To rebuild | Entry point |
| --- | --- |
| Bundled JavaScript runtime dependencies | `node scripts/vendor.mjs` |
| Character meshes, face texture and clothing | [scripts/prepare-player.py](../scripts/prepare-player.py) with the pinned Avatar Studio source models |
| Running animation from the included Rocketbox FBX | `node scripts/sprint.mjs` |
| EC135 detail tiers from the bundled FlightGear model and livery | `node scripts/ec135.mjs` |
| Wing-shaped parachute | `node scripts/flight-models.mjs` |
| Pedestrian detail indices | `node scripts/crowd-lod.mjs` |
| Horizon geometry from the checked-in tiles | `node scripts/surroundings.mjs` |

The game code lives in [game/](../game/) and the distributable artwork in [art/](../art/). The EC135 model has its own [GPL license](../art/actors/source/ec135/LICENSE). See the [asset credits](https://sldyns.github.io/PKU-GTA/CREDITS.html) and [campus data license](../campus/DATA_LICENSE.md) for attribution and terms across the project.

## GitHub Pages

The [Pages workflow](../.github/workflows/pages.yml) tests pushes to `main`, builds the game and publishes `dist/` at the [independent game site](https://sldyns.github.io/PKU-GTA/). Runtime assets use relative paths. The README gallery lives in `docs/media/` in the repository and is served by GitHub separately from the playable build.
