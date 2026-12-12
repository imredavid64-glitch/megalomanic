/**
 * Local Qwen model catalogue + hardware-aware recommendation.
 * Sizes are the approximate download sizes listed on ollama.com/library.
 * `qwen4:35b-a3b` is a large MoE model; it is only offered as recommended on big machines.
 */
export const LOCAL_MODELS = [
  { tag: 'qwen3:1.7b', label: 'Qwen3 1.7B', sizeGB: 1.4, minRamGB: 4, note: 'Tiny and fast. Good for trying things out; weak at coding tasks.' },
  { tag: 'qwen3:4b', label: 'Qwen3 4B', sizeGB: 2.5, minRamGB: 8, note: 'Light. Works on most laptops.' },
  { tag: 'qwen3:8b', label: 'Qwen3 8B', sizeGB: 5.2, minRamGB: 16, note: 'Best balance for most 16 GB machines.' },
  { tag: 'qwen3:14b', label: 'Qwen3 14B', sizeGB: 9.3, minRamGB: 24, note: 'Noticeably smarter. Wants 24 GB+ RAM.' },
  { tag: 'qwen4:35b-a3b', label: 'Qwen4 35B-A3B', sizeGB: 37, minRamGB: 48, note: 'Newest and strongest, but a ~37 GB download that needs 48 GB+ RAM.' },
];

export function recommendModel(totalRamGB, freeDiskGB = Infinity) {
  const fits = LOCAL_MODELS.filter(
    (m) => m.minRamGB <= totalRamGB && m.sizeGB * 1.15 < freeDiskGB
  );
  return (fits.length ? fits[fits.length - 1] : LOCAL_MODELS[0]).tag;
}

/** Claude Code needs a big prompt window; Ollama's 4096 default silently truncates it. */
export function contextFor(totalRamGB) {
  if (totalRamGB >= 32) return 32768;
  if (totalRamGB >= 12) return 32768;
  return 16384;
}

/** Name of the derived Ollama model Megalomanic creates (base tag + bigger context). */
export function derivedName(tag) {
  return `megalomanic-${tag.replace(/[^a-zA-Z0-9]+/g, '-').replace(/-+$/, '').toLowerCase()}`;
}

/** Accept only well-formed Ollama tags typed in the UI. */
export function isValidTag(tag) {
  return typeof tag === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._\-/]{0,80}(:[a-zA-Z0-9._\-]{1,60})?$/.test(tag);
}
