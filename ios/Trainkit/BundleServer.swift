import Foundation
import Network

/// A stable loopback origin gives the bundled React app persistent IndexedDB,
/// workers, and Web Crypto. Nothing listens on Wi-Fi or fetches a remote app.
final class BundleServer {
    static let origin = URL(string: "http://127.0.0.1:43127/")!
    static func isLocal(_ url: URL) -> Bool { url.scheme == "http" && url.host == "127.0.0.1" && url.port == 43127 }
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "trainkit.bundle-server")
    func start(completion: @escaping (Error?) -> Void) {
        do {
            let parameters = NWParameters.tcp
            parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: 43127)
            let listener = try NWListener(using: parameters)
            self.listener = listener
            var reported = false
            listener.stateUpdateHandler = { state in
                switch state {
                case .ready: if !reported { reported = true; completion(nil) }
                case .failed(let error): if !reported { reported = true; completion(error) }
                default: break
                }
            }
            listener.newConnectionHandler = { [weak self] connection in
                connection.start(queue: self?.queue ?? .main)
                self?.receive(connection, buffered: Data())
            }
            listener.start(queue: queue)
        } catch { completion(error) }
    }
    private func receive(_ connection: NWConnection, buffered: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] data, _, complete, error in
            var bytes = buffered
            if let data { bytes.append(data) }
            if bytes.count > 32768 || error != nil { connection.cancel(); return }
            if let header = String(data: bytes, encoding: .utf8), header.contains("\r\n\r\n") { self?.respond(connection, header: header) }
            else if complete { connection.cancel() }
            else { self?.receive(connection, buffered: bytes) }
        }
    }
    private func respond(_ connection: NWConnection, header: String) {
        let parts = header.components(separatedBy: "\r\n").first?.split(separator: " ") ?? []
        guard parts.count >= 2, parts[0] == "GET" || parts[0] == "HEAD", let webRoot = Bundle.main.url(forResource: "Web", withExtension: nil) else { connection.cancel(); return }
        let raw = String(parts[1]).components(separatedBy: "?")[0]
        guard let path = raw.removingPercentEncoding, path.hasPrefix("/"), !path.contains(".."), !path.contains("\\"), !path.contains("\0") else { connection.cancel(); return }
        let file = webRoot.appendingPathComponent(path == "/" ? "index.html" : String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(webRoot.path + "/") else { connection.cancel(); return }
        let data = try? Data(contentsOf: file)
        let body = data ?? Data("Not found".utf8)
        let types = ["html":"text/html; charset=utf-8", "js":"text/javascript; charset=utf-8", "css":"text/css; charset=utf-8", "json":"application/json", "webmanifest":"application/manifest+json", "svg":"image/svg+xml", "png":"image/png", "woff2":"font/woff2"]
        let type = types[file.pathExtension] ?? "application/octet-stream"
        let response = "HTTP/1.1 \(data == nil ? "404 Not Found" : "200 OK")\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\nCache-Control: no-cache\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'self' data: blob:; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://trainkit-gamma.vercel.app; frame-src 'none'; object-src 'none'; base-uri 'self'\r\n\r\n"
        var bytes = Data(response.utf8)
        if parts[0] != "HEAD" { bytes.append(body) }
        connection.send(content: bytes, completion: .contentProcessed { _ in connection.cancel() })
    }
}
