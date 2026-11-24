/**
 * Ogg Opus (RFC 3533 and RFC 7845) written by hand. The browser's audio encoder gives bare Opus packets; a file that an
 * `<audio>` element can play, seek and change the speed of needs them in a container. Ogg is the smallest one that works:
 * a few bytes per page, no index to build. Pure functions, no browser APIs, so the format is tested byte for byte.
 */

export interface OpusPacket {
  data: Uint8Array;
  /** How many samples at 48 kHz this packet holds (an Opus granule is always counted at 48 kHz, whatever the input rate). */
  samples48k: number;
}

export interface OggOptions {
  /** The rate the audio was recorded at, written into the header for information. */
  inputRate: number;
  /** Samples at 48 kHz the decoder drops from the start (the encoder's look-ahead). Default 312. */
  preSkip?: number;
  serial?: number;
  vendor?: string;
}

export const DEFAULT_PRE_SKIP = 312;
const PACKETS_PER_PAGE = 50;

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let r = i << 24;
      for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
      crcTable[i] = r >>> 0;
    }
  }
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) crc = ((crc << 8) ^ crcTable[((crc >>> 24) ^ bytes[i]!) & 0xff]!) >>> 0;
  return crc >>> 0;
}

const text = (s: string) => new TextEncoder().encode(s);

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The segment table of one packet: runs of 255, then the remainder (a packet that is a multiple of 255 ends with a 0). */
function lacing(length: number): number[] {
  const table = Array<number>(Math.floor(length / 255)).fill(255);
  table.push(length % 255);
  return table;
}

function page(headerType: number, granule: bigint, serial: number, sequence: number, packets: Uint8Array[]): Uint8Array {
  const table = packets.flatMap((p) => lacing(p.length));
  if (table.length > 255) throw new Error("An Ogg page holds at most 255 segments.");
  const header = new Uint8Array(27 + table.length);
  const view = new DataView(header.buffer);
  header.set(text("OggS"), 0);
  header[4] = 0; // version
  header[5] = headerType;
  view.setBigUint64(6, granule, true);
  view.setUint32(14, serial, true);
  view.setUint32(18, sequence, true);
  view.setUint32(22, 0, true); // checksum, filled in below
  header[26] = table.length;
  header.set(table, 27);
  const whole = concat([header, ...packets]);
  new DataView(whole.buffer).setUint32(22, crc32(whole), true);
  return whole;
}

/** The first Opus packet header (`OpusHead`). */
export function opusHead(inputRate: number, preSkip: number, channels = 1): Uint8Array {
  const head = new Uint8Array(19);
  const view = new DataView(head.buffer);
  head.set(text("OpusHead"), 0);
  head[8] = 1; // version
  head[9] = channels;
  view.setUint16(10, preSkip, true);
  view.setUint32(12, inputRate, true);
  view.setInt16(16, 0, true); // output gain
  head[18] = 0; // channel mapping family 0: mono or stereo
  return head;
}

function opusTags(vendor: string): Uint8Array {
  const name = text(vendor);
  const tags = new Uint8Array(8 + 4 + name.length + 4);
  const view = new DataView(tags.buffer);
  tags.set(text("OpusTags"), 0);
  view.setUint32(8, name.length, true);
  tags.set(name, 12);
  view.setUint32(12 + name.length, 0, true); // no comments
  return tags;
}

/** Wrap Opus packets in an Ogg file. At least one packet is needed. */
export function buildOggOpus(packets: OpusPacket[], options: OggOptions): Uint8Array {
  if (packets.length === 0) throw new Error("There are no Opus packets to write.");
  const serial = options.serial ?? 0x4c4f5331; // "LOS1"
  const preSkip = options.preSkip ?? DEFAULT_PRE_SKIP;
  const pages: Uint8Array[] = [];
  let sequence = 0;
  pages.push(page(0x02, 0n, serial, sequence++, [opusHead(options.inputRate, preSkip)]));
  pages.push(page(0x00, 0n, serial, sequence++, [opusTags(options.vendor ?? "learning-os")]));
  let granule = BigInt(preSkip);
  for (let from = 0; from < packets.length; ) {
    // A page holds at most 255 segments, so a page of long packets is shorter.
    let segments = 0;
    let to = from;
    while (to < packets.length && to - from < PACKETS_PER_PAGE && segments + lacing(packets[to]!.data.length).length <= 255) {
      segments += lacing(packets[to]!.data.length).length;
      to++;
    }
    if (to === from) throw new Error("An Opus packet is too long for an Ogg page.");
    const chunk = packets.slice(from, to);
    for (const p of chunk) granule += BigInt(p.samples48k);
    pages.push(page(to === packets.length ? 0x04 : 0x00, granule, serial, sequence++, chunk.map((p) => p.data)));
    from = to;
  }
  return concat(pages);
}

export interface ParsedOgg {
  head: { channels: number; preSkip: number; inputRate: number };
  vendor: string;
  /** Audio packets, in order. */
  packets: Uint8Array[];
  /** The granule position of each audio page. */
  granules: bigint[];
  pages: number;
}


/** Read a file written by `buildOggOpus`: checks every page's checksum and order. Used by tests and by the browser self-check. */
export function parseOggOpus(bytes: Uint8Array): ParsedOgg {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pagePackets: Uint8Array[][] = [];
  const granules: bigint[] = [];
  let at = 0;
  while (at < bytes.length) {
    if (String.fromCharCode(...bytes.subarray(at, at + 4)) !== "OggS") throw new Error("Not an Ogg page.");
    const count = bytes[at + 26]!;
    const table = bytes.subarray(at + 27, at + 27 + count);
    const end = at + 27 + count + table.reduce((n, s) => n + s, 0);
    if (end > bytes.length) throw new Error("The Ogg file is cut short.");
    if (view.getUint32(at + 18, true) !== pagePackets.length) throw new Error("Ogg pages are out of order.");
    const copy = bytes.slice(at, end);
    const copyView = new DataView(copy.buffer);
    const stored = copyView.getUint32(22, true);
    copyView.setUint32(22, 0, true);
    if (crc32(copy) !== stored) throw new Error("An Ogg page failed its checksum.");
    // Every packet this writer makes ends on the page it starts on, so a segment under 255 closes a packet.
    const here: Uint8Array[] = [];
    let offset = at + 27 + count;
    let length = 0;
    for (const s of table) {
      length += s;
      if (s < 255) {
        here.push(bytes.slice(offset, offset + length));
        offset += length;
        length = 0;
      }
    }
    pagePackets.push(here);
    granules.push(view.getBigUint64(at + 6, true));
    at = end;
  }
  if (pagePackets.length < 3) throw new Error("The Ogg file has no audio.");
  const head = pagePackets[0]![0]!;
  const tags = pagePackets[1]![0]!;
  if (String.fromCharCode(...head.subarray(0, 8)) !== "OpusHead") throw new Error("The first packet is not OpusHead.");
  const headView = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const tagView = new DataView(tags.buffer, tags.byteOffset, tags.byteLength);
  return {
    head: { channels: head[9]!, preSkip: headView.getUint16(10, true), inputRate: headView.getUint32(12, true) },
    vendor: new TextDecoder().decode(tags.subarray(12, 12 + tagView.getUint32(8, true))),
    packets: pagePackets.slice(2).flat(),
    granules: granules.slice(2),
    pages: pagePackets.length,
  };
}
