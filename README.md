# Pool Coach

A web app that tells you **which ball to shoot, which pocket, what English and what speed**, so you get the best odds of running the table. You log makes and misses with one tap. It works in iPhone Safari, installs to the home screen like an app, and has a big, glanceable view for **Meta Ray-Ban Display** glasses.

- **Phone app:** https://smorganmax.github.io/pool-coach/
- **Glasses view:** https://smorganmax.github.io/pool-coach/glasses.html
- **AR overlay (phase 2, in progress):** https://smorganmax.github.io/pool-coach/glasses-ar.html

Plans and setup: [ROADMAP.md](ROADMAP.md) | [Glasses camera setup checklist](docs/GLASSES_SETUP.md)

> Slice 1: the core loop (table setup, shot recommendation and shot logging). Camera session recording, post-session miss analysis and drills come in later slices. The code has hooks ready for them (see below).

## What it does

1. **Set up the table.** You get a top-down 9-ft table (2:1, 6 pockets). Pick 8-Ball (open, solids or stripes), 9-Ball or 10-Ball. Tap a ball in the tray, then tap the table to place it. Drag balls to move them, or drag one off the table to remove it. You can also start from **Random layout**.
2. **Get the shot.** For every legal ball and every pocket, the engine works out:
   - the ghost-ball position, cut angle and distances
   - whether the cue-to-ghost and object-to-pocket lines are blocked (ball radius included)
   - the pocket's acceptance window for the approach angle (corner pockets vs side pockets)
   - the make %. This comes from how much aim error the shot can absorb, compared with the typical error at your level

   Then it simulates cue-ball options: stun, follow or draw, at soft, medium or firm speed, with left, no or right English. It uses the tangent line, the 30-degree rule (Dr. Dave's rolling-ball deflection), draw that fades with distance, and rail rebounds that bend with English. It scores each option by **make % x how good your next shot is** from where the cue ball stops. It averages over short, normal and long speed errors, so it favors big position zones. It also checks for scratches and kisses.

   You get: the ball, the pocket, the aim line and ghost ball, the cue-tip spot (the red dot on the cue-ball face), the speed, where the cue ball should end up, a plain-language reason, up to 4 alternatives and a full **run-out plan** with its odds. When the odds are low, it suggests a **safety** or a **one-rail kick**.
3. **Log it.** Tap **Make** or **Miss**. For a miss, pick overcut, undercut, position error, kick/wrong ball or scratch. The cut angle, distances, spin and speed fill in from the diagram. A make removes the ball and moves the cue ball to the predicted spot. Drag it if it really stopped somewhere else. **Undo** is always there.
4. **Stats** show your make % overall, by cut angle, by distance and by spin, along with your miss reasons. They also show what a player at your level would be expected to make on those same shots. Use **Export JSON** / **Import JSON** to back up or move your data. Sessions are stored on the phone (localStorage).
5. **Send to glasses** creates a link (and an install QR code the glasses can scan) that holds the whole layout. On the glasses page, **MAKE** pockets the ball, moves the cue ball and shows the next shot, so one link walks you through the rack.

## Add it to your iPhone home screen

1. Open https://smorganmax.github.io/pool-coach/ in **Safari**.
2. Tap **Share** (the square with the arrow), then **Add to Home Screen**, then **Add**.
3. Launch it from the new **Pool Coach** icon. It opens full screen and works offline after the first load.

## Add it to Meta Ray-Ban Display glasses

1. On your phone, open the **Meta AI** app.
2. Go to **Device settings > Apps > Manage > Add a shortcut**.
3. Enter the HTTPS URL of the glasses page: https://smorganmax.github.io/pool-coach/glasses.html. To load a specific table, use the link from **Send to glasses > Copy link** in the phone app instead.
4. Open it on the glasses. Swipe on the touchpad or Neural Band to move between the big buttons, and pinch or tap to press one. Arrow keys and Enter also work.

The phone and the glasses don't share storage, so **the link is the bridge**. The layout lives in the part of the URL after the **#**. Without a layout, the glasses page has a **DEMO RACK** button.

## Test it in a desktop browser

- Open the phone URL in Chrome or Safari. Use responsive mode at 390x844 to mimic an iPhone.
- Open the glasses URL in a window sized to **600x600** (or responsive mode at 600x600). Use the arrow keys and Enter to try the glasses navigation.
- To run it locally: `node tools/serve.mjs 8080` then go to http://localhost:8080/

## AR shot overlay (phase 2, first slice)

https://smorganmax.github.io/pool-coach/glasses-ar.html shows a camera picture with the shot drawn on top: the cue ball line, the ghost ball and contact point (red dot), the object ball path, the cue ball path after contact (curved for follow and draw), and the object ball's path with **left (pink), no (yellow) and right (blue) English**.

- **Camera** uses the phone's rear camera in iPhone Safari, or the glasses camera once verified Developer Mode is on (see [docs/GLASSES_SETUP.md](docs/GLASSES_SETUP.md)). **Sample** loads a synthetic table photo. **File** opens a photo or video of your table.
- The table is found from the cloth color automatically. If it's off, tap **Calibrate** and then tap the 4 corner pockets: top-left, top-right, bottom-right, bottom-left (as you see them).
- **Aim: Auto** uses the coach's best pick, with throw and squirt compensated. Tap the table, or use the arrow buttons, to aim by hand. **Spin**, **Eng** (English) and **Speed** change the physics. **View** cycles between picture + lines, lines only, and hiding the button bar.
- Physics: sliding to rolling friction (curved follow and draw, the 30-degree rule), Dr. Dave's throw model (cut- and spin-induced), squirt, and cushion rebounds with English and speed-dependent compression (js/ar/physics.js).

## Developer notes

```
npm test          # unit tests: geometry, physics, rules, engine, codec, stats (node --test, no deps)
npm i && npm run smoke   # headless Chrome smoke test at 390x844 and 600x600, screenshots to /workspace/pool-coach-shots
npm run smoke:ar         # AR page: sample image, tap calibration, manual aim, fake getUserMedia camera; screenshots to /workspace/pool-coach-shots/ar
```

There is no build step. It's plain ES modules.

| File | What it does |
|---|---|
| js/geometry.js | table, pockets, ghost ball, cut angle, blockers, pocket windows, make-% model |
| js/sim.js | rolling path with cushions, English rebound, pockets, first ball contact |
| js/engine.js | option search, scoring with next-shot lookahead, safety, kick, run-out plan, reason text |
| js/rules.js | legal balls for 8/9/10-ball, game ball, group assignment |
| js/stats.js | make % buckets and miss reasons |
| js/codec.js | compact layout encoding in the URL hash (phone to glasses) |
| js/app.js, js/draw.js, js/store.js | phone UI, SVG drawing, localStorage |
| js/glasses.js, css/glasses.css | 600x600 glasses view |
| js/hooks.js | event bus (shot:logged, session:started, layout:changed) for the next slices |

**Hooks for the next slices:** sessions have a reserved `media` field for camera recordings. Every logged shot stores the layout, the recommended option, its predicted make % and the result, which is what the miss analysis and drill generator will read. `hooks.on('shot:logged', ...)` lets a recorder tag video timestamps.

## Known limitations (slice 1)

- The physics is a fast 2D approximation, not a full simulator. Paths are straight lines with no curve on follow or draw, throw only shows up as an aiming note, squirt and swerve aren't modeled, and combos, banks and caroms aren't searched as pots.
- Make % is a model calibrated to "intermediate" accuracy. Change **Level** to match your game. Your logged stats show how it compares with your real results.
- Sending to the glasses means opening a new link after a miss or a layout change. There's no live sync yet. Shots logged on the glasses stay on the glasses.
- The ball positions you enter are your own estimates.
- AR overlay: lines are drawn on the camera picture, not pinned onto the real table seen through the lens. Ball numbers are guessed from color and are often wrong. The green 6/14 can blend into green cloth, touching balls merge into one, and positions can be off by about an inch. The aim comes from the coach's pick or from manual input; the real cue stick isn't detected yet.
