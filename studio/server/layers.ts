import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { paint, type Assets, type Layer } from '../shared/layers'
import type { MediaInfo } from '../shared/timeline'
export async function overlayStream(
  folder: string,
  layers: Layer[],
  assets: Assets,
  m: MediaInfo,
  dest: string,
  ranges: { start: number; end: number }[],
) {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage()
    const data = (f: string) => fs.readFileSync(path.join(folder, 'art', f)).toString('base64')
    const fonts = Object.entries(assets.fonts).map(([name, f]) => [name, data(f)])
    await page.evaluate(
      async ({ fonts, width, height, fn, layers, art }) => {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')!
        for (const [name, encoded] of fonts) {
          const face = await new FontFace(name, 'url(data:font/ttf;base64,' + encoded + ')').load()
          document.fonts.add(face)
        }
        const draw = Function('return (' + fn + ')')()
        ;(window as any).framePng = async (f: number, files: Record<string, string>) => {
          const images: Record<string, HTMLImageElement> = {}
          for (const [key, src] of Object.entries(files)) {
            const img = new Image()
            img.src = 'data:image/webp;base64,' + src
            await img.decode()
            images[key] = img
          }
          draw(ctx, f < 0 ? [] : layers, art, images, f)
          return canvas.toDataURL().split(',')[1]
        }
      },
      { fonts, width: m.width, height: m.height, fn: paint.toString(), layers, art: assets.art },
    )
    const fd = fs.openSync(dest, 'w')
    try {
      let last = '',
        png: Buffer = Buffer.alloc(0)
      for (let i = 0; i < m.frames; i++) {
        const active = ranges.some((r) => i >= r.start && i < r.end)
          ? layers.filter((l) => !l.hidden && l.start <= i && i < l.end)
          : []
        const token = JSON.stringify(
          active.map((l) => [
            l.id,
            Math.min(
              i - l.start + (l.offset ?? 0),
              Math.max(l.inFrames ?? 7, l.asset ? assets.art[l.asset].frames.length : 3),
            ),
          ]),
        )
        if (token !== last) {
          const files: Record<string, string> = {}
          for (const l of active)
            if (l.asset) {
              const cells = assets.art[l.asset].frames,
                cell =
                  cells[
                    l.animation && l.animation !== 'original'
                      ? Math.floor(cells.length * 0.6)
                      : Math.min(i - l.start + (l.offset ?? 0), cells.length - 1)
                  ]
              if (cell) files[cell[0]] = data(cell[0])
            }
          png = Buffer.from(
            await page.evaluate(([f, files]) => (window as any).framePng(f, files), [active.length ? i : -1, files]),
            'base64',
          )
          last = token
        }
        fs.writeFileSync(fd, png)
      }
    } finally {
      fs.closeSync(fd)
    }
  } finally {
    await browser.close()
  }
}
