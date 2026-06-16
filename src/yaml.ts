// Minimal, dependency-free YAML reader covering the subset used by
// loop-engineering's registry.yaml: nested maps, block sequences of maps,
// inline flow arrays ([a, b, c]), and scalar coercion. This keeps
// `npx loop-runtime` runnable with zero install — no `yaml` dependency.
//
// It is intentionally NOT a general YAML parser. It handles the registry
// schema and fails loudly on shapes it does not understand.

type Scalar = string | number | boolean | null;
type Node = Scalar | Node[] | { [k: string]: Node };

function coerce(raw: string): Scalar {
  const v = raw.trim();
  if (v === '' || v === '~' || v === 'null') return null;
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?\d+$/.test(v)) return Number(v);
  if (/^-?\d*\.\d+$/.test(v)) return Number(v);
  // strip surrounding quotes
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  return v;
}

function parseFlowArray(raw: string): Scalar[] {
  const inner = raw.trim().slice(1, -1).trim();
  if (inner === '') return [];
  return inner.split(',').map((s) => coerce(s));
}

function parseValue(raw: string): Node | undefined {
  const v = raw.trim();
  if (v === '') return undefined; // value lives on indented child lines
  if (v.startsWith('[') && v.endsWith(']')) return parseFlowArray(v);
  return coerce(v);
}

interface Line {
  indent: number;
  text: string;
}

function tokenize(src: string): Line[] {
  const out: Line[] = [];
  for (const rawLine of src.split('\n')) {
    // strip comments (registry has no '#' inside values)
    const noComment = rawLine.replace(/\s+#.*$/, '').replace(/^#.*$/, '');
    if (noComment.trim() === '') continue;
    const indent = noComment.length - noComment.trimStart().length;
    out.push({ indent, text: noComment.trim() });
  }
  return out;
}

// Recursive-descent over the indentation-structured lines.
function build(lines: Line[], start: number, indent: number): [Node, number] {
  // Sequence block: lines beginning with "- "
  if (lines[start] && lines[start].text.startsWith('- ')) {
    const arr: Node[] = [];
    let i = start;
    while (i < lines.length && lines[i].indent === indent && lines[i].text.startsWith('- ')) {
      const rest = lines[i].text.slice(2);
      const colon = rest.indexOf(':');
      if (colon === -1) {
        // "- scalar"
        arr.push(coerce(rest));
        i++;
        continue;
      }
      // "- key: value" starts a map item; treat the "- " as +2 indent
      const itemLines: Line[] = [{ indent: indent + 2, text: rest }];
      i++;
      while (i < lines.length && lines[i].indent > indent) {
        itemLines.push(lines[i]);
        i++;
      }
      const [node] = build(itemLines, 0, indent + 2);
      arr.push(node);
    }
    return [arr, i];
  }

  // Mapping block
  const map: { [k: string]: Node } = {};
  let i = start;
  while (i < lines.length && lines[i].indent === indent) {
    const line = lines[i];
    const colon = line.text.indexOf(':');
    if (colon === -1) throw new Error(`yaml: expected key at "${line.text}"`);
    const key = line.text.slice(0, colon).trim();
    const inline = parseValue(line.text.slice(colon + 1));
    if (inline !== undefined) {
      map[key] = inline;
      i++;
      continue;
    }
    // value on child lines (nested map or sequence)
    const childIndent = i + 1 < lines.length ? lines[i + 1].indent : indent;
    const [child, next] = build(lines, i + 1, childIndent);
    map[key] = child;
    i = next;
  }
  return [map, i];
}

export function parseYaml(src: string): Node {
  const lines = tokenize(src);
  if (lines.length === 0) return {};
  const [node] = build(lines, 0, lines[0].indent);
  return node;
}
