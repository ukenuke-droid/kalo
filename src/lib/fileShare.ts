// Hand a generated file to the user: the iOS share sheet (→ Save to Files, AirDrop, Mail…) when
// the browser can share files, otherwise a regular download.
export interface OutFile {
  name: string;
  /** MIME type, e.g. application/json or text/csv. */
  type: string;
  text: string;
}

/**
 * - 'shared' / 'downloaded': the file went out.
 * - 'cancelled': the user closed the share sheet.
 * - 'needs-tap': the browser refused to open the share sheet because too much time passed since
 *   the tap (Safari allows a share only right after a user gesture). Call again from a new tap.
 */
export type SaveOutcome = 'shared' | 'downloaded' | 'cancelled' | 'needs-tap';

function errorName(err: unknown): string {
  return err instanceof Error || err instanceof DOMException ? err.name : '';
}

export async function shareOrDownload(out: OutFile): Promise<SaveOutcome> {
  const file = new File([out.text], out.name, { type: out.type });
  if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: out.name });
      return 'shared';
    } catch (err) {
      const name = errorName(err);
      if (name === 'AbortError') return 'cancelled';
      if (name === 'NotAllowedError') return 'needs-tap';
      console.error('Share failed; downloading instead', err);
    }
  }
  download(file);
  return 'downloaded';
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  // Give the browser time to start reading the file before releasing it.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Read a picked file's text (File.text() with a FileReader fallback for older WebKit). */
export function readFileText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsText(file);
  });
}
