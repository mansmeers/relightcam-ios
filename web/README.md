# relightCam for Android and Windows (web app)

The same workflow as the iPhone app in [`../ios`](../ios), as an installable web app (PWA) that runs in
Chrome or Edge. No app store and no build step: the folder is served as static files.

| | Android (Chrome) | Windows (Chrome / Edge) |
|---|---|---|
| Capture with the light dome over USB MIDI | ✓ (USB-C, phone as USB host) | – (photos are uploaded) |
| Upload photos of a dome capture | ✓ | ✓ |
| Light positions: built-in 24-LED UAntwerpen dome, or a custom `.lp` | ✓ | ✓ |
| Build PTM (6) / HSH (9) RTI + photometric-stereo normal map | ✓ | ✓ |
| 2D viewer: drag the light; RTI / specular / shaded / normals | ✓ | ✓ |
| Export: RTI zip (relight web format + OpenLIME viewer), photos + `.lp` (RelightLab) | ✓ | ✓ |

Not ported (yet) from the iPhone app: light detection from a shiny sphere (hand-held light), the 3D cloth
viewer, live AR, saved projects (a reload clears the session), RTI import and the demo capture.

## Use

1. Open the app's https address in Chrome (Android) or Chrome/Edge (Windows); *Install app* /
   *Add to Home screen* makes it a normal app icon that also works offline.
2. **Android, dome capture:** connect the dome's Arduino with a USB-C cable, then *Capture* ›
   *Start camera* › frame the textile with the framing LED › *Lock* › *Connect dome* › **● Capture**.
   The app lights LED *n* (MIDI note *n*, channel 1), waits the light time, waits for a frame whose
   exposure started after that, keeps it, and turns the LED off: the protocol of
   [`../ios/docs/dome-midi.md`](../ios/docs/dome-midi.md).
3. **Windows (or any computer):** *Photos…* › pick the photos of one dome capture. Photos are matched to
   the `.lp` by file name (`foto_01.jpg` …), otherwise in name order. *Light positions (.lp)…* replaces the
   built-in dome; *Use the built-in 24-LED dome* switches back. The choice is remembered.
4. **Build RTI**, then drag in the viewer; **Download RTI** gives a zip that opens in OpenLIME (serve the
   folder) and imports into relightCam on iPhone.

### Camera locking (Android)

Focus, exposure and white balance are locked through the browser's camera constraints
(`focusMode`, `exposureMode`, `whiteBalanceMode` = `manual`). The app reports per control whether it
locked. Support depends on the phone and Chrome version, so check the report on each phone before a
real capture: an unlocked exposure makes the photos differ in brightness and spoils the fit. Photos are
taken from the camera's video stream (up to 4K on most phones), not as 12 MP stills as on iPhone.

## Develop

```bash
cd web && python3 -m http.server 8000   # http://localhost:8000 (Web MIDI and the camera need https or localhost)
node --test web/test/core.test.mjs       # core tests: .lp parser, PTM/HSH fit, normals, zip (from the repo root)
```

Open `http://localhost:8000/?capture` on a computer to show the Capture tab for testing.

| File | Port of |
|---|---|
| `lib/lp.js` | `Core/LightPositions.swift` |
| `lib/basis.js` | `Core/RTIBasis.swift` |
| `lib/builder.js` | `Core/RTIBuilder.swift` (streaming least squares, 8-bit quantisation, normals) |
| `lib/midi.js` | `Capture/DomeMIDI.swift` (Web MIDI instead of CoreMIDI) |
| `lib/camera.js` | `Capture/CameraController.swift` (getUserMedia + constraints) |
| `lib/viewer.js` | `Viewer/RTIMetalView.swift` (WebGL2 instead of Metal) |

`.github/workflows/web-pages.yml` runs the tests and publishes this folder with GitHub Pages on every push
to `relightcam` that touches `web/`.
