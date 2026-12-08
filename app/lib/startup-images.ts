/**
 * Launch screens iOS shows while the home-screen app starts. iOS only uses them
 * when the app is opened from the home screen, never in a browser tab, and
 * reads them when the app is added to the home screen.
 *
 * iOS picks the image whose media query matches the phone exactly, so there is
 * one per iPhone screen size. `scripts/generate-startup-images.ts` draws them.
 */

/** iPhone screen sizes in CSS pixels, portrait, with their pixel ratio. */
export const STARTUP_SCREENS = [
  { width: 440, height: 956, ratio: 3 }, // 16 Pro Max, 17 Pro Max
  { width: 430, height: 932, ratio: 3 }, // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  { width: 428, height: 926, ratio: 3 }, // 12 Pro Max, 13 Pro Max, 14 Plus
  { width: 420, height: 912, ratio: 3 }, // Air
  { width: 414, height: 896, ratio: 3 }, // XS Max, 11 Pro Max
  { width: 414, height: 896, ratio: 2 }, // XR, 11
  { width: 414, height: 736, ratio: 3 }, // 8 Plus
  { width: 402, height: 874, ratio: 3 }, // 16 Pro, 17, 17 Pro
  { width: 393, height: 852, ratio: 3 }, // 14 Pro, 15, 15 Pro, 16
  { width: 390, height: 844, ratio: 3 }, // 12, 12 Pro, 13, 13 Pro, 14, 16e
  { width: 375, height: 812, ratio: 3 }, // X, XS, 11 Pro, 12 mini, 13 mini
  { width: 375, height: 667, ratio: 2 }, // 8, SE (2nd and 3rd generation)
] as const;

export type StartupScreen = (typeof STARTUP_SCREENS)[number];

export const startupImagePath = ({ width, height, ratio }: StartupScreen) =>
  `/startup/${width * ratio}x${height * ratio}.png`;

export const startupImageLinks = () =>
  STARTUP_SCREENS.map((screen) => ({
    rel: "apple-touch-startup-image",
    href: startupImagePath(screen),
    media: `(device-width: ${screen.width}px) and (device-height: ${screen.height}px) and (-webkit-device-pixel-ratio: ${screen.ratio}) and (orientation: portrait)`,
  }));
