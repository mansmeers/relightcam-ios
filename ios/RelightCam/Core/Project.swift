import Foundation
import Observation

struct RTIMeta: Codable, Equatable {
    var basis: RTIBasis
    var width: Int
    var height: Int
    var lightsUsed: Int
    var date: Date
    var seconds: Double
}

struct ProjectMeta: Codable {
    var name: String
    var created: Date
    var source: String = "camera"
    var frames: [String] = []
    var frameWidth: Int = 0
    var frameHeight: Int = 0
    var sphere: SphereCircle?
    var highlights: [Highlight]?
    var excluded: [Int] = []
    var compositeCount: Int?
    var rti: RTIMeta?
    /// real diameter of the reflective sphere: gives the RTI its real size (mm per pixel)
    var sphereDiameterMM: Double?
    /// 3D cloth viewer settings, so a sample opens the same way next time
    var cloth: ClothSettings?
    /// light dome captures: the LED (0-based, = MIDI note) that lit each frame, by file name
    var leds: [String: Int]?
    /// name of the dome light file the light directions came from (nil when they came from the sphere)
    var lightsFrom: String?
    /// imported RTI: real size, mm per pixel (from its info.json)
    var pixelSizeMM: Double?
    /// photos imported from Files: the file name each photo had before import, by its name in the project
    var originalNames: [String: String]?
    /// capture run of each photo, by its name (1, 2, …: one press of the red button, or one visit to the
    /// camera for single shots), so a run started by mistake can be deleted as a whole
    var runs: [String: Int]?
}

/// One capture session = one folder in Documents/Projects (visible in the Files app).
@Observable
final class Project: Identifiable, Hashable {
    let url: URL
    var meta: ProjectMeta
    var id: URL { url }

    init(url: URL, meta: ProjectMeta) {
        self.url = url
        self.meta = meta
    }

    static func == (a: Project, b: Project) -> Bool { a.url == b.url }
    func hash(into h: inout Hasher) { h.combine(url) }

    var framesDir: URL { url.appendingPathComponent("frames", isDirectory: true) }
    var rtiDir: URL { url.appendingPathComponent("rti", isDirectory: true) }
    var compositeURL: URL { url.appendingPathComponent("composite.jpg") }
    var frameURLs: [URL] { meta.frames.map { framesDir.appendingPathComponent($0) } }

    var hasRTI: Bool {
        meta.rti != nil && FileManager.default.fileExists(atPath: rtiDir.appendingPathComponent("info.json").path)
    }

    /// Frames with a detected highlight that the user did not exclude.
    var usableIndices: [Int] {
        guard let hs = meta.highlights, hs.count == meta.frames.count else { return [] }
        let ex = Set(meta.excluded)
        return hs.indices.filter { hs[$0].valid && !ex.contains($0) }
    }

    /// an RTI imported from a relight web-format zip or folder (no photos)
    var isImportedRTI: Bool { meta.source == "rti-import" }

    /// first photo, or for an imported RTI its first plane (the constant term, which looks like the plain image)
    var thumbnailURL: URL? {
        if let f = frameURLs.first { return f }
        return ["jpg", "png"].map { rtiDir.appendingPathComponent("plane_0.\($0)") }
            .first { FileManager.default.fileExists(atPath: $0.path) }
    }

    var lightsAreCurrent: Bool {
        meta.highlights?.count == meta.frames.count && (meta.sphere != nil || meta.lightsFrom != nil)
    }

    /// Light dome: gives every photo that has an LED the direction of that LED. Photos without one keep
    /// their earlier direction, or none. Returns how many photos got a direction from the dome.
    @discardableResult
    func applyDomeLights(source: String, direction: (Int) -> [Double]?) -> Int {
        guard let leds = meta.leds else { return 0 }
        let old = meta.highlights ?? []
        var hs: [Highlight] = []
        var n = 0
        for (i, f) in meta.frames.enumerated() {
            if let led = leds[f], let d = direction(led) {
                hs.append(Highlight(x: 0, y: 0, valid: true, dir: d))
                n += 1
            } else if i < old.count {
                hs.append(old[i])
            } else {
                hs.append(Highlight(x: 0, y: 0, valid: false, dir: [0, 0, 1]))
            }
        }
        guard n > 0 else { return 0 }
        meta.highlights = hs
        meta.lightsFrom = source
        save()
        return n
    }

    /// The project's .lp copy, kept when light directions come from an imported light file.
    var lightFileURL: URL { url.appendingPathComponent("lights.lp") }

    /// Light directions from a relight .lp file, after the capture (photos from another dome or camera).
    /// Matches by image name when it can, otherwise line n = photo n (see LightFileMatch). Photos the file
    /// has no light for are marked unusable. Keeps a copy of the file in the project when `text` is given.
    @discardableResult
    func applyLightFile(_ lights: LightPositions, text: String? = nil) throws -> LightFileMatch.Result {
        let names = meta.frames.map { meta.originalNames?[$0] ?? $0 }
        let r = try LightFileMatch.match(lights, photoNames: names)
        meta.highlights = r.directions.map { d in
            d.map { Highlight(x: 0, y: 0, valid: true, dir: $0) } ?? Highlight(x: 0, y: 0, valid: false, dir: [0, 0, 1])
        }
        meta.lightsFrom = lights.name
        if let text { try? text.write(to: lightFileURL, atomically: true, encoding: .utf8) }
        save()
        return r
    }

    /// mm per pixel of the RTI (from the sphere diameter), for relight's pixelSizeInMM.
    func rtiPixelSizeMM(rtiWidth: Int) -> Double? {
        guard let d = meta.sphereDiameterMM, d > 0, let s = meta.sphere, s.r > 0, rtiWidth > 0 else { return nil }
        return d / (2 * s.r) * Double(meta.frameWidth) / Double(rtiWidth)
    }

    func save() {
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted]
        enc.dateEncodingStrategy = .iso8601
        if let data = try? enc.encode(meta) {
            try? data.write(to: url.appendingPathComponent("project.json"), options: .atomic)
        }
    }

    func appendFrame(_ name: String, width: Int, height: Int) {
        meta.frames.append(name)
        if meta.frameWidth == 0 { meta.frameWidth = width; meta.frameHeight = height }
        save()
    }

    /// Deletes photos for good: their files, and everything kept per photo (light direction, exclusion,
    /// LED, run, original name). The light composite is made again on the next sphere step. A built RTI
    /// stays until it is rebuilt. Returns the deleted files' URLs.
    @discardableResult
    func deleteFrames(at indices: Set<Int>) -> [URL] {
        let drop = indices.filter { meta.frames.indices.contains($0) }
        guard !drop.isEmpty else { return [] }
        let fm = FileManager.default
        var removed: [URL] = []
        for i in drop.sorted() {
            let u = framesDir.appendingPathComponent(meta.frames[i])
            try? fm.removeItem(at: u)
            removed.append(u)
            let name = meta.frames[i]
            meta.leds?[name] = nil
            meta.runs?[name] = nil
            meta.originalNames?[name] = nil
        }
        let keep = meta.frames.indices.filter { !drop.contains($0) }
        if let hs = meta.highlights, hs.count == meta.frames.count { meta.highlights = keep.map { hs[$0] } }
        // exclusions are indices: move them along with the photos that remain
        var newIndex: [Int: Int] = [:]
        for (n, old) in keep.enumerated() { newIndex[old] = n }
        meta.excluded = meta.excluded.compactMap { newIndex[$0] }
        meta.frames = keep.map { meta.frames[$0] }
        if meta.frames.isEmpty {
            meta.frameWidth = 0
            meta.frameHeight = 0
            meta.highlights = nil
            meta.lightsFrom = nil
            meta.sphere = nil
        }
        meta.compositeCount = nil
        try? fm.removeItem(at: compositeURL)
        save()
        return removed
    }

    /// First free frame index, so "add more photos" never overwrites.
    func nextFrameIndex() -> Int {
        var i = meta.frames.count
        while FileManager.default.fileExists(atPath: framesDir.appendingPathComponent(String(format: "frame_%03d.jpg", i)).path) { i += 1 }
        return i
    }

    static func load(_ url: URL) -> Project? {
        guard let data = try? Data(contentsOf: url.appendingPathComponent("project.json")) else { return nil }
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        guard let meta = try? dec.decode(ProjectMeta.self, from: data) else { return nil }
        return Project(url: url, meta: meta)
    }
}

@Observable
final class ProjectStore {
    var projects: [Project] = []
    let root: URL

    init() {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        root = docs.appendingPathComponent("Projects", isDirectory: true)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        reload()
    }

    func reload() {
        let dirs = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        projects = dirs.compactMap(Project.load).sorted { $0.meta.created > $1.meta.created }
    }

    func create(name: String, source: String) throws -> Project {
        let safe = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: ".")
        var url = root.appendingPathComponent(safe, isDirectory: true)
        var n = 2
        while FileManager.default.fileExists(atPath: url.path) {
            url = root.appendingPathComponent("\(safe) \(n)", isDirectory: true); n += 1
        }
        try FileManager.default.createDirectory(at: url.appendingPathComponent("frames"), withIntermediateDirectories: true)
        let p = Project(url: url, meta: ProjectMeta(name: name, created: Date(), source: source))
        p.save()
        projects.insert(p, at: 0)
        return p
    }

    func delete(_ p: Project) {
        try? FileManager.default.removeItem(at: p.url)
        projects.removeAll { $0.url == p.url }
    }

    static func timestampName(_ prefix: String) -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd HH.mm"
        return "\(prefix) \(f.string(from: Date()))"
    }
}
