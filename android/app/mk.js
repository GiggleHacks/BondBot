const sharp = require('sharp');
(async () => {
  const src = '/w/icon-512.png', bg = { r: 10, g: 10, b: 10, alpha: 1 };
  const big = await sharp(src).resize(1024, 1024, { kernel: 'nearest' }).toBuffer();
  await sharp(big).toFile('assets/icon-only.png');
  const fg = await sharp(src).resize(680, 680, { kernel: 'nearest' }).toBuffer();
  await sharp({ create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: fg, gravity: 'center' }]).png().toFile('assets/icon-foreground.png');
  await sharp({ create: { width: 1024, height: 1024, channels: 3, background: bg } }).png().toFile('assets/icon-background.png');
  const sp = await sharp(src).resize(560, 560, { kernel: 'nearest' }).toBuffer();
  await sharp({ create: { width: 2732, height: 2732, channels: 3, background: bg } }).composite([{ input: sp, gravity: 'center' }]).png().toFile('assets/splash.png');
  await sharp('assets/splash.png').toFile('assets/splash-dark.png');
})();
