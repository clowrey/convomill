// tops.js - how high a map of heights stands at the most, for eight squares in a row and for sixty-four, as far as that is known. The flat end of a cutter goes on by a small part of its width at a time, and most of
// what is under it is as low as that already, however it got there: whole stretches of a row are passed over at once. The map comes out the same, to the last bit. No page here.
export class Tops {
  constructor(nx, ny) { this.nx = nx; this.by8 = (nx >> 3) + 1; this.by64 = (nx >> 6) + 1; this.of8 = new Float32Array(this.by8 * ny).fill(Infinity); this.of64 = new Float32Array(this.by64 * ny).fill(Infinity); }
  /** the squares i0 to i1 of row j of this map down to z, where they stand higher; low: that as the map has it, Math.fround(z) */
  lower(map, j, i0, i1, z, low) {
    const { nx, of8, of64 } = this, o = j * nx, o8 = j * this.by8, o64 = j * this.by64;
    for (let i = i0; i <= i1;) {
      const g = i >> 6, all = (g << 6) + 63, last = all < nx - 1 ? all : nx - 1;
      if (of64[o64 + g] <= z) { i = last + 1; continue; }
      const whole = i === g << 6 && i1 >= last, to = i1 < last ? i1 : last;
      while (i <= to) {
        const t = i >> 3, end8 = (t << 3) + 7, end = end8 < to ? end8 : to;
        if (of8[o8 + t] <= z) { i = end8 + 1; continue; }
        let high = -Infinity;
        for (let c = o + i, e = o + end; c <= e; c++) { let h = map[c]; if (z < h) map[c] = h = low; if (h > high) high = h; }
        if (i === t << 3 && (end === end8 || end === nx - 1)) of8[o8 + t] = high;
        i = end + 1;
      }
      if (whole) this.known(o8, o64, g, last);
    }
  }
  /** what the eights of a sixty-four say together */
  known(o8, o64, g, last) { const { of8 } = this; let high = -Infinity; for (let t = o8 + (g << 3), e = o8 + (last >> 3); t <= e; t++) if (of8[t] > high) high = of8[t]; this.of64[o64 + g] = high; }
}
