
// lib/attachments.ts
// Browser-only helpers
// Image compression, text-file reading and QR decoding for Scan / Ask inputs.

/** Shrinks a picked / pasted / camera image to a JPEG data-URL small enough to upload. */
export async function compressImage(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image load failed'));
      el.src = url;
    });

    let edge = 1280;
    let quality = 0.85;
    let out = '';

    for (let i = 0; i < 4; i++) {
      const scale = Math.min(1, edge / Math.max(img.width, img.height));

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));

      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      out = canvas.toDataURL('image/jpeg', quality);

      if (out.length <= 3_000_000) break;

      edge = Math.round(edge * 0.75);
      quality = Math.max(0.6, quality - 0.1);
    }

    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const TEXT_EXT =
  /\.(txt|md|csv|tsv|json|xml|html?|eml|log|js|jsx|ts|tsx|py|java|c|cpp|cs|go|rb|php|sh|sql|yml|yaml|ini|env|css)$/i;

export const MAX_FILE_CHARS = 30000;

export function isTextLikeFile(file: File): boolean {
  return (
    file.type.startsWith('text/') ||
    /json|xml|javascript|x-sh|yaml|message\/rfc822/.test(file.type) ||
    TEXT_EXT.test(file.name)
  );
}

export interface TextAttachment {
  name: string;
  text: string;
  truncated: boolean;
}

export async function readTextFile(file: File): Promise<TextAttachment> {
  let text = await file.text();

  text = text.replace(/\u0000/g, '').trim();

  const truncated = text.length > MAX_FILE_CHARS;

  return {
    name: file.name,
    text: truncated ? text.slice(0, MAX_FILE_CHARS) : text,
    truncated,
  };
}

/** Looks for a QR code in an image data-URL. Returns its text, or null. */
export async function decodeQr(dataUrl: string): Promise<string | null> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('image load failed'));
    el.src = dataUrl;
  });

  const { default: jsQR } = await import('jsqr');

  // Try the full image, then bigger / smaller versions.
  // This helps detect small QR codes in large photos.
  for (const maxEdge of [1280, 800, 1800]) {
    const scale = maxEdge / Math.max(img.width, img.height);

    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;

    const ctx = canvas.getContext('2d', {
      willReadFrequently: true,
    });

    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, w, h);

    const data = ctx.getImageData(0, 0, w, h);

    const code = jsQR(data.data, w, h, {
      inversionAttempts: 'attemptBoth',
    });

    if (code?.data) return code.data.trim();
  }

  return null;
}

// ── PDF and Word documents ───────────────────────────────────────────────

export function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

export function isDocxFile(file: File): boolean {
  return (
    /\.docx$/i.test(file.name) ||
    file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

function clip(name: string, raw: string): TextAttachment {
  const text = raw
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const truncated = text.length > MAX_FILE_CHARS;

  return {
    name,
    text: truncated ? text.slice(0, MAX_FILE_CHARS) : text,
    truncated,
  };
}

/**
 * Reads a PDF in the browser.
 *
 * Returns its text; if the PDF is a scan (no text layer),
 * it returns the first page as an image instead so the vision model can read it.
 */
export async function readPdf(
  file: File
): Promise<{ attachment?: TextAttachment; pageImage?: string }> {
  const pdfjs = await import('pdfjs-dist');

  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
  });

  const doc = await loadingTask.promise;

  try {
    let text = '';

    const pages = Math.min(doc.numPages, 15);

    // Extract text from up to 15 pages.
    for (let i = 1; i <= pages && text.length < MAX_FILE_CHARS; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();

      text +=
        content.items
          .map((it: any) =>
            'str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : ''
          )
          .join('') + '\n\n';
    }

    const att = clip(file.name, text);

    // PDF contains readable text.
    if (att.text.length >= 20) {
      return { attachment: att };
    }

    // Scanned PDF → render first page as an image.
    const page = await doc.getPage(1);

    const base = page.getViewport({ scale: 1 });

    const viewport = page.getViewport({
      scale: Math.min(2, 1400 / Math.max(base.width, base.height)),
    });

    const canvas = document.createElement('canvas');

    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);

    const ctx = canvas.getContext('2d');

    if (!ctx) return {};

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    } as any).promise;

    return {
      pageImage: canvas.toDataURL('image/jpeg', 0.85),
    };
  } finally {
    // Correct cleanup: destroy the PDF loading task.
    await loadingTask.destroy();
  }
}

export async function readDocx(file: File): Promise<TextAttachment> {
  // @ts-ignore - mammoth ships a browser bundle without bundled types
  const mammoth: any = await import('mammoth/mammoth.browser');

  const api = mammoth.default ?? mammoth;

  const { value } = await api.extractRawText({
    arrayBuffer: await file.arrayBuffer(),
  });

  return clip(file.name, String(value ?? ''));
}
