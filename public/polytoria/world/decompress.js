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
// SPDX-License-Identifier: AGPL-3.0-or-later AND MPL-2.0
// SPDX-FileCopyrightText: 2026 ItsWempo

// Plain-TS Zstandard (RFC 8878) and raw DEFLATE decoders with a hard output cap.
// PolyFormat.cs stores "compressed" .poly as zstd; PackedFormat.cs is a zip archive.

/** For a file that may be fine but is more than a page should take on: the card says so (poly-world-card.js). */
export const tooBig = (message) => Object.assign(new Error(message), { name: 'TooBigError' });

class Out {
	buf = new Uint8Array(65536);
	len = 0;
	max        ;
	constructor(max        ) { this.max = max; }
	reserve(n        )       {
		const need = this.len + n;
		if (need > this.max) throw tooBig('decompressed data is over the size limit');
		if (need <= this.buf.length) return;
		let size = this.buf.length;
		while (size < need) size *= 2;
		const next = new Uint8Array(Math.min(size, this.max));
		next.set(this.buf.subarray(0, this.len));
		this.buf = next;
	}
	push(b        )       { this.reserve(1); this.buf[this.len++] = b; }
	append(src            )       { this.reserve(src.length); this.buf.set(src, this.len); this.len += src.length; }
	fill(b        , n        )       { this.reserve(n); this.buf.fill(b, this.len, this.len + n); this.len += n; }
	copy(dist        , n        , floor        )       {
		if (dist <= 0 || dist > this.len - floor) throw new Error('bad back-reference');
		this.reserve(n);
		for (let i = 0; i < n; i++, this.len++) this.buf[this.len] = this.buf[this.len - dist];
	}
	done()             { return this.buf.subarray(0, this.len); }
}

const bad = (what        )        => { throw new Error('corrupt compressed data: ' + what); };
const highbit = (v        )         => 31 - Math.clz32(v);
function need(data            , end        )       { if (end > data.length) bad('truncated'); }

// ---------- DEFLATE ----------
                                                          
function buildHuff(lengths                   )       {
	const counts = new Uint16Array(16);
	const offs = new Uint16Array(16);
	const symbols = new Uint16Array(lengths.length);
	for (let i = 0; i < lengths.length; i++) counts[lengths[i]]++;
	counts[0] = 0;
	for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
	for (let i = 0; i < lengths.length; i++) if (lengths[i]) symbols[offs[lengths[i]]++] = i;
	return { counts, symbols };
}
const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

export function inflateRaw(data            , max        )             {
	const out = new Out(max);
	let pos = 0;
	const bit = ()         => {
		if (pos >= data.length * 8) bad('truncated');
		const b = (data[pos >> 3] >> (pos & 7)) & 1;
		pos++;
		return b;
	};
	const bits = (n        )         => { let v = 0; for (let i = 0; i < n; i++) v |= bit() << i; return v; };
	const decode = (h      )         => {
		let code = 0, first = 0, index = 0;
		for (let len = 1; len < 16; len++) {
			code |= bit();
			const count = h.counts[len];
			if (code - first < count) return h.symbols[index + code - first];
			index += count;
			first = (first + count) << 1;
			code <<= 1;
		}
		return bad('huffman code');
	};
	for (let final = 0; !final;) {
		final = bits(1);
		const type = bits(2);
		if (type === 0) {
			const at = (pos + 7) >> 3;
			need(data, at + 4);
			const len = data[at] | (data[at + 1] << 8);
			need(data, at + 4 + len);
			out.append(data.subarray(at + 4, at + 4 + len));
			pos = (at + 4 + len) * 8;
			continue;
		}
		if (type === 3) bad('block type');
		let lit      , dist      ;
		if (type === 1) {
			const l = new Uint8Array(288).fill(8);
			l.fill(9, 144, 256); l.fill(7, 256, 280);
			lit = buildHuff(l);
			dist = buildHuff(new Uint8Array(30).fill(5));
		} else {
			const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
			const cl = new Uint8Array(19);
			for (let i = 0; i < hclen; i++) cl[CL_ORDER[i]] = bits(3);
			const clh = buildHuff(cl);
			const l = new Uint8Array(hlit + hdist);
			for (let i = 0; i < l.length;) {
				const s = decode(clh);
				if (s < 16) { l[i++] = s; continue; }
				if (s === 16 && i === 0) bad('repeat');
				const v = s === 16 ? l[i - 1] : 0;
				let n = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
				if (i + n > l.length) bad('repeat');
				while (n--) l[i++] = v;
			}
			lit = buildHuff(l.subarray(0, hlit));
			dist = buildHuff(l.subarray(hlit));
		}
		for (;;) {
			const s = decode(lit);
			if (s === 256) break;
			if (s < 256) { out.push(s); continue; }
			const i = s - 257;
			if (i >= 29) bad('length code');
			const len = LEN_BASE[i] + bits(LEN_EXTRA[i]);
			const d = decode(dist);
			if (d >= 30) bad('distance code');
			out.copy(DIST_BASE[d] + bits(DIST_EXTRA[d]), len, 0);
		}
	}
	return out.done();
}

// ---------- Zstandard ----------
class Backward {
	pos        ;
	data            ;
	constructor(data            ) {
		if (!data.length || !data[data.length - 1]) bad('bitstream end');
		this.data = data;
		this.pos = (data.length - 1) * 8 + highbit(data[data.length - 1]);
	}
	read(n        )         {
		this.pos -= n;
		let p = this.pos, v = 0, got = 0;
		if (p < 0) { got = Math.min(-p, n); p += got; }
		while (got < n) {
			const off = p & 7, take = Math.min(8 - off, n - got);
			v += ((this.data[p >> 3] >> off) & ((1 << take) - 1)) * 2 ** got;
			got += take; p += take;
		}
		return v;
	}
}

                                                                                 
function buildFse(dist          , log        )      {
	const size = 1 << log;
	const sym = new Uint8Array(size), bits = new Uint8Array(size), base = new Uint16Array(size);
	const next           = [];
	let high = size - 1;
	dist.forEach((c, s) => { if (c === -1) { sym[high--] = s; next[s] = 1; } else next[s] = c; });
	const step = (size >> 1) + (size >> 3) + 3;
	let pos = 0;
	dist.forEach((c, s) => {
		for (let i = 0; i < c; i++) {
			sym[pos] = s;
			do pos = (pos + step) & (size - 1); while (pos > high);
		}
	});
	if (pos !== 0) bad('fse spread');
	for (let u = 0; u < size; u++) {
		const x = next[sym[u]]++;
		bits[u] = log - highbit(x);
		base[u] = (x << bits[u]) - size;
	}
	return { log, sym, bits, base };
}
const rleFse = (s        )      => ({ log: 0, sym: Uint8Array.of(s), bits: Uint8Array.of(0), base: Uint16Array.of(0) });

function readFseHeader(data            , start        , maxLog        , maxSym        )                              {
	let pos = start * 8;
	const peek = (n        )         => {
		let v = 0;
		for (let i = 0; i < n; i++) v |= (((data[(pos + i) >> 3] ?? 0) >> ((pos + i) & 7)) & 1) << i;
		return v;
	};
	const read = (n        )         => { const v = peek(n); pos += n; return v; };
	const log = read(4) + 5;
	if (log > maxLog) bad('fse accuracy');
	let remaining = (1 << log) + 1, threshold = 1 << log, nb = log + 1;
	const dist           = [];
	while (remaining > 1 && dist.length <= maxSym) {
		const max = 2 * threshold - 1 - remaining;
		const v = peek(nb);
		let count        ;
		if ((v & (threshold - 1)) < max) { count = v & (threshold - 1); pos += nb - 1; }
		else { count = v & (2 * threshold - 1); if (count >= threshold) count -= max; pos += nb; }
		count--;
		remaining -= Math.abs(count);
		dist.push(count);
		if (count === 0) {
			let r        ;
			do {
				r = read(2);
				for (let i = 0; i < r; i++) dist.push(0);
				if (dist.length > maxSym + 1) bad('fse symbols');
			} while (r === 3);
		}
		while (remaining < threshold) { nb--; threshold >>= 1; }
	}
	const end = (pos + 7) >> 3;
	if (remaining !== 1 || dist.length > maxSym + 1 || end > data.length) bad('fse header');
	return { table: buildFse(dist, log), end };
}

                                                                
function readHuffTree(data            )                                 {
	need(data, 1);
	const h = data[0];
	const w           = [];
	let size        ;
	if (h >= 128) {
		const n = h - 127;
		size = 1 + ((n + 1) >> 1);
		need(data, size);
		for (let i = 0; i < n; i++) w.push(i & 1 ? data[1 + (i >> 1)] & 15 : data[1 + (i >> 1)] >> 4);
	} else {
		size = 1 + h;
		need(data, size);
		const body = data.subarray(1, size);
		const { table: t, end } = readFseHeader(body, 0, 6, 255);
		const bs = new Backward(body.subarray(end));
		let a = bs.read(t.log), b = bs.read(t.log);
		for (;;) {
			if (w.length > 253) bad('too many weights');
			w.push(t.sym[a]);
			if (bs.pos < t.bits[a]) { w.push(t.sym[b]); break; }
			a = t.base[a] + bs.read(t.bits[a]);
			w.push(t.sym[b]);
			if (bs.pos < t.bits[b]) { w.push(t.sym[a]); break; }
			b = t.base[b] + bs.read(t.bits[b]);
		}
	}
	let sum = 0;
	for (const x of w) { if (x > 11) bad('weight'); if (x) sum += 1 << (x - 1); }
	if (!sum) bad('weights');
	const log = highbit(sum) + 1;
	const left = (1 << log) - sum;
	if (log > 11 || (left & (left - 1))) bad('weights');
	w.push(highbit(left) + 1);
	const sym = new Uint8Array(1 << log), bits = new Uint8Array(1 << log);
	let at = 0;
	for (let rank = 1; rank <= log; rank++) {
		for (let s = 0; s < w.length; s++) {
			if (w[s] !== rank) continue;
			const n = 1 << (rank - 1);
			sym.fill(s, at, at + n);
			bits.fill(log + 1 - rank, at, at + n);
			at += n;
		}
	}
	return { table: { log, sym, bits }, size };
}

function huffStream(t       , data            , out            , from        , to        )       {
	const bs = new Backward(data);
	const mask = (1 << t.log) - 1;
	let state = bs.read(t.log);
	for (let i = from; i < to; i++) {
		out[i] = t.sym[state];
		const n = t.bits[state];
		state = ((state << n) & mask) | bs.read(n);
	}
	if (bs.pos !== -t.log) bad('literal stream');
}

const LL_BASE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 40, 48, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];
const LL_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const ML_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 37, 39, 41, 43, 47, 51, 59, 67, 83, 99, 131, 259, 515, 1027, 2051, 4099, 8195, 16387, 32771, 65539];
const ML_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const LL_DEF = buildFse([4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 1, 1, 1, 1, 1, -1, -1, -1, -1], 6);
const ML_DEF = buildFse([1, 4, 3, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1, -1, -1], 6);
const OF_DEF = buildFse([1, 1, 1, 1, 1, 1, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1], 5);

                                                                                          

function zstdBlock(d            , f       , out     )       {
	need(d, 1);
	const type = d[0] & 3, fmt = (d[0] >> 2) & 3;
	let lits            , p        ;
	const le = (n        )         => { need(d, n); let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 256 + d[i]; return v; };
	if (type < 2) {
		const hs = fmt === 1 ? 2 : fmt === 3 ? 3 : 1;
		const n = hs === 1 ? le(1) >> 3 : le(hs) >> 4;
		if (n > 131072) bad('literal size');
		if (type === 0) { need(d, hs + n); lits = d.subarray(hs, hs + n); p = hs + n; }
		else { need(d, hs + 1); lits = new Uint8Array(n).fill(d[hs]); p = hs + 1; }
	} else {
		const hs = fmt < 2 ? 3 : fmt + 2;
		const sb = fmt < 2 ? 10 : fmt === 2 ? 14 : 18;
		const v = le(hs);
		const regen = Math.floor(v / 16) % 2 ** sb;
		const comp = Math.floor(v / 2 ** (4 + sb)) % 2 ** sb;
		if (regen > 131072) bad('literal size');
		need(d, hs + comp);
		let body = d.subarray(hs, hs + comp);
		if (type === 2) { const t = readHuffTree(body); f.huff = t.table; body = body.subarray(t.size); }
		const h = f.huff ?? bad('no huffman table');
		lits = new Uint8Array(regen);
		if (fmt === 0) huffStream(h, body, lits, 0, regen);
		else {
			need(body, 6);
			const seg = (regen + 3) >> 2;
			if (seg * 3 > regen) bad('literal split');
			let at = 6;
			for (let i = 0; i < 4; i++) {
				const len = i < 3 ? body[2 * i] | (body[2 * i + 1] << 8) : body.length - at;
				need(body, at + len);
				huffStream(h, body.subarray(at, at + len), lits, seg * i, i < 3 ? seg * (i + 1) : regen);
				at += len;
			}
		}
		p = hs + comp;
	}
	need(d, p + 1);
	let n = d[p++];
	if (n === 0) { out.append(lits); return; }
	if (n === 255) { need(d, p + 2); n = d[p] + (d[p + 1] << 8) + 0x7f00; p += 2; }
	else if (n >= 128) { need(d, p + 1); n = ((n - 128) << 8) + d[p++]; }
	need(d, p + 1);
	const modes = d[p++];
	if (modes & 3) bad('reserved bits');
	const table = (mode        , def     , prev                 , maxLog        , maxSym        )      => {
		if (mode === 0) return def;
		if (mode === 1) { need(d, p + 1); if (d[p] > maxSym) bad('symbol'); return rleFse(d[p++]); }
		if (mode === 2) { const r = readFseHeader(d, p, maxLog, maxSym); p = r.end; return r.table; }
		return prev ?? bad('no previous table');
	};
	const ll = f.ll = table(modes >> 6, LL_DEF, f.ll, 9, 35);
	const of = f.of = table((modes >> 4) & 3, OF_DEF, f.of, 8, 31);
	const ml = f.ml = table((modes >> 2) & 3, ML_DEF, f.ml, 9, 52);
	const bs = new Backward(d.subarray(p));
	let sl = bs.read(ll.log), so = bs.read(of.log), sm = bs.read(ml.log);
	let lit = 0;
	const rep = f.rep;
	for (let i = 0; i < n; i++) {
		const oc = of.sym[so], mc = ml.sym[sm], lc = ll.sym[sl];
		const ov = 2 ** oc + bs.read(oc);
		const mlen = ML_BASE[mc] + bs.read(ML_BITS[mc]);
		const llen = LL_BASE[lc] + bs.read(LL_BITS[lc]);
		let off        ;
		if (ov > 3) { off = ov - 3; rep[2] = rep[1]; rep[1] = rep[0]; rep[0] = off; }
		else {
			const idx = ov - 1 + (llen === 0 ? 1 : 0);
			if (idx === 0) off = rep[0];
			else {
				off = idx < 3 ? rep[idx] : rep[0] - 1;
				if (idx > 1) rep[2] = rep[1];
				rep[1] = rep[0]; rep[0] = off;
			}
		}
		if (lit + llen > lits.length) bad('literals overrun');
		out.append(lits.subarray(lit, lit + llen));
		lit += llen;
		out.copy(off, mlen, f.start);
		if (i + 1 < n) {
			sl = ll.base[sl] + bs.read(ll.bits[sl]);
			sm = ml.base[sm] + bs.read(ml.bits[sm]);
			so = of.base[so] + bs.read(of.bits[so]);
		}
		if (bs.pos < 0) bad('sequence stream');
	}
	out.append(lits.subarray(lit));
}

export function zstdDecompress(data            , max        )             {
	const out = new Out(max);
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	let p = 0;
	while (p < data.length) {
		need(data, p + 4);
		const magic = view.getUint32(p, true);
		p += 4;
		// Bytes no reader would ever show anybody.
		if ((magic & 0xfffffff0) >>> 0 === 0x184d2a50) bad('a frame to skip');
		if (magic !== 0xfd2fb528) bad('not a zstd frame');
		need(data, p + 1);
		const fhd = data[p++];
		const single = (fhd >> 5) & 1;
		if (!single) p++;
		const dictLen = [0, 1, 2, 4][fhd & 3];
		need(data, p + dictLen);
		for (let i = 0; i < dictLen; i++) if (data[p + i]) throw new Error('zstd dictionaries are not supported');
		p += dictLen + [single, 2, 4, 8][fhd >> 6];
		const frame        = { rep: [1, 4, 8], start: out.len };
		for (let last = 0; !last;) {
			need(data, p + 3);
			const h = data[p] | (data[p + 1] << 8) | (data[p + 2] << 16);
			p += 3;
			last = h & 1;
			const type = (h >> 1) & 3, size = h >> 3;
			if (size > 131072) bad('block size');
			if (type === 0) { need(data, p + size); out.append(data.subarray(p, p + size)); p += size; }
			else if (type === 1) { need(data, p + 1); out.fill(data[p++], size); }
			else if (type === 2) { need(data, p + size); zstdBlock(data.subarray(p, p + size), frame, out); p += size; }
			else bad('block type');
		}
		if ((fhd >> 2) & 1) p += 4; // content checksum is not verified
	}
	return out.done();
}
