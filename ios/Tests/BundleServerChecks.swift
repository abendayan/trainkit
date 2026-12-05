import Foundation
import Network

/// Compile alongside BundleServer.swift on macOS; uses the real TCP transport.
@main
enum BundleServerChecks {
    static func main() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("trainkit-server-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let html = Data("<!doctype html><main>Trainkit · Run, ride, swim</main>".utf8)
        let asset = Data((0..<2_000_000).map { UInt8($0 % 251) })
        try html.write(to: root.appendingPathComponent("index.html"))
        try asset.write(to: root.appendingPathComponent("large.js"))
        // Match physical iOS aliases such as /var vs /private/var. Resolving only
        // the requested file while comparing to the original root rejects it.
        let alias = root.deletingLastPathComponent().appendingPathComponent("trainkit-alias-\(UUID().uuidString)")
        try FileManager.default.createSymbolicLink(at: alias, withDestinationURL: root)
        defer { try? FileManager.default.removeItem(at: alias) }
        let outside = root.deletingLastPathComponent().appendingPathComponent("trainkit-outside-\(UUID().uuidString).js")
        try Data("outside root".utf8).write(to: outside)
        defer { try? FileManager.default.removeItem(at: outside) }
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("escape.js"), withDestinationURL: outside)
        let server = BundleServer(webRoot: alias, port: 43129)
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            server.start { error in
                if let error { continuation.resume(throwing: error) }
                else { continuation.resume() }
            }
        }
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.timeoutIntervalForRequest = 10
        let session = URLSession(configuration: config)
        defer { session.invalidateAndCancel() }
        // Each HTTP response closes its connection. Repeated and concurrent loads
        // must deliver exact bytes, including a bundle-sized asset and UTF-8 HTML.
        for _ in 0..<5 {
            try await withThrowingTaskGroup(of: Void.self) { group in
                for path in ["/", "/large.js", "/", "/large.js"] {
                    group.addTask {
                        let (bytes, response) = try await session.data(from: URL(string: "http://127.0.0.1:43129\(path)")!)
                        precondition((response as? HTTPURLResponse)?.statusCode == 200)
                        precondition(bytes == (path == "/" ? html : asset), "TCP response must not be truncated")
                    }
                }
                try await group.waitForAll()
            }
        }
        var head = URLRequest(url: URL(string: "http://127.0.0.1:43129/large.js")!)
        head.httpMethod = "HEAD"
        let (headBytes, headResponse) = try await session.data(for: head)
        precondition(headBytes.isEmpty)
        precondition((headResponse as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Length") == String(asset.count))
        let (_, missing) = try await session.data(from: URL(string: "http://127.0.0.1:43129/missing.js")!)
        precondition((missing as? HTTPURLResponse)?.statusCode == 404)
        do {
            _ = try await session.data(from: URL(string: "http://127.0.0.1:43129/escape.js")!)
            preconditionFailure("A symlink must not expose a file outside the bundle root")
        } catch {}
        // A slow client reads to EOF, proving the response is followed by TCP FIN
        // rather than relying on Content-Length to end a URLSession request.
        let raw = try await slowRead()
        let separator = Data("\r\n\r\n".utf8)
        guard let boundary = raw.range(of: separator) else { preconditionFailure("Missing HTTP response headers") }
        precondition(raw[boundary.upperBound...] == asset, "Slow readers must receive all bytes before EOF")
        withExtendedLifetime(server) {}
        print("Bundle server: canonical root alias, symlink escape rejection, concurrent loads, exact large/UTF-8 bodies, HEAD, 404 and slow-reader TCP EOF checks passed")
    }

    static func slowRead() async throws -> Data {
        try await withCheckedThrowingContinuation { continuation in
            let connection = NWConnection(host: "127.0.0.1", port: 43129, using: .tcp)
            let queue = DispatchQueue(label: "trainkit.slow-reader")
            var received = Data()
            var finished = false
            func finish(_ result: Result<Data, Error>) {
                guard !finished else { return }
                finished = true
                connection.cancel()
                continuation.resume(with: result)
            }
            func read() {
                connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { bytes, _, complete, error in
                    if let bytes { received.append(bytes) }
                    if let error { finish(.failure(error)) }
                    else if complete { finish(.success(received)) }
                    else { queue.asyncAfter(deadline: .now() + 0.002) { read() } }
                }
            }
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    connection.send(content: Data("GET /large.js HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n".utf8), completion: .contentProcessed { error in
                        if let error { finish(.failure(error)) } else { read() }
                    })
                case .failed(let error): finish(.failure(error))
                default: break
                }
            }
            queue.asyncAfter(deadline: .now() + 10) { finish(.failure(URLError(.timedOut))) }
            connection.start(queue: queue)
        }
    }
}
