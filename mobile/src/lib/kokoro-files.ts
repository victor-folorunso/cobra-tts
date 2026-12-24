/**
 * Kokoro's files, with their exact sizes: [path at the source, path on the phone, bytes].
 * Both sources are pinned to one revision, so a file can never change under the app.
 */
type Row = [from: string, to: string, bytes: number];

/** huggingface.co/mattmireles/kokoro-coreml (Apache-2.0). The voices are added in models.ts. */
export const KOKORO_BASE = 'https://huggingface.co/mattmireles/kokoro-coreml/resolve/f50e74cd9465e3cdcfbeba95a0df67530c312b34/';
export const KOKORO_FILES: Row[] = [
  ['coreml/kokoro_duration_ane_front_t128.mlpackage/Data/com.apple.CoreML/model.mlmodel', 'coreml/kokoro_duration_ane_front_t128.mlpackage/Data/com.apple.CoreML/model.mlmodel', 338221],
  ['coreml/kokoro_duration_ane_front_t128.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 'coreml/kokoro_duration_ane_front_t128.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 20161600],
  ['coreml/kokoro_duration_ane_front_t128.mlpackage/Manifest.json', 'coreml/kokoro_duration_ane_front_t128.mlpackage/Manifest.json', 617],
  ['coreml/kokoro_duration_back_t128.mlpackage/Data/com.apple.CoreML/model.mlmodel', 'coreml/kokoro_duration_back_t128.mlpackage/Data/com.apple.CoreML/model.mlmodel', 60994],
  ['coreml/kokoro_duration_back_t128.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 'coreml/kokoro_duration_back_t128.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 18693824],
  ['coreml/kokoro_duration_back_t128.mlpackage/Manifest.json', 'coreml/kokoro_duration_back_t128.mlpackage/Manifest.json', 617],
  ['coreml/kokoro_f0ntrain_front_t280.mlpackage/Data/com.apple.CoreML/model.mlmodel', 'coreml/kokoro_f0ntrain_front_t280.mlpackage/Data/com.apple.CoreML/model.mlmodel', 11489],
  ['coreml/kokoro_f0ntrain_front_t280.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 'coreml/kokoro_f0ntrain_front_t280.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 3676352],
  ['coreml/kokoro_f0ntrain_front_t280.mlpackage/Manifest.json', 'coreml/kokoro_f0ntrain_front_t280.mlpackage/Manifest.json', 617],
  ['coreml/kokoro_f0ntrain_ane_back_t280.mlpackage/Data/com.apple.CoreML/model.mlmodel', 'coreml/kokoro_f0ntrain_ane_back_t280.mlpackage/Data/com.apple.CoreML/model.mlmodel', 103768],
  ['coreml/kokoro_f0ntrain_ane_back_t280.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 'coreml/kokoro_f0ntrain_ane_back_t280.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 13149376],
  ['coreml/kokoro_f0ntrain_ane_back_t280.mlpackage/Manifest.json', 'coreml/kokoro_f0ntrain_ane_back_t280.mlpackage/Manifest.json', 617],
  ['coreml/kokoro_decoder_pre_7s.mlpackage/Data/com.apple.CoreML/model.mlmodel', 'coreml/kokoro_decoder_pre_7s.mlpackage/Data/com.apple.CoreML/model.mlmodel', 97206],
  ['coreml/kokoro_decoder_pre_7s.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 'coreml/kokoro_decoder_pre_7s.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 67193664],
  ['coreml/kokoro_decoder_pre_7s.mlpackage/Manifest.json', 'coreml/kokoro_decoder_pre_7s.mlpackage/Manifest.json', 617],
  ['coreml/kokoro_generator_fold_poly_7s.mlpackage/Data/com.apple.CoreML/model.mlmodel', 'coreml/kokoro_generator_fold_poly_7s.mlpackage/Data/com.apple.CoreML/model.mlmodel', 541779],
  ['coreml/kokoro_generator_fold_poly_7s.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 'coreml/kokoro_generator_fold_poly_7s.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 44327468],
  ['coreml/kokoro_generator_fold_poly_7s.mlpackage/Manifest.json', 'coreml/kokoro_generator_fold_poly_7s.mlpackage/Manifest.json', 617],
  ['coreml/kokoro_f0ntrain_front_t600.mlpackage/Data/com.apple.CoreML/model.mlmodel', 'coreml/kokoro_f0ntrain_front_t600.mlpackage/Data/com.apple.CoreML/model.mlmodel', 11489],
  ['coreml/kokoro_f0ntrain_front_t600.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 'coreml/kokoro_f0ntrain_front_t600.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 3677632],
  ['coreml/kokoro_f0ntrain_front_t600.mlpackage/Manifest.json', 'coreml/kokoro_f0ntrain_front_t600.mlpackage/Manifest.json', 617],
  ['coreml/kokoro_f0ntrain_ane_back_t600.mlpackage/Data/com.apple.CoreML/model.mlmodel', 'coreml/kokoro_f0ntrain_ane_back_t600.mlpackage/Data/com.apple.CoreML/model.mlmodel', 103768],
  ['coreml/kokoro_f0ntrain_ane_back_t600.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 'coreml/kokoro_f0ntrain_ane_back_t600.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 13151936],
  ['coreml/kokoro_f0ntrain_ane_back_t600.mlpackage/Manifest.json', 'coreml/kokoro_f0ntrain_ane_back_t600.mlpackage/Manifest.json', 617],
  ['coreml/kokoro_decoder_pre_15s.mlpackage/Data/com.apple.CoreML/model.mlmodel', 'coreml/kokoro_decoder_pre_15s.mlpackage/Data/com.apple.CoreML/model.mlmodel', 97206],
  ['coreml/kokoro_decoder_pre_15s.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 'coreml/kokoro_decoder_pre_15s.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 67196224],
  ['coreml/kokoro_decoder_pre_15s.mlpackage/Manifest.json', 'coreml/kokoro_decoder_pre_15s.mlpackage/Manifest.json', 617],
  ['coreml/kokoro_generator_fold_poly_15s.mlpackage/Data/com.apple.CoreML/model.mlmodel', 'coreml/kokoro_generator_fold_poly_15s.mlpackage/Data/com.apple.CoreML/model.mlmodel', 541779],
  ['coreml/kokoro_generator_fold_poly_15s.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 'coreml/kokoro_generator_fold_poly_15s.mlpackage/Data/com.apple.CoreML/weights/weight.bin', 44333740],
  ['coreml/kokoro_generator_fold_poly_15s.mlpackage/Manifest.json', 'coreml/kokoro_generator_fold_poly_15s.mlpackage/Manifest.json', 617],
  ['g2p/G2PDecoder.mlmodelc/analytics/coremldata.bin', 'g2p/G2PDecoder.mlmodelc/analytics/coremldata.bin', 243],
  ['g2p/G2PDecoder.mlmodelc/coremldata.bin', 'g2p/G2PDecoder.mlmodelc/coremldata.bin', 545],
  ['g2p/G2PDecoder.mlmodelc/metadata.json', 'g2p/G2PDecoder.mlmodelc/metadata.json', 3064],
  ['g2p/G2PDecoder.mlmodelc/model.mil', 'g2p/G2PDecoder.mlmodelc/model.mil', 19737],
  ['g2p/G2PDecoder.mlmodelc/weights/weight.bin', 'g2p/G2PDecoder.mlmodelc/weights/weight.bin', 828030],
  ['g2p/G2PEncoder.mlmodelc/analytics/coremldata.bin', 'g2p/G2PEncoder.mlmodelc/analytics/coremldata.bin', 243],
  ['g2p/G2PEncoder.mlmodelc/coremldata.bin', 'g2p/G2PEncoder.mlmodelc/coremldata.bin', 398],
  ['g2p/G2PEncoder.mlmodelc/metadata.json', 'g2p/G2PEncoder.mlmodelc/metadata.json', 2034],
  ['g2p/G2PEncoder.mlmodelc/model.mil', 'g2p/G2PEncoder.mlmodelc/model.mil', 20392],
  ['g2p/G2PEncoder.mlmodelc/weights/weight.bin', 'g2p/G2PEncoder.mlmodelc/weights/weight.bin', 694592],
  ['g2p/g2p_vocab.json', 'g2p/g2p_vocab.json', 1665],
  ['runtime/hnsf_weights.json', 'hnsf_weights.json', 336],
  ['runtime/kokoro-vocab.json', 'kokoro-vocab.json', 1159],
];

/** Pronunciation dictionaries: github.com/mattmireles/MisakiSwift (Apache-2.0). */
export const DICTIONARY_BASE =
  'https://raw.githubusercontent.com/mattmireles/MisakiSwift/3a27756a780fc138e328a96e533fb440a3419d5b/MisakiData/';
export const DICTIONARY_FILES: Row[] = [
  ['us_gold.json', 'dictionaries/us_gold.json', 3001196],
  ['us_silver.json', 'dictionaries/us_silver.json', 3105352],
  ['gb_gold.json', 'dictionaries/gb_gold.json', 2841062],
  ['gb_silver.json', 'dictionaries/gb_silver.json', 3677750],
];
