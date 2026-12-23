import Foundation
import MLX
import MLXFast
import MLXNN

// Cobra: an exact, state-carrying version of `Qwen3TTSSpeechTokenizerDecoder.decodeImpl`.
//
// Decoding a whole sentence in one pass needs several GB of temporary memory on an
// iPhone (the last upsampling stages hold ~400k samples x 96 channels, plus conv
// buffers). This decoder takes a few frames at a time and carries forward exactly
// what each causal layer needs from the past:
//   - every causal convolution: its last (effective kernel - 1) input steps
//     (zeros at the start, which is the zero padding the one-pass decode uses);
//   - every transposed (upsampling) convolution: the previous input frame(s) whose
//     kernel overlaps the next outputs;
//   - every transformer layer: the keys and values of the last (sliding_window - 1)
//     positions, with absolute RoPE positions.
// All other layers work on one time step at a time and need no state. So the samples
// equal the one-pass decode up to float rounding, while memory stays the same for
// a 2-second sentence and a 60-second one.
final class StreamingCodecDecoder {
    private let decoder: Qwen3TTSSpeechTokenizerDecoder
    private var convHistory: [ObjectIdentifier: MLXArray] = [:]
    private var keyValues: [Int: (MLXArray, MLXArray)] = [:]
    private var position = 0

    init(_ decoder: Qwen3TTSSpeechTokenizerDecoder) {
        self.decoder = decoder
    }

    /// Codes for the next frames, `[1, numQuantizers, frames]`, to samples
    /// `[1, 1, frames * 1920]`. Call with consecutive frames of one utterance.
    /// The returned samples and the carried state are evaluated before returning,
    /// so the next call never re-runs this one's graph.
    func decode(_ codes: MLXArray) -> MLXArray {
        let config = decoder.config
        guard codes.shape[1] == config.num_quantizers, codes.shape[2] > 0 else {
            return MLXArray.zeros([codes.shape[0], 1, 0], dtype: .float32)
        }
        let frames = codes.shape[2]

        var hidden = decoder.quantizer.decode(codes)
        hidden = causalConv(decoder.preConv, hidden)
        hidden = transformer(decoder.preTransformer, hidden.transposed(0, 2, 1)).transposed(0, 2, 1)

        for stage in decoder.upsample {
            for layer in stage {
                if let up = layer as? CausalTransposeConv1d {
                    hidden = transposedConv(up.conv, kernel: up.kernelLength, stride: up.strideLength, key: ObjectIdentifier(up), hidden)
                } else if let block = layer as? ConvNeXtBlock {
                    hidden = convNeXt(block, hidden)
                }
            }
        }

        var wav = hidden
        for layer in decoder.decoder {
            if let first = layer as? DecoderInitialConv {
                wav = paddedConv(first.conv, history: first.kernelSize - 1, key: ObjectIdentifier(first), wav)
            } else if let block = layer as? DecoderBlock {
                wav = decoderBlock(block, wav)
            } else if let snake = layer as? DecoderOutputSnake {
                wav = snake(wav)
            } else if let last = layer as? DecoderOutputConv {
                wav = paddedConv(last.conv, history: last.kernelSize - 1, key: ObjectIdentifier(last), wav)
            }
        }
        wav = clip(wav, min: -1.0, max: 1.0)

        position += frames
        var state: [MLXArray] = [wav]
        state.append(contentsOf: convHistory.values)
        for (k, v) in keyValues.values {
            state.append(k)
            state.append(v)
        }
        eval(state)
        return wav
    }

    // MARK: - Layers with history

    /// A stride-1 convolution whose one-pass version zero-pads `history` steps on the left.
    private func paddedConv(_ conv: Conv1d, history: Int, key: ObjectIdentifier, _ x: MLXArray) -> MLXArray {
        var input = x
        if history > 0 {
            let past = convHistory[key] ?? MLXArray.zeros([x.shape[0], x.shape[1], history], dtype: x.dtype)
            input = concatenated([past, x], axis: 2)
            let length = input.shape[2]
            convHistory[key] = input[0..., 0..., (length - history)..<length]
        }
        return conv(input.transposed(0, 2, 1)).transposed(0, 2, 1)
    }

    private func causalConv(_ layer: CausalConv1d, _ x: MLXArray) -> MLXArray {
        // Every causal convolution in this decoder has stride 1, where the one-pass
        // version pads exactly `padding` steps on the left and none on the right.
        precondition(layer.stride == 1, "state-carrying decode expects stride-1 causal convolutions")
        return paddedConv(layer.conv, history: layer.padding, key: ObjectIdentifier(layer), x)
    }

    /// Transposed convolution with its right overhang trimmed (`kernel - stride`), as in
    /// `CausalTransposeConv1d` / `DecoderBlockUpsample`. Output step p takes input frames
    /// i with i*stride <= p < i*stride + kernel, so each new output needs the previous
    /// `(kernel - 1) / stride` input frames as well.
    private func transposedConv(_ conv: ConvTransposed1d, kernel: Int, stride: Int, key: ObjectIdentifier, _ x: MLXArray) -> MLXArray {
        let carried = (kernel - 1) / stride
        let frames = x.shape[2]
        var input = x
        if carried > 0 {
            let past = convHistory[key] ?? MLXArray.zeros([x.shape[0], x.shape[1], carried], dtype: x.dtype)
            input = concatenated([past, x], axis: 2)
            let length = input.shape[2]
            convHistory[key] = input[0..., 0..., (length - carried)..<length]
        }
        let out = conv(input.transposed(0, 2, 1)).transposed(0, 2, 1)
        let start = carried * stride
        return out[0..., 0..., start..<(start + frames * stride)]
    }

    private func convNeXt(_ block: ConvNeXtBlock, _ x: MLXArray) -> MLXArray {
        var h = causalConv(block.dwconv, x)
        h = h.transposed(0, 2, 1)
        h = block.norm(h)
        h = block.pwconv1(h)
        h = gelu(h)
        h = block.pwconv2(h)
        h = block.gamma * h
        h = h.transposed(0, 2, 1)
        return x + h
    }

    private func decoderBlock(_ block: DecoderBlock, _ x: MLXArray) -> MLXArray {
        var h = x
        for layer in block.block {
            if let snake = layer as? SnakeBeta {
                h = snake(h)
            } else if let up = layer as? DecoderBlockUpsample {
                h = transposedConv(up.conv, kernel: up.kernelLength, stride: up.strideLength, key: ObjectIdentifier(up), h)
            } else if let unit = layer as? DecoderResidualUnit {
                var r = unit.act1(h)
                r = causalConv(unit.conv1, r)
                r = unit.act2(r)
                r = causalConv(unit.conv2, r)
                h = r + h
            }
        }
        return h
    }

    // MARK: - Transformer with a sliding-window cache

    private func transformer(_ t: DecoderTransformer, _ embeds: MLXArray) -> MLXArray {
        let batch = embeds.shape[0]
        let frames = embeds.shape[1]
        var x = t.inputProj(embeds)

        let ids = MLXArray((position..<(position + frames)).map { Int32($0) }).expandedDimensions(axis: 0)
        let rope = t.rotaryEmb(x, positionIds: broadcast(ids, to: [batch, frames]))

        for (index, layer) in t.layers.enumerated() {
            var residual = x
            var h = layer.inputLayernorm(x)
            h = attention(layer.selfAttn, h, rope: rope, layerIndex: index, window: t.config.sliding_window)
            h = residual + layer.selfAttnLayerScale(h)
            residual = h
            h = layer.postAttentionLayernorm(h)
            h = layer.mlp(h)
            x = residual + layer.mlpLayerScale(h)
        }
        x = t.norm(x)
        return t.outputProj(x)
    }

    /// `DecoderAttention` over the cached keys of the last `window - 1` positions plus
    /// this chunk's, masked exactly like `slidingWindowCausalMask` in the one-pass decode:
    /// a query at position q sees keys at positions k with q - window < k <= q.
    private func attention(_ a: DecoderAttention, _ x: MLXArray, rope: (MLXArray, MLXArray), layerIndex: Int, window: Int) -> MLXArray {
        let batch = x.shape[0]
        let frames = x.shape[1]

        var q = a.qProj(x).reshaped([batch, frames, a.numHeads, a.headDim]).transposed(0, 2, 1, 3)
        var k = a.kProj(x).reshaped([batch, frames, a.numKVHeads, a.headDim]).transposed(0, 2, 1, 3)
        var v = a.vProj(x).reshaped([batch, frames, a.numKVHeads, a.headDim]).transposed(0, 2, 1, 3)
        (q, k) = applyRotaryPosEmb(q: q, k: k, cos: rope.0, sin: rope.1)

        if let (pastK, pastV) = keyValues[layerIndex] {
            k = concatenated([pastK, k], axis: 2)
            v = concatenated([pastV, v], axis: 2)
        }
        let total = k.shape[2]
        let cached = total - frames
        let keep = min(total, max(0, window - 1))
        keyValues[layerIndex] = (k[0..., 0..., (total - keep)..<total, 0...], v[0..., 0..., (total - keep)..<total, 0...])

        // Absolute positions: queries position..<position+frames, keys start `cached` earlier.
        let queryPos = MLXArray((0..<frames).map { Int32(position + $0) }).expandedDimensions(axis: 1)
        let keyPos = MLXArray((0..<total).map { Int32(position - cached + $0) }).expandedDimensions(axis: 0)
        let allowed = (keyPos .<= queryPos) .&& (queryPos .< (keyPos + Int32(window)))
        let mask = MLX.where(allowed, MLXArray(Float(0)), MLXArray(Float(-1e9))).asType(x.dtype)

        let out = MLXFast.scaledDotProductAttention(queries: q, keys: k, values: v, scale: a.scale, mask: mask)
        return a.oProj(out.transposed(0, 2, 1, 3).reshaped([batch, frames, -1]))
    }
}
