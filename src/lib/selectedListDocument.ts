import { Capacitor, registerPlugin } from '@capacitor/core';
import { eligibleDocumentLocation, type ListLocation } from '@/lib/listLocation';

export interface DocumentItem extends ListLocation {
  id: string;
  name: string;
  updated_at?: string | null;
  notes?: string | null;
  rating?: number | null;
  rating_manual?: string | number | null;
  user_id?: string;
  added_by?: string;
}

export interface DocumentOptions {
  notes: boolean;
  ratings: boolean;
  addresses: boolean;
}

export const privateDetailsOff: DocumentOptions = { notes: false, ratings: false, addresses: false };

export function selectedDocument(title: string, items: DocumentItem[], viewer: string, options: DocumentOptions) {
  const lines = items.map((item) => {
    const mine = (item.added_by ?? item.user_id) === viewer;
    const location = mine && options.addresses && !item.appleFilled?.address
      ? item.address?.trim()
      : eligibleDocumentLocation(item);
    const notes = mine && options.notes ? item.notes?.trim() : null;
    const rating = mine && options.ratings ? item.rating_manual ?? item.rating : null;
    return { id: item.id, name: item.name, details: [
      location, rating != null && `Rating: ${rating}`, notes && `Notes: ${notes}`,
    ].filter((value): value is string => typeof value === 'string' && !!value) };
  });
  return { title, count: `${lines.length} selected ${lines.length === 1 ? 'item' : 'items'}`, lines };
}

export type SelectedDocument = ReturnType<typeof selectedDocument>;

export function selectedDocumentText(doc: SelectedDocument) {
  return [doc.title, doc.count, '', ...doc.lines.flatMap((item, index) => [
    `${index + 1}. ${item.name}`, ...item.details.map((detail) => `   ${detail}`), '',
  ])].join('\n').trimEnd();
}

export async function selectedDocumentPdf(document: SelectedDocument): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF();
  pdf.setProperties({ title: document.title });
  let y = 18;
  const write = (text: string, size: number, bold = false, indent = 0) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    const height = size / 2.4;
    const append = (draw: () => void) => {
      if (y > 279) { pdf.addPage(); y = 18; }
      draw();
      y += height;
    };
    const width = 176 - indent;
    // Standard PDF fonts cover Latin accents. Use platform fallback fonts for
    // remaining scripts so the shared document preserves the saved spelling.
    if ([...text].some((char) => char.codePointAt(0)! > 255) && typeof window !== 'undefined') {
      const canvas = window.document.createElement('canvas');
      const pxPerMm = 8;
      canvas.width = Math.floor(width * pxPerMm);
      canvas.height = Math.ceil(height * pxPerMm);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const font = `${bold ? 'bold ' : ''}${size * 2.65}px system-ui, sans-serif`;
        ctx.font = font;
        const rows: string[] = [];
        for (const paragraph of text.split('\n')) {
          let line = '';
          for (const char of paragraph) {
            if (line && ctx.measureText(line + char).width > canvas.width - 4) { rows.push(line); line = ''; }
            line += char;
          }
          rows.push(line);
        }
        for (const row of rows) append(() => {
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#111';
          ctx.font = font;
          ctx.textBaseline = 'top';
          ctx.fillText(row, 0, 0);
          pdf.addImage(canvas, 'PNG', 17 + indent, y - height * 0.7, width, height, undefined, 'FAST');
        });
        return;
      }
    }
    for (const line of pdf.splitTextToSize(text, width) as string[]) append(() => pdf.text(line, 17 + indent, y));
  };
  write(document.title, 21, true);
  write(document.count, 11);
  y += 5;
  document.lines.forEach((line, index) => {
    write(`${index + 1}. ${line.name}`, 12, true);
    line.details.forEach((detail) => write(detail, 10, false, 4));
    y += 2;
  });
  return pdf.output('blob');
}

const nativeShare = registerPlugin<{ sharePdf(data: { name: string; base64: string }): Promise<{ shared: boolean }> }>('AfiyeatDocumentShare');
export const selectedPdfName = (title: string) => `${title.replace(/[^\p{Letter}\p{Number} -]/gu, '').trim().slice(0, 70) || 'Afiyeat list'}.pdf`;

export const usesNativePdfShare = () => Capacitor.getPlatform() === 'ios';

export async function shareSelectedPdf(file: File) {
  if (usesNativePdfShare()) {
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.readAsDataURL(file);
    });
    await nativeShare.sharePdf({ name: file.name, base64 });
    return;
  }
  const url = URL.createObjectURL(file);
  const anchor = window.document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  window.document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
