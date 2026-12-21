import SwiftUI

struct ShareItem: Identifiable {
    let url: URL
    var id: URL { url }
}

struct ShareSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

struct ProjectView: View {
    @Bindable var project: Project
    @State private var basis: RTIBasis = .hsh
    @State private var maxSide = 1536
    @State private var building = false
    @State private var buildProgress = 0.0
    @State private var buildStatus = ""
    @State private var errorText: String?
    @State private var share: ShareItem?
    @State private var exporting = false
    @State private var showCapture = false
    @State private var renaming = false
    @State private var newName = ""
    @State private var showViewer = false
    @State private var showSphere = false
    @State private var showCloth = false
    @State private var importingLights = false
    @State private var confirmDeleteProject = false
    @Environment(ProjectStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var lightsNote: String?

    var body: some View {
        ScrollViewReader { proxy in
        List {
            if project.isImportedRTI {
                Section {
                    HStack(spacing: 14) {
                        FrameThumb(url: project.thumbnailURL).frame(width: 84, height: 64)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Imported RTI").font(.headline)
                            if let r = project.meta.rti {
                                Text(verbatim: "\(r.basis.rawValue.uppercased()) · \(r.width)×\(r.height)").font(.caption).foregroundStyle(.secondary)
                            }
                            Text(project.meta.created.formatted(date: .abbreviated, time: .shortened)).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                } footer: {
                    Text("A relight web-format RTI without its photos: it can be viewed, draped and shared, but not rebuilt.")
                }
            } else {
                Section {
                    HStack(spacing: 14) {
                        FrameThumb(url: project.frameURLs.first).frame(width: 84, height: 64)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("\(project.meta.frames.count) photos").font(.headline)
                            if project.meta.frameWidth > 0 {
                                Text(verbatim: "\(project.meta.frameWidth)×\(project.meta.frameHeight)").font(.caption).foregroundStyle(.secondary)
                            }
                            Text(project.meta.created.formatted(date: .abbreviated, time: .shortened)).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    NavigationLink { FramesView(project: project) } label: { Label("Photos", systemImage: "photo.stack") }
                        .disabled(project.meta.frames.isEmpty)
                    Button { showCapture = true } label: { Label("Add photos with the camera", systemImage: "camera") }
                }

                Section {
                    if project.lightsAreCurrent {
                        HStack(spacing: 14) {
                            LightPlot(project: project).frame(width: 96, height: 96)
                            VStack(alignment: .leading, spacing: 4) {
                                Text("\(project.usableIndices.count) of \(project.meta.frames.count) usable").font(.headline)
                                if let from = project.meta.lightsFrom {
                                    Text("From the light positions in \(from): each dot is one light seen from above. No sphere needed.")
                                        .font(.caption).foregroundStyle(.secondary)
                                } else {
                                    Text("Each dot is one light position seen from above. Good coverage = dots all around, at several heights.")
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                    Button { showSphere = true } label: {
                        Label(project.meta.lightsFrom != nil ? "Use the sphere instead"
                              : project.lightsAreCurrent ? "Adjust sphere & re-detect" : "Mark sphere & detect lights",
                              systemImage: "circle.dashed")
                    }
                    .disabled(project.meta.frames.isEmpty)
                    Menu {
                        Button { importingLights = true } label: { Label("From an .lp file…", systemImage: "doc.badge.plus") }
                        Button { applyLights(Self.uaDomeLights, text: nil) } label: {
                            Label(DomeMIDI.defaultLightsName, systemImage: "light.recessed")
                        }
                        .disabled(Self.uaDomeLights == nil)
                    } label: {
                        Label(project.meta.lightsFrom != nil ? "Use other light positions (.lp)" : "Use a dome's light positions (.lp)",
                              systemImage: "light.recessed")
                    }
                    .disabled(project.meta.frames.isEmpty)
                } header: { Text("1 · Light directions") } footer: {
                    Text(lightsNote ?? "Photos taken in a dome, also with another camera: load the dome's .lp file instead of marking a sphere. Lines are matched to photos by file name, or else line 1 = photo 1, line 2 = photo 2, and so on.")
                }

                Section {
                    Picker("Basis", selection: $basis) {
                        ForEach(RTIBasis.allCases) { Text($0.title).tag($0) }
                    }
                    Picker("Resolution", selection: $maxSide) {
                        Text("1024 px").tag(1024)
                        Text("1536 px").tag(1536)
                        Text("2048 px").tag(2048)
                    }
                    if building {
                        VStack(alignment: .leading) {
                            ProgressView(value: buildProgress)
                            Text(buildStatus).font(.caption).foregroundStyle(.secondary)
                        }
                    } else {
                        Button { Task { await build() } } label: { Label(project.hasRTI ? "Rebuild RTI" : "Build RTI", systemImage: "cube.transparent") }
                            .disabled(project.usableIndices.count < basis.nCoeffs + 2)
                    }
                } header: { Text("2 · Build RTI") } footer: {
                    Text("HSH handles shinier materials; PTM is the classic format. Both use relight's math and open in relight's OpenLIME viewer.")
                }
            }

            Section {
                Button { showViewer = true } label: { Label("Open relightable image", systemImage: "light.max") }
                    .disabled(!project.hasRTI)
                Button { showCloth = true } label: { Label("Open in 3D cloth viewer", systemImage: ClothSupport.dressSymbol) }
                    .disabled(!project.hasRTI)
                if let r = project.meta.rti, !project.isImportedRTI {
                    Text(verbatim: "\(r.basis.rawValue.uppercased()) · \(r.width)×\(r.height) · \(r.lightsUsed) lights · built in \(String(format: "%.1f", r.seconds)) s")
                        .font(.caption).foregroundStyle(.secondary)
                }
            } header: { Text(project.isImportedRTI ? "View" : "3 · View") }
            .id("view")

            Section {
                Button { export { try Exporter.exportRTI(project) } } label: {
                    Label("Share RTI (relight format + web viewer)", systemImage: "square.and.arrow.up")
                }
                .disabled(!project.hasRTI || exporting)
                if !project.isImportedRTI {
                    Button { export { try Exporter.exportCapture(project) } } label: {
                        Label("Share photos + .lp file for RelightLab", systemImage: "square.and.arrow.up.on.square")
                    }
                    .disabled(project.meta.frames.isEmpty || exporting)
                }
                if exporting { ProgressView() }
            } header: { Text("Export") } footer: {
                Text("Projects are also in the Files app under On My iPhone › relightCam › Projects.")
            }

            Section {
                Button(role: .destructive) { confirmDeleteProject = true } label: {
                    Label("Delete this capture", systemImage: "trash")
                }
            } footer: {
                Text("To delete only some photos, open Photos and tap Select.")
            }
        }
        .onAppear {
            // recording hook: show the View section
            if ProcessInfo.processInfo.arguments.contains("-scroll-view") {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { withAnimation { proxy.scrollTo("view", anchor: .center) } }
            }
        }
        }
        .navigationTitle(project.meta.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Rename") { newName = project.meta.name; renaming = true }
            }
        }
        .alert("Rename", isPresented: $renaming) {
            TextField("Name", text: $newName)
            Button("Save") {
                let n = newName.trimmingCharacters(in: .whitespaces)
                if !n.isEmpty { project.meta.name = n; project.save() }
            }
            Button("Cancel", role: .cancel) {}
        }
        .alert("Something went wrong", isPresented: Binding(get: { errorText != nil }, set: { if !$0 { errorText = nil } })) {
            Button("OK", role: .cancel) {}
        } message: { Text(errorText ?? "") }
        .sheet(item: $share) { ShareSheet(url: $0.url) }
        .confirmationDialog("Delete “\(project.meta.name)”?", isPresented: $confirmDeleteProject, titleVisibility: .visible) {
            Button("Delete capture", role: .destructive) {
                dismiss()
                store.delete(project)
            }
        } message: {
            Text("All \(project.meta.frames.count) photos, their light directions and the RTI are removed from this iPhone. This can't be undone.")
        }
        .fileImporter(isPresented: $importingLights, allowedContentTypes: [.item]) { result in
            switch result {
            case .success(let url): loadLightFile(url)
            case .failure(let e): errorText = e.localizedDescription
            }
        }
        .fullScreenCover(isPresented: $showCapture) { CaptureView(project: project) }
        .navigationDestination(isPresented: $showViewer) { ViewerView(project: project) }
        .navigationDestination(isPresented: $showSphere) { SphereView(project: project) }
        .navigationDestination(isPresented: $showCloth) { ClothViewerView(project: project) }
        .onAppear {
            if let b = project.meta.rti?.basis { basis = b }
            let args = ProcessInfo.processInfo.arguments
            if args.contains("-open-viewer") && project.hasRTI { showViewer = true }
            if args.contains("-open-sphere") { showSphere = true }
            if args.contains("-open-capture") { showCapture = true }
            if args.contains("-open-cloth") && project.hasRTI { showCloth = true }
        }
    }

    private func export(_ work: @escaping () throws -> URL) {
        exporting = true
        Task.detached(priority: .userInitiated) {
            do {
                let url = try work()
                await MainActor.run { exporting = false; share = ShareItem(url: url) }
            } catch {
                await MainActor.run { exporting = false; errorText = error.localizedDescription }
            }
        }
    }

    /// The bundled UAntwerpen dome (the same file the dome capture uses by default).
    static let uaDomeLights: LightPositions? = {
        guard let url = Bundle.main.url(forResource: "DomeDefault.lp", withExtension: "txt"),
              let text = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        return try? LightPositions.parse(text, name: DomeMIDI.defaultLightsName)
    }()

    private func loadLightFile(_ url: URL) {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        do {
            let data = try Data(contentsOf: url)
            guard let text = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .isoLatin1) else {
                throw LightPositions.ParseError.empty
            }
            applyLights(try LightPositions.parse(text, name: url.lastPathComponent), text: text)
        } catch {
            errorText = error.localizedDescription
        }
    }

    private func applyLights(_ lights: LightPositions?, text: String?) {
        guard let lights else { return }
        do {
            let r = try project.applyLightFile(lights, text: text)
            let n = project.meta.frames.count
            let how = r.method == .names ? "matched by file name" : "line n = photo n"
            lightsNote = r.matched == n
                ? "\(lights.name): all \(n) photos got a light direction (\(how))."
                : "\(lights.name): \(r.matched) of \(n) photos got a light direction (\(how)). The others are left out of the RTI."
        } catch {
            errorText = error.localizedDescription
        }
    }

    private func build() async {
        let idx = project.usableIndices
        guard let hs = project.meta.highlights else { return }
        let frames = idx.map { project.frameURLs[$0] }
        let lights = idx.map { hs[$0].dir }
        let b = basis, side = maxSide, out = project.rtiDir
        // keep the cloth viewer's cutout across rebuilds (the builder recreates rti/)
        let savedMask = try? Data(contentsOf: out.appendingPathComponent("mask.png"))
        let pixelSize: (Int) -> Double? = { [project] w in project.rtiPixelSizeMM(rtiWidth: w) }
        building = true
        buildProgress = 0
        buildStatus = "Starting…"
        do {
            let r = try await Task.detached(priority: .userInitiated) {
                try RTIBuilder.build(frames: frames, lights: lights, basis: b, maxSide: side, output: out, pixelSizeMM: pixelSize) { p, s in
                    Task { @MainActor in buildProgress = p; buildStatus = s }
                }
            }.value
            project.meta.rti = RTIMeta(basis: b, width: r.width, height: r.height, lightsUsed: r.lightsUsed, date: Date(), seconds: r.seconds)
            project.save()
            if let savedMask { try? savedMask.write(to: out.appendingPathComponent("mask.png")) }
            else if project.meta.source == "demo-textile" { DemoMask.write(for: project) }
        } catch {
            errorText = error.localizedDescription
        }
        building = false
    }
}

/// Async thumbnail loader with a small shared cache.
struct FrameThumb: View {
    let url: URL?
    var maxPixel = 240
    @State private var image: UIImage?
    private static let cache = NSCache<NSURL, UIImage>()

    /// Drops cached thumbnails (deleted photos: a later photo may get the same file name).
    static func forget(_ urls: [URL]) {
        for u in urls { cache.removeObject(forKey: u as NSURL) }
    }

    var body: some View {
        ZStack {
            Color.secondary.opacity(0.15)
            if let image { Image(uiImage: image).resizable().scaledToFill() }
        }
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .task(id: url) {
            guard let url else { return }
            if let c = Self.cache.object(forKey: url as NSURL) { image = c; return }
            let px = maxPixel
            let img: UIImage? = await Task.detached(priority: .utility) {
                ImageUtils.load(url, maxPixel: px).map { UIImage(cgImage: $0) }
            }.value
            if let img { Self.cache.setObject(img, forKey: url as NSURL); image = img }
        }
    }
}

struct FramesView: View {
    @Bindable var project: Project
    @State private var selecting = false
    @State private var selected: Set<Int> = []
    @State private var confirmDelete = false
    private let columns = [GridItem(.adaptive(minimum: 100), spacing: 6)]

    struct CaptureRun: Identifiable {
        let id: Int
        /// indices of its photos in the project, in order
        let photos: [Int]
    }

    /// capture runs in this project, in order
    private var runs: [CaptureRun] {
        guard let r = project.meta.runs else { return [] }
        var by: [Int: [Int]] = [:]
        for (i, f) in project.meta.frames.enumerated() { if let n = r[f] { by[n, default: []].append(i) } }
        return by.keys.sorted().map { CaptureRun(id: $0, photos: by[$0]!) }
    }

    var body: some View {
        ScrollView {
            if selecting {
                Text("Tap photos to select them, or pick a whole capture run with Select. Deleting removes the photos from the iPhone.")
                    .font(.footnote).foregroundStyle(.secondary).padding(.horizontal).padding(.top, 8)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else if project.lightsAreCurrent {
                Text("Tap a photo to exclude it from the RTI (e.g. a blurred shot or a wrong highlight).")
                    .font(.footnote).foregroundStyle(.secondary).padding(.horizontal).padding(.top, 8)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            LazyVGrid(columns: columns, spacing: 6) {
                ForEach(project.meta.frames.indices, id: \.self) { i in
                    let h = project.lightsAreCurrent ? project.meta.highlights?[i] : nil
                    let excluded = project.meta.excluded.contains(i)
                    let isSelected = selected.contains(i)
                    ZStack(alignment: .bottomLeading) {
                        FrameThumb(url: project.frameURLs[i]).aspectRatio(4 / 3, contentMode: .fit)
                            .opacity(excluded && !selecting ? 0.35 : 1)
                        HStack(spacing: 4) {
                            Text("\(i + 1)").font(.caption2.bold().monospacedDigit())
                            if let h {
                                Image(systemName: excluded ? "xmark.circle.fill" : (h.valid ? "checkmark.circle.fill" : "exclamationmark.triangle.fill"))
                                    .foregroundStyle(excluded ? .gray : (h.valid ? .green : .orange))
                                    .font(.caption2)
                            }
                        }
                        .padding(4).background(.black.opacity(0.55), in: RoundedRectangle(cornerRadius: 4)).foregroundStyle(.white).padding(4)
                    }
                    .overlay(alignment: .topTrailing) {
                        if selecting {
                            Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                                .font(.title3).foregroundStyle(isSelected ? Color.accentColor : .white)
                                .background(Circle().fill(.black.opacity(0.35)))
                                .padding(4)
                        }
                    }
                    .overlay {
                        if isSelected { RoundedRectangle(cornerRadius: 6).stroke(Color.accentColor, lineWidth: 3) }
                    }
                    .onTapGesture {
                        if selecting {
                            if isSelected { selected.remove(i) } else { selected.insert(i) }
                            return
                        }
                        guard project.lightsAreCurrent else { return }
                        if let k = project.meta.excluded.firstIndex(of: i) { project.meta.excluded.remove(at: k) } else { project.meta.excluded.append(i) }
                        project.save()
                    }
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                }
            }
            .padding(6)
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button(selecting ? "Cancel" : "Select") {
                    selecting.toggle()
                    selected = []
                }
                .disabled(project.meta.frames.isEmpty)
            }
            if selecting {
                ToolbarItemGroup(placement: .bottomBar) {
                    Menu("Select") {
                        Button("All photos") { selected = Set(project.meta.frames.indices) }
                        if runs.count > 1 || (runs.count == 1 && runs[0].photos.count < project.meta.frames.count) {
                            ForEach(Array(runs.enumerated()), id: \.element.id) { k, r in
                                Button("Capture \(k + 1): photos \(r.photos.first! + 1)–\(r.photos.last! + 1) (\(r.photos.count))") {
                                    selected = Set(r.photos)
                                }
                            }
                        }
                        if !selected.isEmpty { Button("None") { selected = [] } }
                    }
                    Spacer()
                    Button(role: .destructive) { confirmDelete = true } label: {
                        Label(selected.isEmpty ? "Delete" : "Delete \(selected.count)", systemImage: "trash")
                            .labelStyle(.titleAndIcon)
                    }
                    .tint(.red)
                    .disabled(selected.isEmpty)
                }
            }
        }
        .confirmationDialog(
            selected.count == project.meta.frames.count
                ? "Delete all \(selected.count) photos?" : "Delete \(selected.count) photo\(selected.count == 1 ? "" : "s")?",
            isPresented: $confirmDelete, titleVisibility: .visible
        ) {
            Button("Delete \(selected.count) photo\(selected.count == 1 ? "" : "s")", role: .destructive) {
                FrameThumb.forget(project.deleteFrames(at: selected))
                selected = []
                selecting = false
            }
        } message: {
            Text("The photos are removed from this iPhone, with their light directions. This can't be undone. An RTI built earlier stays until you rebuild it.")
        }
        .navigationTitle("Photos")
        .navigationBarTitleDisplayMode(.inline)
    }
}
