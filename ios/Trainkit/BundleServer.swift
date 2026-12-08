import Foundation
import Network
import OSLog

/// A stable loopback origin gives the bundled React app persistent IndexedDB,
/// workers, and Web Crypto. Nothing listens on Wi-Fi or fetches a remote app.
final class BundleServer {
    static let origin = URL(string: "http://127.0.0.1:43127/")!
    static func isLocal(_ url: URL) -> Bool { url.scheme == "http" && url.host == "127.0.0.1" && url.port == 43127 }
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "trainkit.bundle-server")
    private let webRoot: URL?
    private let port: NWEndpoint.Port
    private let log = Logger(subsystem: "app.trainkit.companion", category: "BundleServer")
    init(webRoot: URL? = Bundle.main.url(forResource: "Web", withExtension: nil), port: NWEndpoint.Port = 43127) {
        // iOS bundle URLs can use /var while standardized resource URLs use
        // /private/var (or the reverse). Compare paths in one canonical form.
        self.webRoot = webRoot?.resolvingSymlinksInPath().standardizedFileURL
        self.port = port
    }
    func start(completion: @escaping (Error?) -> Void) {
        do {
            listener?.cancel()
            let parameters = NWParameters.tcp
            parameters.allowLocalEndpointReuse = true
            parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: port)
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
                // Bound incomplete requests and peers that never close their end.
                self?.queue.asyncAfter(deadline: .now() + 15) {
                    switch connection.state {
                    case .cancelled, .failed: break
                    default: connection.cancel()
                    }
                }
                self?.receive(connection, buffered: Data())
            }
            listener.start(queue: queue)
        } catch { completion(error) }
    }
    /// A disconnected scene must release the loopback port before reconnect.
    /// This changes no persisted web data or origin.
    func stop() {
        listener?.cancel()
        listener = nil
    }
    deinit { listener?.cancel() }

    private func receive(_ connection: NWConnection, buffered: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] data, _, complete, error in
            var bytes = buffered
            if let data { bytes.append(data) }
            if bytes.count > 32768 || error != nil {
                self?.log.error("Request read failed: bytes=\(bytes.count), error=\(error != nil)")
                connection.cancel(); return
            }
            if let header = String(data: bytes, encoding: .utf8), header.contains("\r\n\r\n") { self?.respond(connection, header: header) }
            else if complete { self?.log.error("Request closed before complete headers"); connection.cancel() }
            else { self?.receive(connection, buffered: bytes) }
        }
    }
    private func respond(_ connection: NWConnection, header: String) {
        let parts = header.components(separatedBy: "\r\n").first?.split(separator: " ") ?? []
        guard parts.count >= 2, parts[0] == "GET" || parts[0] == "HEAD", let webRoot else {
            log.error("Rejected request: fields=\(parts.count), resources=\(self.webRoot != nil)")
            connection.cancel(); return
        }
        let raw = String(parts[1]).components(separatedBy: "?")[0]
        guard let path = raw.removingPercentEncoding, path.hasPrefix("/"), !path.contains(".."), !path.contains("\\"), !path.contains("\0") else { log.error("Rejected invalid request path"); connection.cancel(); return }
        let file = webRoot.appendingPathComponent(path == "/" ? "index.html" : String(path.dropFirst())).resolvingSymlinksInPath().standardizedFileURL
        guard file.path.hasPrefix(webRoot.path + "/") else { log.error("Rejected resource outside bundle root"); connection.cancel(); return }
        let data = try? Data(contentsOf: file)
        let body = data ?? Data("Not found".utf8)
        log.info("Sending bundled response: found=\(data != nil), bytes=\(body.count)")
        let types = ["html":"text/html; charset=utf-8", "js":"text/javascript; charset=utf-8", "css":"text/css; charset=utf-8", "json":"application/json", "webmanifest":"application/manifest+json", "svg":"image/svg+xml", "png":"image/png", "woff2":"font/woff2"]
        let type = types[file.pathExtension] ?? "application/octet-stream"
        let response = "HTTP/1.1 \(data == nil ? "404 Not Found" : "200 OK")\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\nCache-Control: no-cache\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'self' data: blob:; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://trainkit.dev; frame-src 'none'; object-src 'none'; base-uri 'self'\r\n\r\n"
        var bytes = Data(response.utf8)
        if parts[0] != "HEAD" { bytes.append(body) }
        // contentProcessed means queued through the protocol stack, not received
        // by WebKit. Send TCP FIN after the response and wait for the peer's EOF
        // instead of tearing down the connection while its response is in flight.
        connection.send(content: bytes, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { error in
            guard error == nil else { self.log.error("Bundled response send failed"); connection.cancel(); return }
            connection.receive(minimumIncompleteLength: 1, maximumLength: 1) { _, _, _, _ in connection.cancel() }
        })
    }
}
