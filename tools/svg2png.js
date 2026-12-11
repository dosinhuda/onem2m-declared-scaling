// SPDX-License-Identifier: AGPL-3.0-or-later
// JXA: osascript -l JavaScript svg2png.js in.svg out.png [hệ số phóng, mặc định 3]
ObjC.import('AppKit');
function run(a) {
  const img = $.NSImage.alloc.initWithContentsOfFile(a[0]);
  if (!img || img.isNil()) return 'khong doc duoc SVG';
  const s = +(a[2] || 3), W = img.size.width * s, H = img.size.height * s;
  const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, W, H, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
  $.NSGraphicsContext.saveGraphicsState;
  $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep));
  img.drawInRectFromRectOperationFraction($.NSMakeRect(0, 0, W, H), $.NSZeroRect, $.NSCompositingOperationCopy, 1);
  $.NSGraphicsContext.restoreGraphicsState;
  rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()).writeToFileAtomically(a[1], true);
  return W + 'x' + H;
}
