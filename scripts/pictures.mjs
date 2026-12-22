/**
 * The app icons and the link-preview picture, drawn from public/icon.svg and
 * a frame of the real game. Run by hand; the pictures are committed. Needs
 * Playwright on the machine (not a dependency of the game):
 *
 *   NODE_PATH=$(npm root -g) node scripts/pictures.mjs icons
 *   NODE_PATH=$(npm root -g) node scripts/pictures.mjs og <frame.png>
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)('playwright')
const [what, frame] = process.argv.slice(2)
const data = (file, type) => `data:${type};base64,${readFileSync(file).toString('base64')}`

const browser = await chromium.launch()
const page = await browser.newPage()

async function shoot(html, width, height, path, type = 'png') {
  await page.setViewportSize({ width, height })
  await page.setContent(`<style>*{margin:0;box-sizing:border-box}body{width:${width}px;height:${height}px;overflow:hidden}</style>${html}`)
  await page.evaluate('document.fonts.ready')
  await page.screenshot({ path, type, omitBackground: type === 'png', ...(type === 'jpeg' ? { quality: 90 } : {}) })
}

if (what === 'icons') {
  const svg = readFileSync('public/icon.svg', 'utf8')
  // iPhones round the corners themselves, and Android crops a maskable icon to its middle 80%.
  const square = svg.replace(' rx="96"', '')
  const maskable = square.replace('id="shock" transform="', 'id="shock" transform="translate(51 51) scale(0.8) ')
  const size = (s, px) => s.replace('<svg ', `<svg width="${px}" height="${px}" style="display:block" `)
  await shoot(size(square, 180), 180, 180, 'public/icon-180.png')
  await shoot(size(svg, 192), 192, 192, 'public/icon-192.png')
  await shoot(size(svg, 512), 512, 512, 'public/icon-512.png')
  await shoot(size(maskable, 512), 512, 512, 'public/icon-maskable-512.png')
} else if (what === 'og' && frame) {
  const font = data('node_modules/@fontsource/kanit/files/kanit-latin-800-italic.woff2', 'font/woff2')
  const text = data('node_modules/@fontsource/overpass/files/overpass-latin-700-normal.woff2', 'font/woff2')
  await shoot(
    `<style>
      @font-face{font-family:Kanit;src:url(${font})}@font-face{font-family:Overpass;src:url(${text})}
      body{background:#dccdb0;position:relative}
      img{position:absolute;right:0;top:0;width:840px;height:630px;clip-path:polygon(120px 0,100% 0,100% 100%,0 100%)}
      i{position:absolute;top:0;bottom:0;transform:skewX(-10.8deg)}
      h1{position:absolute;left:44px;top:160px;padding:32px 32px 24px 30px;background:#fffdf8;color:#1b1c1f;box-shadow:inset 0 -18px 0 #ff4fb2;transform:rotate(-3deg);font:128px/.86 Kanit}
      p{position:absolute;left:54px;top:452px;width:290px;font:27px/1.3 Overpass;color:#1b1c1f}
    </style>
    <img src="${data(frame, 'image/png')}">
    <i style="left:392px;width:26px;background:#ff4fb2"></i><i style="left:422px;width:14px;background:#ff8a1f"></i><i style="left:440px;width:9px;background:#ffc83d"></i>
    <h1>BUMP<br>STOP</h1><p>Build a rally truck. Find the speed where it breaks.</p>`,
    1200, 630, 'public/og.jpg', 'jpeg',
  )
} else {
  console.error('Say icons, or og and a frame of the game.')
  process.exitCode = 1
}
await browser.close()
