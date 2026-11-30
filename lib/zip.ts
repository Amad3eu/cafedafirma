/**
 * Acrescenta um arquivo a um .zip já pronto, sem recompactar o resto.
 *
 * Usado para entregar a extensão "já conectada": o servidor pega o zip
 * estático de `public/` e põe um `config.json` com o endereço do site. Só o
 * necessário do formato (PKWARE APPNOTE): o diretório central é reescrito com
 * a entrada nova no fim, que vai sem compressão (método 0).
 */

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const END_MIN = 22;
const FLAG_UTF8 = 0x0800;

let crcTable: Uint32Array | null = null;

export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function findEnd(zip: Buffer): number {
  const stop = Math.max(0, zip.length - END_MIN - 0xffff);
  for (let i = zip.length - END_MIN; i >= stop; i--) {
    if (zip.readUInt32LE(i) === SIG_END) return i;
  }
  throw new Error("Arquivo .zip inválido: fim do diretório central não encontrado.");
}

export type ZipEntryInfo = { name: string; offset: number; record: Buffer };

/** Lista as entradas do diretório central (nome, posição e o registro bruto). */
export function listZipEntries(zip: Buffer): ZipEntryInfo[] {
  const end = findEnd(zip);
  const count = zip.readUInt16LE(end + 10);
  const cdOffset = zip.readUInt32LE(end + 16);
  const entries: ZipEntryInfo[] = [];
  let pos = cdOffset;
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(pos) !== SIG_CENTRAL) {
      throw new Error("Arquivo .zip inválido: registro do diretório central corrompido.");
    }
    const nameLength = zip.readUInt16LE(pos + 28);
    const extraLength = zip.readUInt16LE(pos + 30);
    const commentLength = zip.readUInt16LE(pos + 32);
    const size = 46 + nameLength + extraLength + commentLength;
    entries.push({
      name: zip.toString("utf8", pos + 46, pos + 46 + nameLength),
      offset: zip.readUInt32LE(pos + 42),
      record: zip.subarray(pos, pos + size),
    });
    pos += size;
  }
  return entries;
}

/** Lê o conteúdo de uma entrada gravada sem compressão (como as que este módulo cria). */
export function readStoredEntry(zip: Buffer, name: string): Buffer | null {
  const entry = listZipEntries(zip).find((item) => item.name === name);
  if (!entry) return null;
  const method = entry.record.readUInt16LE(10);
  if (method !== 0) throw new Error(`${name} está comprimido (método ${method}).`);
  const size = entry.record.readUInt32LE(20);
  const local = entry.offset;
  if (zip.readUInt32LE(local) !== SIG_LOCAL) throw new Error("Cabeçalho local inválido.");
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  return zip.subarray(start, start + size);
}

/**
 * Devolve um novo zip com `name` = `data`. Se já existir uma entrada com esse
 * nome, ela sai do diretório central (a nova vale).
 */
export function addFileToZip(zip: Buffer, name: string, data: Buffer, now = new Date()): Buffer {
  const end = findEnd(zip);
  const cdOffset = zip.readUInt32LE(end + 16);
  const comment = zip.subarray(end + END_MIN, end + END_MIN + zip.readUInt16LE(end + 20));
  const kept = listZipEntries(zip).filter((entry) => entry.name !== name);

  const nameBytes = Buffer.from(name, "utf8");
  const crc = crc32(data);
  const { time, date } = dosDateTime(now);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(SIG_LOCAL, 0);
  local.writeUInt16LE(20, 4); // versão necessária
  local.writeUInt16LE(FLAG_UTF8, 6);
  local.writeUInt16LE(0, 8); // sem compressão
  local.writeUInt16LE(time, 10);
  local.writeUInt16LE(date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  local.writeUInt16LE(0, 28);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(SIG_CENTRAL, 0);
  central.writeUInt16LE((3 << 8) | 20, 4); // feito em Unix, versão 2.0
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(FLAG_UTF8, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt16LE(time, 12);
  central.writeUInt16LE(date, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt32LE((0o100644 << 16) >>> 0, 38); // -rw-r--r--
  central.writeUInt32LE(cdOffset, 42); // o arquivo novo entra onde começava o diretório

  const body = zip.subarray(0, cdOffset);
  const newCentral = Buffer.concat([
    ...kept.map((entry) => entry.record),
    central,
    nameBytes,
  ]);
  const newCdOffset = cdOffset + local.length + nameBytes.length + data.length;

  const endRecord = Buffer.alloc(END_MIN);
  endRecord.writeUInt32LE(SIG_END, 0);
  endRecord.writeUInt16LE(kept.length + 1, 8);
  endRecord.writeUInt16LE(kept.length + 1, 10);
  endRecord.writeUInt32LE(newCentral.length, 12);
  endRecord.writeUInt32LE(newCdOffset, 16);
  endRecord.writeUInt16LE(comment.length, 20);

  return Buffer.concat([body, local, nameBytes, data, newCentral, endRecord, comment]);
}
