import { fromBufferPromise } from 'yauzl';

export const zipLimits = {notes: 500, entries: 5_000, fileBytes: 5 * 1024 * 1024, totalBytes: 60 * 1024 * 1024};
/** A problem the person can solve. Anything else that fails means the file is damaged. */
export class ZipProblem extends Error {}

/** XML files of a ZIP, in memory and only by their own names: folders inside the ZIP are never used as a path. */
export async function xmlFiles(raw: Buffer): Promise<{files: {name: string; bytes: Buffer}[]; ignored: number}> {
  try {
    const zip = await fromBufferPromise(raw), files: {name: string; bytes: Buffer}[] = []; let ignored = 0, seen = 0, total = 0;
    for await (const entry of zip.eachEntry()) {
      if (++seen > zipLimits.entries) throw new ZipProblem('O ZIP tem arquivos demais. Separe em ZIPs menores.');
      const name = entry.fileName.split('/').at(-1)!.replace(/[\\\0]/g, '');
      // Folders and the copies that macOS adds are not files of the person.
      if (!name || entry.fileName.startsWith('__MACOSX/')) continue;
      if (!/\.xml$/i.test(name)) { ignored++; continue; }
      if (entry.isEncrypted()) throw new ZipProblem('O ZIP tem senha. Envie um ZIP sem senha.');
      if (files.length >= zipLimits.notes) throw new ZipProblem(`O ZIP tem mais de ${zipLimits.notes} XMLs. Separe em ZIPs menores.`);
      total += entry.uncompressedSize;
      if (entry.uncompressedSize > zipLimits.fileBytes || total > zipLimits.totalBytes) throw new ZipProblem('Os XMLs do ZIP são grandes demais. Separe em ZIPs menores.');
      // The reader stops when the content does not match the size declared, so the limits above hold.
      const chunks: Buffer[] = [];
      for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk as Buffer);
      files.push({name: name.slice(-180), bytes: Buffer.concat(chunks)});
    }
    if (!files.length) throw new ZipProblem('O ZIP não tem nenhum XML.');
    return {files, ignored};
  } catch (error) {
    if (error instanceof ZipProblem) throw error;
    throw new ZipProblem('Não foi possível abrir o ZIP. Confira se o arquivo não está danificado.');
  }
}
