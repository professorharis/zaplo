// app/api/extract-file/route.ts
import zlib from "node:zlib";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_EXTRACTED_CHARS = 24_000;

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "xml", "html", "htm",
  "eml", "log", "js", "jsx", "ts", "tsx", "py", "java", "c", "cpp",
  "cs", "go", "rb", "php", "sh", "sql", "yml", "yaml", "css", "ini", "env",
]);

function getExt(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function finalizeText(raw: string): { text: string; truncated: boolean } {
  const normalized = raw
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    text: normalized.slice(0, MAX_EXTRACTED_CHARS),
    truncated: normalized.length > MAX_EXTRACTED_CHARS,
  };
}

// ==================================================
// DOCX EXTRACTOR (pure Node.js ZIP + XML parser)
// ==================================================

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

function readZipEntries(buf: Buffer, targetNames: RegExp): Map<string, Buffer> {
  const files = new Map<string, Buffer>();

  let eocd = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) return files;

  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const cdEnd = Math.min(buf.length, cdOffset + cdSize);

  let pos = cdOffset;
  while (pos + 46 <= cdEnd && buf.readUInt32LE(pos) === 0x02014b50) {
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);

    const nameStart = pos + 46;
    const entryName = buf.toString("utf8", nameStart, nameStart + nameLen);
    pos = nameStart + nameLen + extraLen + commentLen;

    if (!targetNames.test(entryName)) continue;
    if (localHeaderOffset + 30 > buf.length) continue;
    if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const lhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    if (dataStart + compSize > buf.length) continue;

    const compressed = buf.subarray(dataStart, dataStart + compSize);
    try {
      if (method === 0) {
        files.set(entryName, compressed);
      } else if (method === 8) {
        files.set(entryName, zlib.inflateRawSync(compressed));
      }
    } catch {
      // Skip corrupted ZIP entry
    }
  }

  return files;
}

function xmlToText(xml: string): string {
  const out: string[] = [];
  const tokenRe =
    /(<\/w:p>|<w:br\b[^>]*\/?>|<w:cr\b[^>]*\/?>|<w:tab\b[^>]*\/?>|<\/w:tc>|<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>)/gi;

  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(xml))) {
    const full = m[1];
    if (m[2] !== undefined) {
      out.push(decodeXmlEntities(m[2]));
    } else if (/^<\/w:p>/i.test(full) || /^<w:(?:br|cr)\b/i.test(full)) {
      out.push("\n");
    } else if (/^<w:tab\b/i.test(full) || /^<\/w:tc>/i.test(full)) {
      out.push("\t");
    }
  }
  return out.join("");
}

function extractDocxText(buf: Buffer): { text: string; truncated: boolean } {
  const entries = readZipEntries(
    buf,
    /^word\/(document|header\d*|footer\d*)\.xml$/i
  );
  const parts: string[] = [];

  const mainDoc = entries.get("word/document.xml");
  if (mainDoc) {
    parts.push(xmlToText(mainDoc.toString("utf8")));
  }
  for (const [name, data] of entries.entries()) {
    if (name !== "word/document.xml") {
      const txt = xmlToText(data.toString("utf8")).trim();
      if (txt) parts.push(txt);
    }
  }

  return finalizeText(parts.join("\n\n"));
}

// ==================================================
// PDF EXTRACTOR (pdf-parse -> pdfjs-dist -> built-in)
// ==================================================

function decodePdfLiteral(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    i++;
    if (i >= raw.length) break;
    const esc = raw[i];
    if (esc === "n") out += "\n";
    else if (esc === "r") out += "\r";
    else if (esc === "t") out += "\t";
    else if (esc === "b") out += "\b";
    else if (esc === "f") out += "\f";
    else if (esc === "(" || esc === ")" || esc === "\\") out += esc;
    else if (esc === "\r" && raw[i + 1] === "\n") i++;
    else if (esc === "\n" || esc === "\r") {
      // Line continuation
    } else if (/[0-7]/.test(esc)) {
      let oct = esc;
      if (/[0-7]/.test(raw[i + 1] || "")) oct += raw[++i];
      if (/[0-7]/.test(raw[i + 1] || "")) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else {
      out += esc;
    }
  }
  return out;
}

function decodeHexPairString(hex: string): string {
  let decoded = "";
  for (let i = 0; i + 4 <= hex.length; i += 4) {
    decoded += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
  }
  if (!decoded && hex.length === 2) {
    decoded = String.fromCharCode(parseInt(hex, 16));
  }
  return decoded;
}

function decodeHexToUnicode(
  hex: string,
  cmap4: Map<string, string>,
  cmap2: Map<string, string>
): string {
  const clean = hex.replace(/\s+/g, "").toLowerCase();
  if (!clean) return "";

  if (clean.startsWith("feff") && clean.length >= 8) {
    let u16 = "";
    for (let i = 4; i + 4 <= clean.length; i += 4) {
      u16 += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
    }
    return u16;
  }

  // Decode glyph-by-glyph so one unmapped glyph never discards the whole word/line
  if (cmap4.size > 0 && clean.length % 4 === 0) {
    let mapped = "";
    let hits = 0;
    for (let i = 0; i < clean.length; i += 4) {
      const key = clean.slice(i, i + 4);
      const val = cmap4.get(key);
      if (val !== undefined) {
        mapped += val;
        hits++;
      } else {
        const code = parseInt(key, 16);
        if (code >= 32 && code <= 126) mapped += String.fromCharCode(code);
      }
    }
    if (hits > 0 && mapped) return mapped;
  }

  if (cmap2.size > 0 && clean.length % 2 === 0) {
    let mapped = "";
    let hits = 0;
    for (let i = 0; i < clean.length; i += 2) {
      const key = clean.slice(i, i + 2);
      const val = cmap2.get(key);
      if (val !== undefined) {
        mapped += val;
        hits++;
      } else {
        const code = parseInt(key, 16);
        if (code >= 32 && code <= 126) mapped += String.fromCharCode(code);
      }
    }
    if (hits > 0 && mapped) return mapped;
  }

  let out = "";
  for (let i = 0; i + 2 <= clean.length; i += 2) {
    const code = parseInt(clean.slice(i, i + 2), 16);
    if (code >= 32 || code === 9 || code === 10) {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function parseToUnicodeCMap(
  text: string,
  cmap4: Map<string, string>,
  cmap2: Map<string, string>
) {
  const put = (keyHex: string, val: string) => {
    const k = keyHex.toLowerCase();
    if (k.length === 4) cmap4.set(k, val);
    else if (k.length === 2) cmap2.set(k, val);
  };

  const bfCharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfCharRe.exec(text))) {
    const pairRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let p: RegExpExecArray | null;
    while ((p = pairRe.exec(m[1]))) {
      const decoded = decodeHexPairString(p[2]);
      if (decoded) put(p[1], decoded);
    }
  }

  const bfRangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfRangeRe.exec(text))) {
    const rangeRe =
      /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]+)\])/g;
    let r: RegExpExecArray | null;
    while ((r = rangeRe.exec(m[1]))) {
      const start = parseInt(r[1], 16);
      const end = parseInt(r[2], 16);
      const pad = r[1].length;
      if (end - start > 512) continue;

      if (r[3]) {
        let dst = parseInt(r[3], 16);
        for (let c = start; c <= end; c++, dst++) {
          put(c.toString(16).padStart(pad, "0"), String.fromCharCode(dst));
        }
      } else if (r[4]) {
        const arrHex = [...r[4].matchAll(/<([0-9a-fA-F]+)>/g)].map((x) => x[1]);
        for (let c = start, idx = 0; c <= end && idx < arrHex.length; c++, idx++) {
          const decoded = decodeHexPairString(arrHex[idx]);
          if (decoded) put(c.toString(16).padStart(pad, "0"), decoded);
        }
      }
    }
  }
}

function extractTextFromPdfContent(
  content: string,
  cmap4: Map<string, string>,
  cmap2: Map<string, string>
): string {
  const chunks: string[] = [];
  const btRe = /\bBT\b([\s\S]*?)\bET\b/g;
  let bt: RegExpExecArray | null;

  while ((bt = btRe.exec(content))) {
    const block = bt[1];
    let i = 0;
    const len = block.length;
    let inArray = false;

    const readLiteral = (): string => {
      i++;
      let depth = 1;
      let raw = "";
      while (i < len && depth > 0) {
        const ch = block[i];
        if (ch === "\\") {
          raw += ch + (block[i + 1] ?? "");
          i += 2;
          continue;
        }
        if (ch === "(") depth++;
        else if (ch === ")") {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        raw += ch;
        i++;
      }
      return decodePdfLiteral(raw);
    };

    const readHex = (): string => {
      i++;
      const start = i;
      while (i < len && block[i] !== ">") i++;
      const hex = block.slice(start, i);
      if (block[i] === ">") i++;
      return decodeHexToUnicode(hex, cmap4, cmap2);
    };

    const items: string[] = [];
    while (i < len) {
      const ch = block[i];
      if (ch === "[") {
        inArray = true;
        i++;
      } else if (ch === "]") {
        inArray = false;
        i++;
      } else if (ch === "(") {
        items.push(readLiteral());
      } else if (ch === "<" && block[i + 1] !== "<") {
        items.push(readHex());
      } else if (inArray && (ch === "-" || (ch >= "0" && ch <= "9"))) {
        const start = i;
        i++;
        while (i < len && /[0-9.]/.test(block[i])) i++;
        const kern = Number(block.slice(start, i));
        if (Number.isFinite(kern) && kern <= -150) {
          items.push(" ");
        }
      } else if (block.startsWith("TJ", i) || block.startsWith("Tj", i)) {
        if (items.length > 0) {
          chunks.push(items.join(""));
          items.length = 0;
        }
        i += 2;
      } else if (ch === "'" || ch === '"') {
        if (items.length > 0) {
          chunks.push("\n" + items.join(""));
          items.length = 0;
        }
        i += 1;
      } else if (
        block.startsWith("T*", i) ||
        block.startsWith("Td", i) ||
        block.startsWith("TD", i)
      ) {
        if (items.length > 0) {
          chunks.push(items.join(""));
          items.length = 0;
        }
        chunks.push("\n");
        i += 2;
      } else if (block.startsWith("Tm", i)) {
        chunks.push("\n");
        i += 2;
      } else {
        i++;
      }
    }
    if (items.length > 0) chunks.push(items.join(""));
    chunks.push("\n");
  }

  return chunks.join("");
}

async function extractPdfText(
  buf: Buffer
): Promise<{ text: string; truncated: boolean }> {
  // 1) Optional pdf-parse if installed
  try {
    const dynamicRequire = new Function("m", "return require(m)") as (
      m: string
    ) => any;
    const pdfParse = dynamicRequire("pdf-parse");
    const parsed = await pdfParse(buf);
    if (parsed?.text && parsed.text.trim().length > 0) {
      return finalizeText(parsed.text);
    }
  } catch {
    // Not installed or failed; try next
  }

  // 2) Optional pdfjs-dist (already installed in many Next.js setups)
  try {
    const dynamicImport = new Function("m", "return import(m)") as (
      m: string
    ) => Promise<any>;
    const pdfjs = await dynamicImport("pdfjs-dist/legacy/build/pdf.mjs").catch(
      () => dynamicImport("pdfjs-dist")
    );
    if (pdfjs?.getDocument) {
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(buf),
        useSystemFonts: true,
        disableFontFace: true,
        isEvalSupported: false,
        verbosity: 0,
      });
      const pdfDoc = await loadingTask.promise;
      const pages: string[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p++) {
        const page = await pdfDoc.getPage(p);
        const tc = await page.getTextContent();
        const pageText = (tc.items as any[])
          .map((it) => (typeof it?.str === "string" ? it.str : ""))
          .join(" ");
        if (pageText.trim()) pages.push(pageText);
      }
      await pdfDoc.destroy?.();
      const res = finalizeText(pages.join("\n\n"));
      if (res.text) return res;
    }
  } catch {
    // Fallback to built-in Node zlib PDF extractor
  }

  // 3) Built-in stream decompressor + ToUnicode CMap + BT/ET extractor
  const latin1 = buf.toString("latin1");
  const streams: string[] = [];
  const cmap4 = new Map<string, string>();
  const cmap2 = new Map<string, string>();

  let pos = 0;
  while (pos < latin1.length) {
    const sIdx = latin1.indexOf("stream", pos);
    if (sIdx === -1) break;

    // Must not match inside "endstream" or "/ObjStm"
    if (sIdx > 0 && /[A-Za-z0-9]/.test(latin1[sIdx - 1])) {
      pos = sIdx + 6;
      continue;
    }

    let dataStart = sIdx + 6;
    while (latin1[dataStart] === " ") dataStart++;

    if (latin1[dataStart] === "\r" && latin1[dataStart + 1] === "\n") {
      dataStart += 2;
    } else if (latin1[dataStart] === "\n" || latin1[dataStart] === "\r") {
      dataStart += 1;
    } else {
      pos = sIdx + 6;
      continue;
    }

    const eIdx = latin1.indexOf("endstream", dataStart);
    if (eIdx === -1) break;

    const dictWindow = latin1.slice(Math.max(0, sIdx - 600), sIdx);
    const isFlate = /\/FlateDecode|\bFl\b/.test(dictWindow);
    const rawSlice = buf.subarray(dataStart, eIdx);

    let decoded = "";
    if (isFlate) {
      try {
        decoded = zlib.inflateSync(rawSlice).toString("latin1");
      } catch {
        try {
          decoded = zlib.inflateRawSync(rawSlice).toString("latin1");
        } catch {
          decoded = "";
        }
      }
    } else {
      decoded = rawSlice.toString("latin1");
    }

    if (decoded) {
      if (decoded.includes("beginbfchar") || decoded.includes("beginbfrange")) {
        parseToUnicodeCMap(decoded, cmap4, cmap2);
      }
      if (decoded.includes("BT")) {
        streams.push(decoded);
      }
    }

    pos = eIdx + 9;
  }

  const extracted = streams
    .map((s) => extractTextFromPdfContent(s, cmap4, cmap2))
    .join("\n");

  return finalizeText(extracted);
}

// ==================================================
// POST HANDLER
// ==================================================

export async function POST(req: Request) {
  try {
    const formData = await req.formData().catch(() => null);
    const file = formData?.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "No file provided." },
        { status: 400 }
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        { error: "The selected file is empty." },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "File size must be under 10 MB." },
        { status: 413 }
      );
    }

    const name = file.name || "file";
    const ext = getExt(name);
    const mime = (file.type || "").toLowerCase();
    const buf = Buffer.from(await file.arrayBuffer());

    let result: { text: string; truncated: boolean } = {
      text: "",
      truncated: false,
    };

    if (ext === "pdf" || mime === "application/pdf") {
      result = await extractPdfText(buf);
      if (!result.text) {
        return NextResponse.json(
          {
            error:
              "Could not extract selectable text from this PDF (it may be scanned or image-only). Try uploading a screenshot/image instead.",
          },
          { status: 422 }
        );
      }
    } else if (
      ext === "docx" ||
      mime ===
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ) {
      result = extractDocxText(buf);
      if (!result.text) {
        return NextResponse.json(
          { error: "Could not extract readable text from this DOCX file." },
          { status: 422 }
        );
      }
    } else if (ext === "doc" || mime === "application/msword") {
      return NextResponse.json(
        {
          error:
            "Legacy .doc format is not supported. Please save as .docx or .pdf and try again.",
        },
        { status: 415 }
      );
    } else if (TEXT_EXTENSIONS.has(ext) || mime.startsWith("text/")) {
      result = finalizeText(
        new TextDecoder("utf-8", { fatal: false }).decode(buf)
      );
      if (!result.text) {
        return NextResponse.json(
          { error: "This text file has no readable content." },
          { status: 422 }
        );
      }
    } else {
      return NextResponse.json(
        {
          error:
            "Unsupported file format. Please upload a PDF, DOCX, or text file.",
        },
        { status: 415 }
      );
    }

    return NextResponse.json({
      name,
      text: result.text,
      truncated: result.truncated,
      chars: result.text.length,
    });
  } catch (error) {
    console.error("extract-file error:", error);
    return NextResponse.json(
      { error: "Failed to process file. Please try again." },
      { status: 500 }
    );
  }
}