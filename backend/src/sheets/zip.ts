import yauzl from 'yauzl'
import type { Zip } from './xlsx'

// Файлы бывают по 50–70 МБ, но почти весь вес — фото: открываем zip с диска и
// распаковываем только нужные части, память не растёт вместе с размером файла.

const MAX_XML = 60 * 1024 * 1024
const MAX_IMAGE = 30 * 1024 * 1024

export class DiskZip implements Zip {
  private constructor(private zip: yauzl.ZipFile, private entries: Map<string, yauzl.Entry>) {}

  static open(file: string): Promise<DiskZip> {
    return new Promise((resolve, reject) => {
      yauzl.open(file, { lazyEntries: true, autoClose: false }, (err, zip) => {
        if (err || !zip) return reject(err ?? new Error('файл не открылся'))
        const entries = new Map<string, yauzl.Entry>()
        zip.on('entry', (e: yauzl.Entry) => { entries.set(e.fileName, e); zip.readEntry() })
        zip.on('end', () => resolve(new DiskZip(zip, entries)))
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

  async text(name: string): Promise<string> { return (await this.read(name, MAX_XML))?.toString('utf8') ?? '' }
}
