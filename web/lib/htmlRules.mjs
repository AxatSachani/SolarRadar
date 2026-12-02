// HTML nesting rules React only enforces at runtime (see scripts/check-html.mjs).
const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const RAW = new Set(["script", "style", "textarea", "title"]);
const NOT_IN_P = new Set(
  "address article aside blockquote details dialog div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr main menu nav ol p pre section table ul".split(
    " ",
  ),
);
const NOT_IN_BUTTON = new Set(["a", "button", "input", "select", "textarea", "details", "label", "iframe"]);

export function check(html) {
  const problems = [];
  const ids = new Map();
  const stack = [];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith("<!--")) continue;
    const [, close, rawTag, attrs, selfClose] = m;
    const tag = rawTag.toLowerCase();
    if (close) {
      const i = stack.lastIndexOf(tag);
      if (i >= 0) stack.length = i;
      continue;
    }
    const idm = attrs.match(/\sid\s*=\s*"([^"]*)"/);
    if (idm) ids.set(idm[1], (ids.get(idm[1]) ?? 0) + 1);
    const where = () => `<${stack.slice(-4).join("> <")}> <${tag}>`;
    if (NOT_IN_P.has(tag) && stack.includes("p") && !stack.slice(stack.lastIndexOf("p")).includes("svg")) problems.push(`<${tag}> inside <p>: ${where()}`);
    if (tag === "a" && stack.includes("a")) problems.push(`<a> inside <a>: ${where()}`);
    if (NOT_IN_BUTTON.has(tag) && stack.includes("button")) problems.push(`<${tag}> inside <button>: ${where()}`);
    if (VOID.has(tag) || selfClose) continue;
    if (RAW.has(tag)) {
      const end = html.indexOf(`</${tag}`, re.lastIndex);
      re.lastIndex = end < 0 ? html.length : end;
      continue;
    }
    stack.push(tag);
  }
  for (const [id, n] of ids) if (n > 1) problems.push(`duplicate id "${id}" (${n}×)`);
  return problems;
}
