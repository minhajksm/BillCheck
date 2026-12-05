// Draws the app's own icons from the FairCare mark (the prototype's .logo:
// two ruled bill lines over a marigold band, in a 34-unit box whose drawn
// part spans x 6..28, y 9..27) into app/assets/images, replacing the Expo
// template's placeholders. Same mark as the Play listing icon (assets.html).
// Run from the repository root: node docs/play-store/render-app-icons.js
// Rebuild the app afterwards (npx expo prebuild --clean) to pick them up.
const path = require('path');
const { chromium } = require('playwright');

const INDIGO = '#2e3a8c';
const MARIGOLD = '#f2a71b';
const OUT = path.join(__dirname, '..', '..', 'app', 'assets', 'images');

const mark = (lines, band, bandOpacity = 0.9) => `
  <rect x="8" y="9" width="18" height="2" fill="${lines}" />
  <rect x="8" y="15" width="18" height="2" fill="${lines}" />
  <rect x="6" y="21" width="22" height="6" rx="2" fill="${band}" opacity="${bandOpacity}" />`;

// Adaptive icon layers are 108dp squares, of which launchers may show as
// little as a 66dp circle. A 48.5-unit view keeps the mark's corners inside
// that circle.
const ADAPTIVE_VIEW = '-7.25 -6.25 48.5 48.5';

const icons = [
  {
    // Android 7 and older, and anywhere without adaptive icons. Full square,
    // as on the Play listing.
    file: 'icon.png',
    size: [1024, 1024],
    svg: `<svg viewBox="-2 -1 38 38"><rect x="-2" y="-1" width="38" height="38" fill="${INDIGO}" />${mark('#fff', MARIGOLD)}</svg>`,
  },
  {
    file: 'android-icon-background.png',
    size: [512, 512],
    svg: `<svg viewBox="0 0 1 1"><rect width="1" height="1" fill="${INDIGO}" /></svg>`,
  },
  {
    file: 'android-icon-foreground.png',
    size: [512, 512],
    svg: `<svg viewBox="${ADAPTIVE_VIEW}">${mark('#fff', MARIGOLD)}</svg>`,
  },
  {
    // Android 13 themed icons: the launcher recolours it and reads only the
    // alpha, so the band is solid.
    file: 'android-icon-monochrome.png',
    size: [432, 432],
    svg: `<svg viewBox="${ADAPTIVE_VIEW}">${mark('#fff', '#fff', 1)}</svg>`,
  },
  {
    // On the indigo splash background (app.json), cropped to the mark.
    file: 'splash-icon.png',
    size: [440, 360],
    svg: `<svg viewBox="6 9 22 18">${mark('#fff', MARIGOLD)}</svg>`,
  },
  {
    // Expo web. The tile itself, as the app's Logo component draws it.
    file: 'favicon.png',
    size: [48, 48],
    svg: `<svg viewBox="0 0 34 34"><rect width="34" height="34" rx="7" fill="${INDIGO}" />${mark('#fff', MARIGOLD)}</svg>`,
  },
];

(async () => {
  const browser = await chromium.launch();
  for (const { file, size, svg } of icons) {
    const [width, height] = size;
    const page = await browser.newPage({ viewport: { width, height } });
    const sized = svg.replace(
      '<svg ',
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" `,
    );
    await page.setContent(`<body style="margin:0;background:transparent">${sized}</body>`);
    await page.locator('svg').screenshot({ path: path.join(OUT, file), omitBackground: true });
    await page.close();
  }
  await browser.close();
})();
