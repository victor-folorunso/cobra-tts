import Foundation
import MLX

/// Cobra (iPhone memory): the text embedding table (151,936 x 2,048 bf16 = 622 MB, not
/// quantized) stays in model.safetensors on disk. Each lookup reads only the rows for the
/// tokens being embedded, byte for byte, so the result is identical to an in-memory
/// `Embedding` holding the same bf16 weights. Reads go through the file cache, which iOS
/// does not count against the app's memory limit the way loaded weights are counted.
public final class DiskEmbedding: @unchecked Sendable {
    public enum LoadError: Error, LocalizedError {
        case badHeader(String)
        public var errorDescription: String? {
            switch self {
            case .badHeader(let why): return "Model file header: \(why)"
            }
        }
    }

    private let fd: Int32
    private let dataStart: UInt64
    public let rows: Int
    public let dims: Int
    private let dtype: DType
    private let rowBytes: Int

    /// - Parameters:
    ///   - url: the safetensors file
    ///   - key: the tensor name, e.g. "talker.model.text_embedding.weight"
    public init(url: URL, key: String) throws {
        let fd = open(url.path, O_RDONLY)
        guard fd >= 0 else { throw LoadError.badHeader("cannot open \(url.lastPathComponent)") }
        do {
            var lenBytes = [UInt8](repeating: 0, count: 8)
            guard pread(fd, &lenBytes, 8, 0) == 8 else { throw LoadError.badHeader("too short") }
            let headerLen = lenBytes.enumerated().reduce(UInt64(0)) { $0 | (UInt64($1.element) << (8 * UInt64($1.offset))) }
            guard headerLen > 0, headerLen < 100_000_000 else { throw LoadError.badHeader("bad length") }
            var header = [UInt8](repeating: 0, count: Int(headerLen))
            guard pread(fd, &header, Int(headerLen), 8) == Int(headerLen) else {
                throw LoadError.badHeader("short header")
            }
            guard let json = try JSONSerialization.jsonObject(with: Data(header)) as? [String: Any],
                  let entry = json[key] as? [String: Any],
                  let dtypeName = entry["dtype"] as? String,
                  let shape = entry["shape"] as? [Int], shape.count == 2,
                  let offsets = entry["data_offsets"] as? [Int], offsets.count == 2
            else { throw LoadError.badHeader("no tensor \(key)") }

            let dtype: DType
            switch dtypeName {
            case "BF16": dtype = .bfloat16
            case "F16": dtype = .float16
            case "F32": dtype = .float32
            default: throw LoadError.badHeader("unsupported dtype \(dtypeName)")
            }
            let rowBytes = shape[1] * dtype.size
            guard offsets[1] - offsets[0] == shape[0] * rowBytes else {
                throw LoadError.badHeader("size mismatch for \(key)")
            }
            self.fd = fd
            self.dataStart = 8 + headerLen + UInt64(offsets[0])
            self.rows = shape[0]
            self.dims = shape[1]
            self.dtype = dtype
            self.rowBytes = rowBytes
        } catch {
            close(fd)
            throw error
        }
    }

    deinit { close(fd) }

    /// Same contract as `Embedding.callAsFunction`: integer ids of any shape in,
    /// `ids.shape + [dims]` out, in the table's own dtype.
    public func callAsFunction(_ ids: MLXArray) -> MLXArray {
        let shape = ids.shape
        let flat = ids.asType(.int32).asArray(Int32.self)
        var data = Data(count: flat.count * rowBytes)
        data.withUnsafeMutableBytes { (buf: UnsafeMutableRawBufferPointer) in
            guard let base = buf.baseAddress else { return }
            for (i, id) in flat.enumerated() {
                let row = Int(id)
                precondition(row >= 0 && row < rows, "token id \(row) outside the embedding table")
                let dst = base.advanced(by: i * rowBytes)
                let offset = off_t(dataStart + UInt64(row) * UInt64(rowBytes))
                var done = 0
                while done < rowBytes {
                    let n = pread(fd, dst.advanced(by: done), rowBytes - done, offset + off_t(done))
                    precondition(n > 0, "could not read the embedding table")
                    done += n
                }
            }
        }
        return MLXArray(data, shape + [dims], dtype: dtype)
    }
}
