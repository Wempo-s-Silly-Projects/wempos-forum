// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// The wire format of an old-forum upload (migration 0161). Shared by the
// owner's browser, which runs a reader on the backup and sends the bundle
// in pieces (src/client/desk/community-import-upload.ts), and the server,
// which stores and later drains them (api/import/upload-routes.ts,
// api/import/jobs-staged.ts). It lives next to the readers because the
// browser build copies this folder as it is (scripts/build-client.ts).
//
// Every piece is gzip. Two kinds:
//   records  JSONL, one bundle record per line:
//              {"t":"member"|"place"|"post"|"missing","v":<record>}
//            Pieces go up as seq 1, 2, 3... and are written in that order.
//   image    one picture, framed without base64:
//              <JSON header line {"n":7,"type":"image/png","size":1234}>
//              "\n"
//              <size raw bytes>
//            A picture too big for one piece goes up as a header with
//            "big":true and no bytes, so the report can say image_too_big.
//            Stored as seq IMAGE_SEQ_BASE + n. A post that carries picture n
//            has the url "stage-image:n" (the browser swaps each Discourse
//            "backup-file:" url for one, numbering pictures as it meets
//            them, so a picture used twice goes up once).
                                                                                       
                                              

/** D1 stores values up to 2 MB; keep a margin. */
export const MAX_UPLOAD_PIECE_BYTES = 1_900_000;
/** The browser closes a records piece at this much JSONL text. Kept small
 *  so one cron tick (10 ms CPU on the free plan) can unzip and parse it. */
export const RECORDS_PIECE_TEXT_BYTES = 512 * 1024;
/** Unzipped records piece the server will look at, at most. */
export const MAX_RECORDS_TEXT_BYTES = 8 * 1024 * 1024;
export const IMAGE_SEQ_BASE = 1_000_000_000;
export const MAX_IMAGE_NUMBER = 999_999_999;
export const STAGE_IMAGE_PREFIX = 'stage-image:';
/** A picture header line, at most (the rest of the piece is bytes). */
const MAX_FRAME_HEADER = 1024;
const NEWLINE = 10;

                        
                                    
                                  
                                
                                     

                              
            
               
               
                
 

/** A reader batch as JSONL lines (places and members first, as the writer
 *  needs them before the posts that use them). */
export function recordLines(batch            )           {
  return [
    ...batch.places.map((v) => JSON.stringify({ t: 'place', v })),
    ...batch.members.map((v) => JSON.stringify({ t: 'member', v })),
    ...batch.posts.map((v) => JSON.stringify({ t: 'post', v })),
    ...batch.missing.map((v) => JSON.stringify({ t: 'missing', v })),
  ];
}

export function imageSeq(n        )         {
  return IMAGE_SEQ_BASE + n;
}

/** "stage-image:7" -> 7, anything else -> null. */
export function stageImageNumber(url        )                {
  if (!url.startsWith(STAGE_IMAGE_PREFIX)) return null;
  const text = url.slice(STAGE_IMAGE_PREFIX.length);
  if (!/^\d{1,9}$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= MAX_IMAGE_NUMBER ? n : null;
}

export function encodeImageFrame(header             , bytes            )             {
  const head = new TextEncoder().encode(JSON.stringify({ n: header.n, type: header.type, size: bytes.length, ...(header.big ? { big: true } : {}) }) + '\n');
  const out = new Uint8Array(head.length + bytes.length);
  out.set(head, 0);
  out.set(bytes, head.length);
  return out;
}

/** Splits a framed picture; null when the frame is broken. */
export function decodeImageFrame(frame            )                                                    {
  const end = frame.subarray(0, MAX_FRAME_HEADER).indexOf(NEWLINE);
  if (end < 0) return null;
  let raw         ;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(frame.subarray(0, end)));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const h = raw                           ;
  const bytes = frame.subarray(end + 1);
  if (typeof h.n !== 'number' || typeof h.type !== 'string' || h.size !== bytes.length) return null;
  return { header: { n: h.n, type: h.type.slice(0, 100), size: bytes.length, ...(h.big === true ? { big: true } : {}) }, bytes };
}

async function collect(stream                            , cap        )                             {
  const reader = stream.getReader();
  const parts               = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > cap) { await reader.cancel().catch(() => undefined); return null; }
      parts.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

const streamOf = (bytes            )                             =>
  new ReadableStream            ({ start(controller) { controller.enqueue(bytes); controller.close(); } });

export async function gzipBytes(bytes            )                      {
  const out = await collect(streamOf(bytes).pipeThrough(new CompressionStream('gzip')), Number.MAX_SAFE_INTEGER);
  return out ?? new Uint8Array(0);
}

/** Unzips at most cap bytes; null when it's broken or bigger than cap. */
export function gunzipCapped(bytes            , cap        )                             {
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return Promise.resolve(null);
  return collect(streamOf(bytes).pipeThrough(new DecompressionStream('gzip')), cap);
}
