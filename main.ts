// Fastest Phone Normalizer: normalize messy numbers to E.164, or INVALID.
// One pass per line: validate/drop an extension tail, collect digits and an
// optional leading +, then apply the prefix, calling-code, trunk and length
// rules from the brief's table of 46 calling codes.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

// calling code : trunk-0 flag : allowed national lengths
const SPEC =
  "1:0:10;20:1:8,9,10;27:1:9;30:0:10;31:1:9;32:1:8,9;33:1:9;34:0:9;" +
  "39:0:6,7,8,9,10,11;40:1:9;41:1:9;44:1:9,10;45:0:8;46:1:7,8,9;" +
  "47:0:8;48:0:9;49:1:6,7,8,9,10,11;51:1:8,9;52:0:10;55:1:10,11;" +
  "56:0:9;60:1:8,9,10;61:1:9;64:1:8,9,10;65:0:8;66:1:8,9;81:1:9,10;" +
  "82:1:8,9,10;84:1:9,10;86:1:10,11;90:1:10;91:1:10;92:1:9,10;94:1:9;" +
  "212:1:9;234:1:8,10;254:1:9;351:0:9;353:1:7,8,9;380:1:9;420:0:9;" +
  "852:0:8;886:1:8,9;966:1:9;971:1:8,9;972:1:8,9";
const TABLE = {};
for (const part of SPEC.split(";")) {
  const [code, trunk, lengths] = part.split(":");
  let mask = 0;
  for (const len of lengths.split(",")) mask |= 1 << Number(len);
  TABLE[code] = [trunk === "1", mask];
}

const isDigit = (c) => c >= 48 && c <= 57;
const isLetter = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const lower = (c) => c | 32; // ASCII letters only

// The tail starting at i must be exactly: marker, blanks, 1-6 digits, blanks.
function validExtension(line, i) {
  const n = line.length;
  let p;
  const c = line.charCodeAt(i);
  if (c === 35) {
    p = i + 1; // #
  } else if (lower(c) === 120) {
    p = i + 1; // x
  } else if (
    lower(c) === 101 && // e
    i + 2 < n &&
    lower(line.charCodeAt(i + 1)) === 120 && // x
    lower(line.charCodeAt(i + 2)) === 116 // t
  ) {
    // ext, ext. or extension
    if (
      i + 8 < n &&
      lower(line.charCodeAt(i + 3)) === 101 && // e
      lower(line.charCodeAt(i + 4)) === 110 && // n
      lower(line.charCodeAt(i + 5)) === 115 && // s
      lower(line.charCodeAt(i + 6)) === 105 && // i
      lower(line.charCodeAt(i + 7)) === 111 && // o
      lower(line.charCodeAt(i + 8)) === 110 // n
    ) {
      p = i + 9;
    } else if (line.charCodeAt(i + 3) === 46) {
      p = i + 4; // ext.
    } else {
      p = i + 3; // ext
    }
  } else {
    return false;
  }
  while (p < n && (line.charCodeAt(p) === 32 || line.charCodeAt(p) === 9)) p++;
  let digits = 0;
  while (p < n && isDigit(line.charCodeAt(p))) {
    p++;
    digits++;
  }
  if (digits < 1 || digits > 6) return false;
  while (p < n && (line.charCodeAt(p) === 32 || line.charCodeAt(p) === 9)) p++;
  return p === n;
}

function normalize(line) {
  let digits = "";
  let plus = false;
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    if (isDigit(c)) {
      digits += line[i];
    } else if (c === 43) {
      // + : only one, and no digit before it
      if (plus || digits.length > 0) return "INVALID";
      plus = true;
    } else if (
      c === 32 || c === 9 || c === 45 || c === 46 || c === 47 || c === 40 || c === 41
    ) {
      // noise: space, tab, hyphen, dot, slash, brackets
    } else if (isLetter(c) || c === 35) {
      if (!validExtension(line, i)) return "INVALID";
      break;
    } else {
      return "INVALID";
    }
  }
  if (digits.length === 0) return "INVALID";

  let d = digits;
  if (!plus) {
    if (d.startsWith("00")) {
      d = d.slice(2);
    } else if (d.startsWith("011")) {
      d = d.slice(3);
    } else if (d[0] === "0") {
      return "INVALID";
    } else if (d.length === 10 && d[0] >= "2") {
      return "+1" + d; // North American national number
    }
    // otherwise: calling code + national part, as if a + stood in front
  }

  // No calling code in the table begins with another, so this is unambiguous.
  let code;
  if (d[0] === "1") code = "1";
  else if (TABLE[d.slice(0, 2)]) code = d.slice(0, 2);
  else code = d.slice(0, 3);
  const info = TABLE[code];
  if (!info) return "INVALID";

  let national = d.slice(code.length);
  if (info[0] && national[0] === "0") national = national.slice(1); // trunk 0
  if ((info[1] & (1 << national.length)) === 0) return "INVALID";
  if (code !== "39" && national[0] === "0") return "INVALID"; // Italy keeps 0
  if (code === "1" && national[0] < "2") return "INVALID";
  return "+" + code + national;
}

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const name = readdirSync(inDir)[0];
const text = readFileSync(inDir + "/" + name, "utf8");
let lines = text === "" ? [] : text.split("\n");
if (lines.length > 0 && text.endsWith("\n")) lines.pop();
const out = new Array(lines.length);
for (let i = 0; i < lines.length; i++) {
  let line = lines[i];
  if (line.endsWith("\r")) line = line.slice(0, -1);
  out[i] = normalize(line);
}
writeFileSync(outDir + "/" + name.slice(0, -2) + "out", out.join("\n") + (out.length ? "\n" : ""));
