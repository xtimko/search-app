import yauzl from 'yauzl'

// Лёгкое чтение .xlsx из Google Sheets. Файлы бывают по 50–70 МБ, но почти весь
// вес — фото: открываем zip с диска и распаковываем только нужные части, поэтому
// память не растёт вместе с размером файла.

const MAX_XML = 60 * 1024 * 1024
const MAX_IMAGE = 30 * 1024 * 1024

export interface SheetImage { row: number; col: string; rows: number; media: string } // row с 1, rows — сколько строк накрывает
export interface Sheet {
  name: string
  rows: Map<number, Map<string, string>> // номер строки → колонка → значение
  imageUrls: Map<number, string> // =IMAGE("…") по строкам
  images: SheetImage[]
}

export class Workbook {
  private constructor(private zip: yauzl.ZipFile, private entries: Map<string, yauzl.Entry>) {}

  static open(file: string): Promise<Workbook> {
    return new Promise((resolve, reject) => {
      yauzl.open(file, { lazyEntries: true, autoClose: false }, (err, zip) => {
        if (err || !zip) return reject(err ?? new Error('файл не открылся'))
        const entries = new Map<string, yauzl.Entry>()
        zip.on('entry', (e: yauzl.Entry) => { entries.set(e.fileName, e); zip.readEntry() })
        zip.on('end', () => resolve(new Workbook(zip, entries)))
        zip.on('error', reject)
        zip.readEntry()
      })
    })
  }

  close() { this.zip.close() }

  read(name: string, max = MAX_IMAGE): Promise<Buffer | null> {
    const entry = this.entries.get(name)
    if (!entry) return Promise.resolve(null)
    if (entry.uncompressedSize > max) return Promise.reject(new Error(`слишком большой файл внутри таблицы: ${name}`))
    return new Promise((resolve, reject) => {
      this.zip.openReadStream(entry, (err, stream) => {
        if (err || !stream) return reject(err)
        const parts: Buffer[] = []
        stream.on('data', (c: Buffer) => parts.push(c))
        stream.on('end', () => resolve(Buffer.concat(parts)))
        stream.on('error', reject)
      })
    })
  }

  private async xml(name: string): Promise<string> {
    return (await this.read(name, MAX_XML))?.toString('utf8') ?? ''
  }

  private async rels(part: string): Promise<Map<string, string>> {
    const dir = part.slice(0, part.lastIndexOf('/'))
    const xml = await this.xml(`${dir}/_rels/${part.slice(dir.length + 1)}.rels`)
    const out = new Map<string, string>()
    for (const [tag] of xml.matchAll(/<Relationship [^>]*>/g)) {
      const id = attr(tag, 'Id')
      const target = attr(tag, 'Target')
      if (id && target) out.set(id, resolvePath(dir, target))
    }
    return out
  }

  // Читает вкладки по именам.
  async sheets(names: string[]): Promise<Sheet[]> {
    const wb = await this.xml('xl/workbook.xml')
    const wbRels = await this.rels('xl/workbook.xml')
    const shared = [...(await this.xml('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textOf(m[1] ?? ''))
    const out: Sheet[] = []
    for (const [tag] of wb.matchAll(/<sheet [^>]*>/g)) {
      const name = decode(attr(tag, 'name') ?? '')
      if (!names.some((n) => n.trim() === name.trim())) continue
      const part = wbRels.get(attr(tag, 'r:id') ?? '')
      if (part) out.push(await this.sheet(name, part, shared))
    }
    return out
  }

  private async sheet(name: string, part: string, shared: string[]): Promise<Sheet> {
    const xml = await this.xml(part)
    const rows: Sheet['rows'] = new Map()
    const imageUrls: Sheet['imageUrls'] = new Map()
    const sharedUrls = new Map<string, string>() // общая формула: url только в первой ячейке
    const heights = new Map<number, number>()
    const defHt = Number(attr(xml.match(/<sheetFormatPr[^>]*>/)?.[0] ?? '', 'defaultRowHeight')) || 15.75

    for (const m of xml.matchAll(/<row ([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const r = Number(attr(` ${m[1]}`, 'r'))
      const ht = Number(attr(` ${m[1]}`, 'ht'))
      if (ht) heights.set(r, ht)
      if (!m[2]) continue
      const cells = new Map<string, string>()
      for (const c of m[2].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        if (!c[2]) continue
        const col = (attr(` ${c[1]}`, 'r') ?? '').replace(/\d+/g, '')
        const f = c[2].match(/<f([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/)
        if (f) {
          const si = attr(f[1], 'si')
          const url = decode(f[2] ?? '').match(/IMAGE\(\s*"(https:\/\/[^"]+)"/i)?.[1] ?? (si ? sharedUrls.get(si) : undefined)
          if (url) { imageUrls.set(r, url); if (si) sharedUrls.set(si, url); continue }
        }
        const type = attr(` ${c[1]}`, 't')
        if (type === 'e') continue // #REF! и прочие ошибки
        const v = c[2].match(/<v>([\s\S]*?)<\/v>/)?.[1]
        const value = type === 's' ? shared[Number(v)] : type === 'inlineStr' ? textOf(c[2]) : decode(v ?? '')
        const clean = value?.replace(/[\s\u00a0]+/g, ' ').trim()
        if (clean) cells.set(col, clean)
      }
      if (cells.size) rows.set(r, cells)
    }

    const images: SheetImage[] = []
    for (const [, drawing] of await this.rels(part)) {
      if (!/\/drawing\d+\.xml$/.test(drawing)) continue
      const media = await this.rels(drawing)
      for (const [a] of (await this.xml(drawing)).matchAll(/<xdr:(?:one|two)CellAnchor[\s\S]*?<\/xdr:(?:one|two)CellAnchor>/g)) {
        let row = Number(a.match(/<xdr:from>[\s\S]*?<xdr:row>(\d+)</)?.[1]) + 1
        // Фото, прицепленное к нижнему краю строки, на экране стоит уже в следующей.
        const off = Number(a.match(/<xdr:from>[\s\S]*?<xdr:rowOff>(\d+)</)?.[1]) || 0
        if (off / 12700 / (heights.get(row) ?? defHt) > 0.5) row++
        const col = String.fromCharCode(65 + Number(a.match(/<xdr:from>[\s\S]*?<xdr:col>(\d+)</)?.[1] ?? 0))
        const target = media.get(a.match(/r:embed="([^"]+)"/)?.[1] ?? '')
        if (!row || !target) continue
        const cy = Number(a.match(/<xdr:ext [^>]*cy="(\d+)"/)?.[1]) || 0
        images.push({ row, col, rows: cy / 12700 / (heights.get(row) ?? defHt), media: target })
      }
    }
    return { name, rows, imageUrls, images }
  }
}

function attr(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
}

function resolvePath(dir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = dir.split('/')
  for (const p of target.split('/')) p === '..' ? parts.pop() : parts.push(p)
  return parts.join('/')
}

function textOf(xml: string): string {
  return [...xml.matchAll(/<t(?: [^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1])).join('')
}

function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}
