// Тот же отпечаток таблицы, что считает Mac: иначе после переноса телефон решил
// бы, что изменились все таблицы сразу. Встроенный в браузер SHA-1 асинхронный, движку нужен обычный.
export function sha1(text: string): string {
  const msg = new TextEncoder().encode(text)
  const data = new Uint8Array(((msg.length + 8) >> 6) * 64 + 64)
  data.set(msg)
  data[msg.length] = 0x80
  const v = new DataView(data.buffer)
  v.setUint32(data.length - 8, Math.floor(msg.length / 0x20000000))
  v.setUint32(data.length - 4, msg.length << 3)
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]
  const w = new Int32Array(80)
  const rol = (n: number, s: number) => (n << s) | (n >>> (32 - s))
  for (let p = 0; p < data.length; p += 64) {
    for (let i = 0; i < 80; i++) w[i] = i < 16 ? v.getInt32(p + i * 4) : rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)
    let [a, b, c, d, e] = h
    for (let i = 0; i < 80; i++) {
      const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6]
      const t = (rol(a, 5) + f + e + k + w[i]) | 0
      e = d; d = c; c = rol(b, 30); b = a; a = t
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e
    for (let i = 0; i < 5; i++) h[i] |= 0
  }
  return h.map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('')
}
