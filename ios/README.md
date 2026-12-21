# relightCam (iOS)

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24351636.svg)](https://doi.org/10.5281/zenodo.24351636)

This folder is part of a fork of [cnr-isti-vclab/relight](https://github.com/cnr-isti-vclab/relight).
Run the commands below from this `ios/` folder.

An iPhone app that captures and processes RTIs (relightable images) on the phone, then lets you explore
them in 2D, on a simulated 3D cloth, and in AR. The capture-to-RTI part reimplements the pipeline of
[relight](https://github.com/cnr-isti-vclab/relight) (CNR-ISTI Visual Computing Lab) in Swift. relight
itself is a Qt desktop/CLI toolkit and has no iOS app. The 3D cloth viewer is aimed at historical
textiles and samples.

<p align="center">
<img src="docs/relightcam-demo.gif" width="280" alt="relightCam: demo capture, lights, RTI, 2D viewer, 3D cloth viewer and live AR">
</p>

The GIF shows the built-in demo capture (a synthetic silk lampas) going through light detection and the RTI
build, the 2D viewer, the 3D cloth viewer (dress form, settings, cutout, a 1770s form, a board under an
orbiting raking light) and, at the end, live AR recorded on an iPhone 13 Pro.

<p>
<img src="docs/project.png" width="200" alt="Project screen">
<img src="docs/sphere.png" width="200" alt="Sphere and light detection">
<img src="docs/cloth.png" width="200" alt="3D cloth viewer: silk on a dress form">
<img src="docs/ar.png" width="200" alt="Live AR with the cloth simulation">
</p>

## Workflow

1. **Capture.** Put the iPhone on a tripod with a shiny black sphere next to the object, and move a hand-held
   light between shots (focus, exposure and white balance locked; ≈12 MP frames on an interval timer).
   Pinch to zoom from the ultra wide to several times the telephoto (one lens at a time, digital zoom in
   between); tap to focus, or set the focus by hand with the slider's ◎ mode.
   Or use a [light dome](#light-dome), import photos, or try **Demo capture: silk textile**.
2. **Light directions.** Place a circle on the sphere; the app finds the highlight in every photo.
   Enter the sphere's real diameter to give the RTI its real size.
3. **Build RTI.** PTM or HSH, written in relight's web format.
4. **View**, with two viewers:
   - **Open relightable image**: the classic 2D RTI viewer. Drag, or tilt the phone, to move the light.
   - **Open in 3D cloth viewer**: the same RTI draped on a simulated cloth (below).
5. **Export.** An RTI zip with relight's OpenLIME web viewer; photos plus a `.lp` file for RelightLab; or a
   `.usdz` of the current drape.
6. **Import photos with a dome's light positions.** Photos taken in another dome or with another camera:
   Import menu › *Import from Files* and select the photos together with the dome's `.lp` file. Or open a
   project (also one imported from Photos) and use *Use a dome's light positions (.lp)* under Light
   directions, with your own `.lp` or the built-in UAntwerpen dome. The `.lp` lines are matched to the photos
   by file name (case and extension ignored); when the names don't match and the counts are equal, line 1
   is photo 1 (photos sorted by file name), and so on. A copy of the file is kept as `lights.lp` in the
   project. No sphere is needed.
7. **Import an RTI.** Import menu › *Import an RTI*: a zip or folder in relight's web format (`info.json`
   + `plane_N` images), such as relightCam's own RTI export or relight-cli with `-b ptm -p 18` or
   `-b hsh -p 27` (rgb). It becomes a project without photos that opens in both viewers and can be
   shared again; the cutout (`mask.png`) and the real size (`pixelSizeInMM`) come along. RBF and other
   relight types aren't supported yet.

## Light dome

<p align="center">
<img src="docs/relightcam-dome.gif" width="360" alt="The UAntwerpen light dome: a laser-cut frame over a textile, the iPhone on top and the Arduino beside it; after one tap the LEDs light one after another">
</p>

The current UAntwerpen dome: a laser-cut frame with 24 RGBW LEDs over a textile, an Arduino UNO R4 WiFi
beside it and the iPhone on top, wired by USB. One tap on the red button and relightCam lights each LED
in turn and takes one photo per LED.

A light dome replaces the hand-held light with fixed LEDs that switch on one at a time, so a capture is
faster and easier to repeat. relightCam drives the dome itself over **CoreMIDI**: choose **UA dome** in the
capture settings (button left of the red button), and after the start timer the red button lights each LED in turn (MIDI note *n* = LED *n*) and
takes one photo per LED, using the first camera frame exposed entirely under that LED. The dome's
controller is an Arduino wired to the iPhone as a USB MIDI device. Each photo records its LED number and gets that
LED's direction from the dome's light positions (a relight `.lp`; the current 24-LED dome is built in,
another can be imported), so no sphere is needed.

The protocol, the capture timing and an example sketch for an Arduino UNO R4 WiFi with an RGBW NeoPixel
strip are in [docs/dome-midi.md](docs/dome-midi.md).

### Open-source dome (in development)

The University of Antwerp is developing an open-source light dome that you can build yourself, with
laser-cut parts, an Arduino and affordable electronics. The laser-cutting files, the electronics and the
Arduino code will be published in this repository.

## Pipeline

| Step | relight equivalent | File |
|---|---|---|
| Capture: locked focus/exposure/WB, full-res frames, interval timer | RelightLab image set | `Capture/` |
| Max-composite + sphere circle | `SpherePicking` | `Views/SphereView.swift` |
| Highlight → light direction (threshold sweep, shrinking-window centroid, 2× reflection angle) | `Sphere::findHighlight`, `Sphere::computeDirections` (orthographic) | `Core/LightDetection.swift` |
| PTM (6) / HSH (9) per-channel least squares, streamed photo by photo | `RtiBuilder` with `-b ptm` / `-b hsh`, colorspace rgb | `Core/RTIBuilder.swift`, `Core/RTIBasis.swift` |
| Photometric-stereo normal map | relight-normals (simplified, Lambertian LSQ) | `Core/RTIBuilder.swift` |
| Output `info.json` (+ `pixelSizeInMM`) and `plane_N.jpg` | relight web format | `Core/RTIBuilder.swift` |
| 2D viewer: drag or tilt; RTI / specular / shaded / normals | relight.js / OpenLIME shader | `Viewer/RTIMetalView.swift` |
| Export: RTI zip with OpenLIME `index.html`, photos + `.lp` | | `Core/Exporter.swift` |

Projects live in `Documents/Projects/<name>/`, which shows up in the Files app.

## 3D cloth viewer

The RTI stores how each point of the fabric responds to light *relative to the flat fabric*. The cloth
viewer evaluates it per fragment with the light expressed in that fragment's own frame on the deformed
cloth (rotated for the grain, mirrored for mirrored tiles), so folds light up the way the captured fabric
did. Design note: [docs/cloth-viewer.md](docs/cloth-viewer.md).

- **Supports:** a rigid **board** (mounted samples), a **dress form**, or **free** cloth hanging from pins.
- **Dress forms:** modern, 1770s stays + panniers, 1860s corset + crinoline, 1880s bustle, 1920s straight.
  The forms are generated from cross-sections.
- **Fabric:** silk, linen, wool and tapestry presets. **Grain angle**: 45° drapes on the bias.
  **Tiling** (repeat or mirror-repeat a marked pattern region) for a full length of fabric. Small samples
  (under 50 cm) open with tiling on, repeating the largest region that avoids the calibration sphere; the
  board always shows the sample itself at real size.
- **Tools:** *Move* (drag the cloth, long-press to pin, tap a pin to remove it), *Pin* (drop a point onto
  the form to pin it there), *Smooth* (press the cloth onto the form by hand).
- **Light:** a draggable dome. *Lamp* is fixed in the room, *Headlamp* follows the view, and *Orbit*
  circles the textile as a raking light. **Tilt**: *Room* (lamp and gravity stay in the room, so the cloth
  swings) or *Walk around*.
- **Look:** sheen for silk and metal threads (a half-vector approximation), the reverse side from a second
  project, a warp grainline, and RTI / specular / shaded / normals modes.
- **Outline and repeat** (scissors): the viewer uses the photo in one of two ways, and this editor covers
  both. *Outline* is the shape of the piece (automatic detection with Vision, sphere removal, Add/Erase
  brushes). It's used whenever the sample is shown once: on the board, or with tiling off. *Repeat* is the
  rectangle that's tiled when tiling is on. The editor says which of the two the current view uses and can
  switch tiling. It opens in a lower panel with the cloth still running above it: a new repeat shows on the
  cloth while you drag, and outline edits show when you lift your finger.
- **Live AR:** the same simulation and RTI shading over the camera image, anchored on a real floor or
  table, with shadows on the real floor. Drag, pin and smooth all work in AR, gravity is real, and
  *Headlamp* lights the textile from the phone itself: walk around it to relight it.
- **Share 3D model:** a `.usdz` of the current drape (base colour = RTI lit from above, normal map from
  photometric stereo) for AR Quick Look on any Apple device.

### Simulation

Small-step XPBD (Macklin et al. 2019) on a regular grid. Points are 1–1.5 cm apart on a 1 m panel; the
dress-form scene has about 6,400 points.

- Nearly inextensible along warp and weft, compliant along the bias.
- Long-range attachments to the pins (Kim et al. 2012), so pinned cloth doesn't sag.
- Pins glide to their targets instead of teleporting.
- Coulomb friction scaled by the contact push.
- Cloth-on-cloth collisions through a spatial hash.
- Bending is constrained as discrete curvature at three scales (spans of 1, 3 and 9 points), with
  rigidity from the **Peirce cantilever bending length** (1.2 cm silk, 3 cm linen, 2.5 cm wool, 7 cm
  tapestry). An overhang of twice the bending length droops to within 3.5° of the textile-standard 41.5°.

On an iPhone 13 Pro the dress-form scene runs at 60 fps (simulation ≈12 ms per frame), also in AR. The
simulation runs on its own thread, so the controls and sheets stay responsive; the 3D view pauses while a
sheet is open.

The viewer is a visual study, not a prediction: the drape uses fabric presets, and views at an angle are
approximated from a capture taken from straight above.

## Build and install

```bash
tools/install.sh               # build Release, wait for a connected iPhone, install and launch
tools/install.sh "My iPhone"   # a specific device
```

Requires Xcode 26+, iOS 17+. To build under your own account, change `DEVELOPMENT_TEAM` and
`PRODUCT_BUNDLE_IDENTIFIER` in `RelightCam.xcodeproj/project.pbxproj` (or in Xcode › Signing & Capabilities).
For a new phone: connect it by cable, turn on Developer Mode (Settings › Privacy & Security), then run the
script. It pairs the phone and registers it with your team (`-allowProvisioningDeviceRegistration`).
Wireless installs need a network that lets devices see each other (many university networks don't);
the iPhone's Personal Hotspot works.

## TestFlight

The project is set up for App Store Connect: export-compliance answer in `Config/Info.plist`
(`ITSAppUsesNonExemptEncryption` = NO, the app uses no encryption of its own), a privacy manifest
(`RelightCam/PrivacyInfo.xcprivacy`: no tracking, no data collected), a 1024 px opaque icon, and
automatic (cloud-managed) distribution signing.

```bash
tools/testflight.sh            # archive + signed .ipa in build/export (nothing is uploaded)
tools/testflight.sh --upload   # archive + upload to App Store Connect
```

Every run gets a new build number (`yyMMddHHmm`). Before the first upload, create the app in
[App Store Connect](https://appstoreconnect.apple.com) (*Apps › + › New App*, iOS, bundle ID
`be.uantwerpen.jverlinden.relightcam`). That needs the App Manager or Admin role in the team. After
Apple has processed a build (10–30 minutes), add testers under *TestFlight*. Internal testers (team
members) can install right away; external testers need a short Beta App Review first.

## Tests

```bash
mkdir -p /tmp/rc && cp tools/pipeline_test.swift /tmp/rc/main.swift
swiftc -O RelightCam/Core/*.swift RelightCam/Cloth/*.swift /tmp/rc/main.swift -o /tmp/rc/test && /tmp/rc/test /tmp/rc/out

mkdir -p /tmp/ct && cp tools/cloth_test.swift /tmp/ct/main.swift
swiftc -O RelightCam/Core/*.swift RelightCam/Cloth/*.swift /tmp/ct/main.swift -o /tmp/ct/test && /tmp/ct/test

mkdir -p /tmp/ri && cp tools/rti_import_test.swift /tmp/ri/main.swift
swiftc -O RelightCam/Core/*.swift RelightCam/Cloth/*.swift /tmp/ri/main.swift -o /tmp/ri/test && /tmp/ri/test /tmp/ri/out

mkdir -p /tmp/dt && cp tools/dome_test.swift /tmp/dt/main.swift
swiftc RelightCam/Capture/DomeMIDI.swift RelightCam/Core/LightPositions.swift /tmp/dt/main.swift -o /tmp/dt/test && /tmp/dt/test

mkdir -p /tmp/lm && cp tools/lp_match_test.swift /tmp/lm/main.swift
swiftc RelightCam/Core/LightPositions.swift RelightCam/Core/LightFileMatch.swift /tmp/lm/main.swift -o /tmp/lm/test && /tmp/lm/test
```

- `pipeline_test` renders a synthetic capture (embossed tablet plus a mirror sphere, 34 known lights),
  then checks light detection (median error 0.04°) and PTM/HSH reproduction (RMSE 5.0 / 3.8 out of 255).
  The exported folders were also checked in relight's OpenLIME viewer.
- `cloth_test` checks stretch, penetration, rest state and timing for every support, material and dress
  form, plus the Peirce calibration.
- `rti_import_test` exports a PTM and an HSH RTI with the app's Share RTI code and imports them again
  (every file byte for byte), plus zips from ditto/Finder and Info-ZIP, a folder, and refused files (RBF,
  no RTI, a missing plane, not a zip, a path leaving the folder).
- `dome_test` runs the light dome sequence (55 LEDs) against a virtual MIDI device: one photo per LED,
  on → photo → off, never two LEDs lit, all off at the end and after a cancel. It also reads the
  default .lp (24 LEDs) and checks .lp parsing (line ends, comments, errors) and importing a custom file.

Simulator test hooks (launch arguments):
- RTI import (Debug builds): `-import-rti <zip or folder>` imports it as the menu does (a relative path is
  taken inside the app's Documents folder, so files copied to a phone with `devicectl device copy to
  --domain-type appDataContainer` can be used; `../tmp/…` reaches the app's tmp folder) and prints
  `[import]` and `[rti]` lines.
- Pipeline and screens: `-autorun` / `-autorun-textile` (demo → detect → HSH build), `-open-viewer`,
  `-open-sphere`, `-open-capture`, `-open-cloth`, `-scroll-view`.
- How it works and credits: `-open-help`, `-scroll-help`, `-open-credits`, `-open-license`.
- 2D viewer: `-light x,y`, `-mode n`, `-animate-light`.
- Cloth viewer: `-cloth-support board|dressForm|free`, `-cloth-form …`, `-cloth-material …`,
  `-cloth-grain deg`, `-cloth-light lamp|headlamp|orbit`, `-cloth-mode n`, `-cloth-open-settings`,
  `-cloth-open-mask`, `-cloth-ar`, `-cloth-export-test`, `-log-stats`.
- Light dome (Debug builds): `-dome-virtual` adds a "Simulated dome" MIDI output that logs every message;
  `-dome-autostart` starts a Dome run in the capture screen after 4 s.
- Zoom and focus (Debug builds, capture screen): `-zoom 2.5,0.9,1s` sets these zooms 2 s apart (a trailing
  `s` = lens preset) and logs lens and zoom factor; `-focus 0.3` then sets the lens position by hand.
- Outline and repeat editor (with `-cloth-open-mask`): `-mask-test-stroke` paints a timed 60-point stroke
  and removes the sphere (prints the timings); `-mask-test-region u0,v0,du,dv` sets the repeat rectangle.

## Limits

- Light directions use relight's orthographic sphere model (no lens/perspective correction).
- Only PTM/HSH in rgb colorspace; relight's default RBF+PCA (best quality) isn't ported yet. For that,
  export the photos + `.lp` and process them in RelightLab.
- Planes are written as JPEG quality 1.0, because ImageIO only disables chroma subsampling at maximum quality.
- The cloth viewer's angled views and sheen are approximations, and the automatic cutout needs a real
  device (Vision foreground masks don't run in the simulator).
- iOS 17 or later, so an iPhone XS/XR (2018), SE (2nd generation) or newer. The camera uses the lenses the
  phone has; single-lens phones zoom digitally only. Building large HSH fits has not been tried on 3 GB phones;
  lower the resolution if a build stops.
- The dome needs a cable: USB-C iPhones (15 and later) take the Arduino on a plain USB-C cable; Lightning
  iPhones need Apple's Lightning to USB 3 Camera Adapter with a charger in it (not yet tested).
- iPhone and iPad only: the App Store doesn't offer relightCam on Macs or Apple Vision Pro, which have no back camera
  to capture with.

## How to cite

Verlinden, J., Verheule, T., Meers, M., Røe, M., Grootjans, A., & de Klein, A. (2026). *relightCam:
on-device RTI capture, processing and cloth visualisation for iPhone* (Version 1.1). Zenodo.
https://doi.org/10.5281/zenodo.24351636

That DOI always points to the latest version; version 1.1 itself is
[10.5281/zenodo.24351637](https://doi.org/10.5281/zenodo.24351637). GitHub's "Cite this repository"
button gives the same reference from [`../CITATION.cff`](../CITATION.cff).

## License

GPL-3.0 (see [`../LICENSE-GPL-3.0`](../LICENSE-GPL-3.0)). The app's *How it works › Credits and licenses*
page lists the components, their licenses and the methods, and includes the full GPL text. relightCam is an independent port and isn't affiliated
with CNR-ISTI. It follows the algorithms and formats of [relight](https://github.com/cnr-isti-vclab/relight)
(core LGPL-3.0, GPL-3.0 components) and bundles the [OpenLIME](https://github.com/cnr-isti-vclab/openlime)
viewer (GPL-3.0, CNR-ISTI Visual Computing Lab and CRS4) in `RelightCam/WebViewer/`.
