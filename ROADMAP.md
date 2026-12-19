# Pool Coach roadmap

Status as of Dec 16, 2026. Each phase ships as a testable slice on GitHub Pages.

| # | Phase | Status |
|---|---|---|
| 1 | Core loop: table setup, shot recommendation, shot logging, stats, glasses glance view | **Done** (slice 1) |
| 2 | **AR shot overlay on Meta Ray-Ban Display (glasses camera via getUserMedia)** | **Active** |
| 3 | Session recording with the iPhone camera (full racks, shot clips tied to logged shots) | **Done** (first slice) |
| 4 | Post-session miss analysis + adaptive drills from your miss patterns | **Done** (first slice) |
| 5 | Live phone <-> glasses sync (relay) and polish of the glasses glance view | Next |
| 6 | **Table tuning: start-of-session no-English rail shots bias the night's rail rebounds** | **Done** (first slice, Dec 19, 2026) |

## Phase 2: AR shot overlay (active)

Goal: look at the real table through the glasses and see, drawn over the camera picture on the 600x600 display,
(a) where the object ball goes for the current aim, (b) how it comes off the rail on banks with neutral, left or right English,
(c) the cue ball path and contact point, and the object ball path after contact.

What Meta's docs say (verified Dec 16, 2026, see [docs/GLASSES_SETUP.md](docs/GLASSES_SETUP.md)):
- Display-glasses web apps can call getUserMedia({video: true}): portrait 480x640 at 30 fps by default, 720x1280 and 15/30 fps available.
  Only with a verified developer account + connected test account + Developer Mode, or after the app passes Meta review and is released.
- The display is a 600x600 monocular additive (see-through) panel. A web app can draw the camera video and graphics on it,
  but it cannot register graphics onto the real world: lines are drawn on the *video picture*, not pinned to the table you see through the lens.
  So the honest experience is "picture-in-glasses with overlay", plus an overlay-only mode.
- Meta's docs give no camera latency number; expect a noticeable delay. The overlay is for lining up and previewing, not for timing the stroke.

### Sub-pieces, approach, difficulty

| Piece | Approach | Difficulty | Slice |
|---|---|---|---|
| Camera capture + canvas compositing | getUserMedia, video element, 2D canvas redraw at 15-30 fps, start from a button, stop on hide | Easy | 2a |
| Sample image / video file / phone camera test modes | Same pipeline fed by an image, a video file or the iPhone rear camera | Easy | 2a |
| Table calibration (tap 4 corners) | Homography from table plane (inches) to image pixels (DLT, 4 points) | Easy | 2a |
| Table auto-detect (cloth color) | HSV mask of the cloth hue, largest blob, edge-line fit, corner intersections | Medium; breaks with odd lighting, people in frame, or steep angles | 2a |
| Ball detection | Non-cloth blobs inside the table quad, size-checked against the homography | Medium for "where are balls"; **Hard** for reliable numbers/stripes; clustered balls merge | 2a (basic) |
| Aim input | Fallback: engine picks the best pot. Manual: rotate the aim line with arrows/tap | Easy | 2a |
| Aim from the real cue stick | Line detection (Hough) on the stick near the cue ball, temporal smoothing | **Hard**; stick is thin, moves, often out of frame on a head camera | 2c |
| Physics: ghost ball, contact point, tangent line | Exact geometry | Easy | 2a |
| Physics: curved follow/draw paths | Sliding-to-rolling friction model (parabolic curve), naturally gives the 30-degree rule | Medium (done) | 2a |
| Physics: throw (cut-induced and spin-induced) | Dr. Dave's friction throw model with speed-dependent friction | Medium (done) | 2a |
| Physics: squirt from English | Fixed small deflection away from the English side (shaft-dependent) | Easy; exact value depends on your cue | 2a |
| Physics: rail rebounds with English, speed and compression | Angle in/out with restitution falling with speed, sidespin push along the rail, spin decay per rail | Medium; good enough to preview, not to bank-shot-perfect | 2a |
| Swerve (masse-like curve from elevated cue) | Ignored (level cue assumed) | Hard | later |
| Stable overlay while the head moves | Re-detect table each few frames, smooth homography; IMU assist | **Hard**; head motion is the biggest practical problem | 2b |
| Running on glasses CPU within budget | Downscaled detection (approx. 240px wide) a few times a second, draw every frame | Medium; needs on-device profiling | 2b |
| Meta review + release (no Developer Mode needed) | Privacy policy, ToS, 1024px icon, URL verification tag, capability declarations | Easy work, slow calendar time | 2b |

**Overall: Medium-Hard.** A usable "point the camera, see the shot drawn on the picture" slice is realistic now (2a).
Making it robust in a real pool room while you move your head (2b/2c) is the hard part and needs on-device testing by Spenser.

### Slices
- **2a (this build):** glasses-ar.html: camera/sample/video input, tap or auto calibration, basic ball detection, engine or manual aim,
  overlay of ghost ball, contact point, object ball path, cue ball path (curved), and three bank previews (neutral/left/right English).
- **2b:** on-device tuning on the glasses, homography smoothing, performance budget, review submission.
- **2c:** cue-stick aim detection, ball number recognition, hand-off of detected layouts to the phone app's logger.

### Physics we can ship without the camera
The new physics (throw, curved follow/draw, rail rebound with English) also powers bank/English previews on the 2D table in the phone and glasses views.
This needs no camera and no verification, so it is the fallback if camera access is slow to arrive.

### Fallback if web camera access stalls
Meta Wearables Device Access Toolkit (native Swift/Kotlin companion app) is the alternative path. It needs a Mac or a TestFlight pipeline and is not planned unless the web path is blocked.

## Phase 3: Session recording (first slice shipped Dec 16, 2026)

Shipped: record.html. MediaRecorder on the rear camera (MP4/H.264 on iPhone Safari, WebM elsewhere), cut into one clip per shot with no gap (a new recorder starts before the old one stops). Clips go to IndexedDB with a thumbnail. The shot-event detector (js/session/events.js) runs at about 3 fps on the AR vision code and diffs settled layouts: a ball gone near a pocket is a make, the cue ball gone is a scratch, and a ball gone elsewhere is "uncertain". Each detected shot is prefilled (ball, pocket, before/after layout, actual cue-ball stop) and confirmed with one tap. Manual logging, racks, a timeline with clip replay, and past-session view are included.

Next for phase 3:
- Spin and speed from video (cue-ball track right after contact), and the actual contact for misses (which side the object ball missed: over/undercut auto-labeled).
- Clip export (share sheet) and a storage cap with auto-cleanup.
- Test on a real table: lighting, tripod height, and how often people block the view. Tune the settle timing.

## Phase 4: Analysis + drills (first slice shipped Dec 16, 2026)

Shipped: insights.html. Make % by cut band, distance, corner/side, spin, speed and miss reason, each against the engine's prediction. Predicted-vs-actual table plus a maximum-likelihood skill fit (one tap to apply it to the engine). Cue-ball position error (planned stop vs actual). Top 3 weaknesses in plain language. Drills: a generator that places balls with the engine to match each weakness (cut range, distance, pocket type, spin), with a target zone and a 7/10 goal. Levels 1-5 move up or down from each set of 10. Includes a 10-drill classic library.

Next for phase 4:
- Feed drill results back into the weakness ranking (a weakness you now beat in drills drops down).
- Trend over time (last 7 vs last 30 days).
- Drill layouts sent to the glasses view.

## Phase 6: Table tuning (first slice shipped Dec 19, 2026)

Why: cushions differ from table to table (cloth, humidity, cushion rubber, temperature), so a rail can "play short" (the ball comes off steeper than angle-in = angle-out) or "play long" (it runs farther along the rail). One measured offset for the night makes position play, kicks, safeties and AR bank/rail lines match the table in front of you.

How it works:
1. **Start-of-session calibration.** On the AR page (`glasses-ar.html`), after the 4 corners are set (or any time), tap **Tune rails**. Shoot 3-5 balls with no English into a rail.
2. **Marking each shot.** Either the camera captures it (it follows the cue ball while it moves and, once it settles, finds the rail hit from the tracked path), or tap 3 points: where the cue ball started, where it hit the rail, and where it stopped (or any point on its path after the rail). A camera capture can be rejected with **Redo shot** and re-marked by tapping.
3. **Measuring.** For each shot the incoming direction gives the predicted no-English rebound (angle out = angle in, measured from the rail normal). The actual outgoing direction gives the actual angle. offset = actual - predicted, in degrees: negative = short, positive = long. The canvas draws the predicted rebound (yellow dashed) and the actual rebound (green) with a per-shot and running readout, e.g. "Playing 2.9° short".
4. **Combining shots.** Median first; with 3+ shots, any shot more than 3° from the median is dropped as a bad tap; the rest are averaged; the result is clamped to ±8°.
5. **Saving.** **Save for session** stores the offset, timestamp, shot list and optional table label in localStorage (`poolcoach.tuning.v1`). **Reset** / **Reset tuning** returns to neutral.
6. **Bias everywhere.** The saved offset rotates every rail rebound by that many degrees in the recommendation engine's rail simulation (`js/sim.js` rebound, used for cue-ball position after rails, safeties and kicks) and in the AR physics cushion bounce (`js/ar/physics.js` cushionBounce, used for bank paths and cue-ball rail rebounds). With no tuning (0°) both models are exactly as before.

Where it shows: `glasses-ar.html` (Tune rails button, badge "Rails: ..."), `index.html` (badge with Tune rails link and Reset), `glasses.html` (small "RAILS: ..." label).

Limitations / next:
- One offset for all rails and all speeds. Real cushions vary with speed (faster hits rebound shorter) and per rail; a per-rail or speed-dependent fit could come later.
- Camera auto-capture samples about 3 times a second, so the exact rail contact is estimated from the nearest tracked point; tap-to-adjust is the fallback.
- The tuning is stored per browser. The phone and the glasses do not share localStorage, so until live sync exists the glasses must be tuned on the glasses (or the offset carried some other way).
- Tuning does not expire by itself; reset it when you change tables.
