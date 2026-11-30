// Study Buddy OCR helper: reads text from scanned PDF pages and images with Apple's Vision framework.
// Runs fully on this Mac. Usage:
//   ocr <file.pdf> [page,page,...]   (1-based pages; all pages when omitted)
//   ocr <image.png|jpg|heic|tiff>
// Prints one JSON object per line: {"page": 3, "text": "..."} so the app can show progress as it goes.
import Foundation
import PDFKit
import Vision
import AppKit

setvbuf(stdout, nil, _IOLBF, 0)

func emit(_ obj: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: data, encoding: .utf8) { print(s) }
}

func recognize(_ image: CGImage) -> String {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.automaticallyDetectsLanguage = true
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    do { try handler.perform([request]) } catch { return "" }
    let obs = (request.results ?? []).sorted {
        // Top-to-bottom, then left-to-right (Vision's origin is bottom-left).
        abs($0.boundingBox.midY - $1.boundingBox.midY) > 0.01 ? $0.boundingBox.midY > $1.boundingBox.midY : $0.boundingBox.minX < $1.boundingBox.minX
    }
    return obs.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
}

// Render a PDF page to an image big enough for small print (about 300 dpi, capped for huge pages).
func render(_ page: PDFPage) -> CGImage? {
    let box = page.bounds(for: .mediaBox)
    let scale = min(300.0 / 72.0, 5000.0 / max(box.width, box.height))
    let w = Int(box.width * scale), h = Int(box.height * scale)
    guard w > 0, h > 0, let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    ctx.scaleBy(x: scale, y: scale)
    ctx.translateBy(x: -box.minX, y: -box.minY)
    page.draw(with: .mediaBox, to: ctx)
    return ctx.makeImage()
}

let args = CommandLine.arguments
guard args.count >= 2 else { FileHandle.standardError.write("usage: ocr <file> [pages]\n".data(using: .utf8)!); exit(2) }
let url = URL(fileURLWithPath: args[1])

if url.pathExtension.lowercased() == "pdf" {
    guard let doc = PDFDocument(url: url) else { FileHandle.standardError.write("cannot open pdf\n".data(using: .utf8)!); exit(1) }
    let pages: [Int] = args.count >= 3 ? args[2].split(separator: ",").compactMap { Int($0) } : Array(1...max(1, doc.pageCount))
    for n in pages where n >= 1 && n <= doc.pageCount {
        autoreleasepool {
            guard let page = doc.page(at: n - 1), let img = render(page) else { emit(["page": n, "text": ""]); return }
            emit(["page": n, "text": recognize(img)])
        }
    }
} else {
    guard let ns = NSImage(contentsOf: url), let img = ns.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        FileHandle.standardError.write("cannot open image\n".data(using: .utf8)!); exit(1)
    }
    emit(["page": 1, "text": recognize(img)])
}
