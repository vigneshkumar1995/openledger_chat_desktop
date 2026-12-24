const FENCE = /```([\w+-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g;

/** The code inside the reply: the first fenced block in one of `langs` (else the first block), else the whole reply. */
export function extractCode(text, langs = []) {
  const source = String(text ?? "");
  const blocks = [...source.matchAll(FENCE)].map(([, lang, body]) => ({ lang: lang.toLowerCase(), body: body.trimEnd() }));
  const block = blocks.find((b) => langs.includes(b.lang)) ?? blocks[0];
  return (block ? block.body : source).trim();
}
