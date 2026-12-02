// Checks how a relight .lp is matched to imported photos (LightFileMatch): by image name, by order, and
// the errors. Pure Foundation, runs on macOS (and Linux):
//   mkdir -p /tmp/lm && cp tools/lp_match_test.swift /tmp/lm/main.swift &&
//   swiftc RelightCam/Core/LightPositions.swift RelightCam/Core/LightFileMatch.swift /tmp/lm/main.swift -o /tmp/lm/test &&
//   /tmp/lm/test   (run from the ios folder: it also reads RelightCam/Capture/DomeDefault.lp.txt)
import Foundation

var failures = 0
func check(_ ok: Bool, _ what: String) {
    print((ok ? "ok    " : "FAIL  ") + what)
    if !ok { failures += 1 }
}

let named = """
3
IMG_0001.JPG 1 0 1
IMG_0002.JPG 0 1 1
IMG_0003.JPG -1 0 1
"""
let lp = try! LightPositions.parse(named, name: "test.lp")
check(lp.imageNames == ["IMG_0001.JPG", "IMG_0002.JPG", "IMG_0003.JPG"], "parser keeps the image names")

// by name, in another order and another case/extension than the file
let r1 = try! LightFileMatch.match(lp, photoNames: ["img_0003.tif", "IMG_0001.jpg", "IMG_0002.JPG"])
check(r1.method == .names && r1.matched == 3, "matched by name")
check(r1.directions[0]! == lp.directions[2] && r1.directions[1]! == lp.directions[0], "name match picks the right line")

// by name, one photo not in the file: that one gets no light
let r2 = try! LightFileMatch.match(lp, photoNames: ["IMG_0001.JPG", "IMG_0002.JPG", "IMG_9999.JPG", "IMG_0003.JPG"])
check(r2.method == .names && r2.matched == 3 && r2.directions[2] == nil, "unmatched photo is left without a light")

// no names match, same count: by order
let r3 = try! LightFileMatch.match(lp, photoNames: ["frame_000.jpg", "frame_001.jpg", "frame_002.jpg"])
check(r3.method == .order && r3.matched == 3 && r3.directions[1]! == lp.directions[1], "same count, no names: by order")

// a file with only x y z
let bare = try! LightPositions.parse("0 0 1\n1 0 1\n", name: "bare.lp")
check(bare.imageNames == [nil, nil], "lines without a name")
let r4 = try! LightFileMatch.match(bare, photoNames: ["a.jpg", "b.jpg"])
check(r4.method == .order, "file without names: by order")

// count mismatch without matching names, and no photos
do {
    _ = try LightFileMatch.match(lp, photoNames: ["a.jpg", "b.jpg"])
    check(false, "count mismatch is refused")
} catch let e as LightFileMatch.MatchError {
    check(e == .countMismatch(lights: 3, photos: 2), "count mismatch is refused")
} catch { check(false, "count mismatch error type") }
check((try? LightFileMatch.match(lp, photoNames: [])) == nil, "no photos is refused")

// names with spaces and folders
let spaced = try! LightPositions.parse("my photo 1.jpg 0 0 1\n", name: "s.lp")
check(spaced.imageNames == ["my photo 1.jpg"], "image name with spaces")
check(LightFileMatch.key("C:\\scan\\Foto_01.JPG") == "foto_01" && LightFileMatch.key("scan/foto_01.jpg") == "foto_01", "folders are ignored")

// the bundled UAntwerpen dome: 24 photos named differently are matched by order
if let text = try? String(contentsOfFile: "RelightCam/Capture/DomeDefault.lp.txt", encoding: .utf8) {
    let ua = try! LightPositions.parse(text, name: "UA dome")
    let photos = (1...24).map { String(format: "DSC_%04d.JPG", $0) }
    let r = try! LightFileMatch.match(ua, photoNames: photos)
    check(ua.count == 24 && r.method == .order && r.matched == 24, "UA dome with another camera's photos: by order")
    let same = (1...24).map { String(format: "foto_%02d.jpg", $0) }.reversed()
    let rs = try! LightFileMatch.match(ua, photoNames: Array(same))
    check(rs.method == .names && rs.directions[0]! == ua.directions[23], "UA dome with its own names: by name")
} else {
    print("skip  DomeDefault.lp.txt not found (run from the ios folder)")
}

print(failures == 0 ? "all passed" : "\(failures) failed")
exit(failures == 0 ? 0 : 1)
