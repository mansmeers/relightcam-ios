import SwiftUI
import CoreMIDI
import UniformTypeIdentifiers

/// Values the capture screen and its settings share, kept between sessions in UserDefaults.
enum CaptureSettings {
    static let domeModeKey = "dome.mode"
    static let intervalKey = "capture.interval"
    static let startDelayKey = "capture.startDelay"

    /// manual mode: time between photos (0 = one photo per tap of the shutter)
    static let intervals: [(String, Double)] = [("One photo per tap", 0), ("1 s", 1), ("2 s", 2), ("3 s", 3), ("5 s", 5)]
    static let defaultInterval = 2.0
    /// start timer: seconds of countdown before the first photo of a run
    static let startDelays = [5, 10, 15, 20]
    static let defaultStartDelay = 5

    static func validStartDelay(_ s: Int) -> Int { startDelays.contains(s) ? s : defaultStartDelay }
}

/// Capture settings, opened with the button left of the shutter: the mode (the UA light dome, with all its
/// options, or Manual with a time between photos) and the start timer. Usable without a dome connected.
struct CaptureSettingsView: View {
    @Bindable var dome: DomeMIDI
    @Environment(\.dismiss) private var dismiss
    @AppStorage(CaptureSettings.domeModeKey) private var domeMode = false
    @AppStorage(CaptureSettings.intervalKey) private var interval = CaptureSettings.defaultInterval
    @AppStorage(CaptureSettings.startDelayKey) private var startDelay = CaptureSettings.defaultStartDelay
    @State private var importingLights = false
    @State private var lightsError: String?

    /// light time steps: 10 ms up to 100 ms, then 50 ms up to 2 s, never below DomeMIDI.minSettleMS
    static let lightSteps = (Array(stride(from: 0, through: 100, by: 10)) + Array(stride(from: 150, through: 2000, by: 50)))
        .filter { $0 >= DomeMIDI.minSettleMS }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Mode", selection: $domeMode) {
                        Text("UA dome").tag(true)
                        Text("Manual").tag(false)
                    }
                    .pickerStyle(.segmented)
                } header: {
                    Text("Mode")
                } footer: {
                    Text(domeMode
                         ? "The dome lights each LED in turn and the app takes one photo per LED."
                         : "Move a hand-held light between photos, with a shiny sphere in view.")
                }

                if domeMode {
                    domeSections
                } else {
                    Section {
                        Picker("Time between photos", selection: $interval) {
                            ForEach(CaptureSettings.intervals, id: \.1) { Text($0.0).tag($0.1) }
                        }
                    } header: {
                        Text("Manual")
                    } footer: {
                        Text("With a time set, the red button takes a photo every so often until you stop it. With one photo per tap, the white button takes one photo each time.")
                    }
                }

                Section {
                    Picker("Start timer", selection: $startDelay) {
                        ForEach(CaptureSettings.startDelays, id: \.self) { Text("\($0) s").tag($0) }
                    }
                    .pickerStyle(.segmented)
                } header: {
                    Text("Start timer")
                } footer: {
                    Text("After you press the red button the app counts down this long before the first photo, for example to lay a cloth over the dome. Focus and exposure are locked when you press, before the countdown. Press the button again to cancel.")
                }
            }
            .navigationTitle("Capture settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .onAppear {
                dome.refresh()
                startDelay = CaptureSettings.validStartDelay(startDelay)
                if dome.settleMS < DomeMIDI.minSettleMS { dome.settleMS = DomeMIDI.minSettleMS }
            }
            .onChange(of: dome.previewOn) { if domeMode { dome.showPreview() } }
            .onChange(of: dome.previewLED) { if domeMode { dome.showPreview() } }
            .onChange(of: dome.velocity) { if domeMode { dome.showPreview() } }
            .onChange(of: dome.ledCount) {
                if dome.previewLED >= dome.ledCount { dome.previewLED = dome.ledCount - 1 }
            }
            .fileImporter(isPresented: $importingLights, allowedContentTypes: [.item]) { result in
                switch result {
                case .success(let url):
                    do { try dome.importLights(from: url) } catch { lightsError = error.localizedDescription }
                case .failure(let e):
                    lightsError = e.localizedDescription
                }
            }
            .alert("Can't use this file", isPresented: Binding(get: { lightsError != nil }, set: { if !$0 { lightsError = nil } })) {
                Button("OK", role: .cancel) {}
            } message: { Text(lightsError ?? "") }
        }
    }

    /// The light dome's settings (unchanged from the former dome sheet).
    @ViewBuilder private var domeSections: some View {
        Section {
            if dome.outputs.isEmpty {
                Label("No light dome connected", systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.secondary)
            }
            if let name = dome.outputs.first?.name, dome.outputs.count == 1, dome.selectedOutput == nil {
                Label(name, systemImage: "checkmark.circle.fill").foregroundStyle(.green)
            }
            // only needed with more than one dome-like device (or a choice made earlier)
            if dome.outputs.count > 1 || dome.selectedOutput != nil {
                Picker("Send to", selection: $dome.selectedOutput) {
                    Text("All devices").tag(MIDIUniqueID?.none)
                    ForEach(dome.outputs) { Text($0.name).tag(MIDIUniqueID?.some($0.id)) }
                }
            }
        } header: {
            Text("Dome controller")
        } footer: {
            Text("Connect the dome's Arduino to the iPhone with a USB cable (USB-C, or Lightning with Apple's USB 3 Camera Adapter). It appears here by itself.")
        }

        Section {
            if let l = dome.lights {
                HStack(spacing: 14) {
                    DirectionsPlot(directions: l.directions).frame(width: 84, height: 84)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(l.name).font(.headline).lineLimit(2)
                        Text("\(l.count) LEDs\(dome.lightsAreCustom ? "" : " (default)")").font(.caption).foregroundStyle(.secondary)
                    }
                }
                Toggle("Give photos these directions", isOn: $dome.useLights)
                if dome.ledCount != l.count {
                    Button {
                        dome.ledCount = min(l.count, DomeMIDI.maxLEDs)
                    } label: {
                        Label("The file has \(l.count) LEDs, the dome is set to \(dome.ledCount). Use \(l.count)", systemImage: "exclamationmark.triangle")
                    }
                }
            } else {
                Text("No light positions").foregroundStyle(.secondary)
            }
            Button { importingLights = true } label: { Label("Import an .lp file", systemImage: "doc.badge.plus") }
            if dome.lightsAreCustom {
                Button { dome.useDefaultLights() } label: {
                    Label("Use the default (\(DomeMIDI.defaultLightsName))", systemImage: "arrow.uturn.backward")
                }
            }
        } header: {
            Text("Light positions")
        } footer: {
            Text("A relight .lp file: line 1 of the list is LED 1, line 2 is LED 2, and so on. With it, each dome photo gets its LED's light direction, so the sphere isn't needed. The x and y axes must match how the phone sits on the dome (x to the right of the photo, y to its top).")
        }

        Section {
            Stepper("LEDs: \(dome.ledCount)", value: $dome.ledCount, in: 1...DomeMIDI.maxLEDs)
            VStack(alignment: .leading) {
                Text("Brightness: \(Int((Double(dome.velocity) / 127 * 100).rounded())) %")
                Slider(value: Binding(get: { Double(dome.velocity) }, set: { dome.velocity = Int($0) }), in: 1...127)
            }
            Stepper {
                Text("Light before each photo: \(dome.settleMS) ms")
            } onIncrement: {
                if let v = Self.lightSteps.first(where: { $0 > dome.settleMS }) { dome.settleMS = v }
            } onDecrement: {
                if let v = Self.lightSteps.last(where: { $0 < dome.settleMS }) { dome.settleMS = v }
            }
        } header: {
            Text("LEDs")
        } footer: {
            Text("Each LED is lit this long before its photo, then the app saves the first camera frame exposed entirely under it and turns the LED off. Longer is steadier; shorter is faster. The minimum is \(DomeMIDI.minSettleMS) ms.")
        }

        Section {
            Toggle("Light an LED while framing", isOn: $dome.previewOn)
            Stepper("Framing LED: \(dome.previewLED + 1)", value: $dome.previewLED, in: 0...max(0, dome.ledCount - 1))
                .disabled(!dome.previewOn)
        } footer: {
            Text("Set focus and exposure with this LED on, then tap Lock.")
        }
    }
}

/// Light directions seen from above (x right, y up), like the project's light plot. `highlight` marks one LED.
struct DirectionsPlot: View {
    let directions: [[Double]]
    var highlight: Int?

    var body: some View {
        Canvas { ctx, size in
            let r = min(size.width, size.height) / 2 - 4
            let c = CGPoint(x: size.width / 2, y: size.height / 2)
            for f in [1.0, cos(Double.pi / 6), cos(Double.pi / 3)] {
                let rr = r * f
                ctx.stroke(Path(ellipseIn: CGRect(x: c.x - rr, y: c.y - rr, width: 2 * rr, height: 2 * rr)),
                           with: .color(.secondary.opacity(f == 1 ? 0.8 : 0.35)), lineWidth: 1)
            }
            for (i, d) in directions.enumerated() where d.count == 3 {
                let p = CGPoint(x: c.x + d[0] * r, y: c.y - d[1] * r)
                let big = i == highlight
                let s: CGFloat = big ? 9 : 5
                ctx.fill(Path(ellipseIn: CGRect(x: p.x - s / 2, y: p.y - s / 2, width: s, height: s)),
                         with: .color(big ? .yellow : .orange))
            }
        }
        .accessibilityLabel("\(directions.count) light positions seen from above")
    }
}
