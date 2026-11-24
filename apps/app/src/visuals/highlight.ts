export type TokenKind = "kw" | "str" | "com" | "num" | "plain";
export interface Token {
  kind: TokenKind;
  text: string;
}

const KEYWORDS = new Set(
  (
    "const let var function return if else for while do break continue switch case default new class extends import export from async await try catch finally throw typeof instanceof of in null undefined true false this " +
    "def elif lambda pass None True False and or not is with as yield global del raise except print " +
    "int float double char void long short bool boolean string struct enum static public private protected final fn pub mut impl use mod let match func package go defer select SELECT FROM WHERE INSERT UPDATE DELETE JOIN GROUP ORDER BY LIMIT"
  ).split(" "),
);

const HASH_COMMENT = new Set(["python", "bash"]);

/** A small tokenizer for display only: strings, comments, numbers and keywords. The result is rendered as React text nodes, never as HTML. */
export function tokenizeLine(line: string, language: string): Token[] {
  const out: Token[] = [];
  const lineComment = HASH_COMMENT.has(language) ? "#" : language === "sql" ? "--" : "//";
  let i = 0;
  let plain = "";
  const flush = () => {
    if (plain) out.push({ kind: "plain", text: plain });
    plain = "";
  };
  while (i < line.length) {
    const rest = line.slice(i);
    if (rest.startsWith(lineComment)) {
      flush();
      out.push({ kind: "com", text: rest });
      break;
    }
    const ch = line[i]!;
    if (ch === '"' || ch === "'" || ch === "`") {
      flush();
      let j = i + 1;
      while (j < line.length && line[j] !== ch) j += line[j] === "\\" ? 2 : 1;
      out.push({ kind: "str", text: line.slice(i, Math.min(j + 1, line.length)) });
      i = j + 1;
      continue;
    }
    const num = /^\d[\d_]*(\.\d+)?/.exec(rest);
    if (num && !/\w/.test(line[i - 1] ?? "")) {
      flush();
      out.push({ kind: "num", text: num[0] });
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z_]\w*/.exec(rest);
    if (word) {
      if (KEYWORDS.has(word[0])) {
        flush();
        out.push({ kind: "kw", text: word[0] });
      } else plain += word[0];
      i += word[0].length;
      continue;
    }
    plain += ch;
    i++;
  }
  flush();
  return out;
}
