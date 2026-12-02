import Foundation

/// Gives the photos of a project the light directions of a relight `.lp` file, after the capture: for
/// photos taken in another dome, with another camera, or imported from Files or Photos.
///
/// 1. By name: when the file names its images (`foto_01.jpg 0.15 0.08 0.98`) and at least one of them is
///    the name a photo had before it was imported. Names are compared without case and without extension,
///    so `IMG_0001.JPG` matches `img_0001.jpg` and `IMG_0001.tif`.
/// 2. By order: otherwise, when the file has as many lights as the project has photos, line n is photo n
///    in the project's order (Files: sorted by file name; Photos: the order they were selected in).
enum LightFileMatch {
    enum Method: String, Codable, Equatable {
        case names
        case order
    }

    struct Result: Equatable {
        /// one entry per photo; nil = the file has no light for this photo
        var directions: [[Double]?]
        var method: Method
        var matched: Int { directions.compactMap { $0 }.count }
    }

    enum MatchError: LocalizedError, Equatable {
        case noPhotos
        case countMismatch(lights: Int, photos: Int)

        var errorDescription: String? {
            switch self {
            case .noPhotos:
                return "The project has no photos yet."
            case .countMismatch(let l, let p):
                return "The file has \(l) light\(l == 1 ? "" : "s") and the project has \(p) photo\(p == 1 ? "" : "s"), and its image names don't match the photos' file names. Use a file with one line per photo (in the photos' order), or one that names the photos."
            }
        }
    }

    /// `photoNames`: for each photo of the project, in order, the file name it had before it was imported
    /// (or its own name when that isn't known).
    static func match(_ lights: LightPositions, photoNames: [String]) throws -> Result {
        guard !photoNames.isEmpty else { throw MatchError.noPhotos }

        var byName: [String: Int] = [:]
        for (i, n) in lights.imageNames.enumerated() {
            if let n, byName[key(n)] == nil { byName[key(n)] = i }
        }
        if !byName.isEmpty {
            let dirs: [[Double]?] = photoNames.map { p in byName[key(p)].map { lights.directions[$0] } }
            if dirs.contains(where: { $0 != nil }) { return Result(directions: dirs, method: .names) }
        }

        guard lights.count == photoNames.count else {
            throw MatchError.countMismatch(lights: lights.count, photos: photoNames.count)
        }
        return Result(directions: lights.directions.map { Optional($0) }, method: .order)
    }

    /// File name without folder, extension and case.
    static func key(_ name: String) -> String {
        let last = name.replacingOccurrences(of: "\\", with: "/").split(separator: "/").last.map(String.init) ?? name
        let base = (last as NSString).deletingPathExtension
        return (base.isEmpty ? last : base).lowercased()
    }
}
