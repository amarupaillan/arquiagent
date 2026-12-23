const UPRIGHT = 1;
const ORIENTATION = 0x0112;

/** What an EXIF block says about how to turn the photo, 1 to 8. Without it, or with 0, it is upright. */
function orientationIn(block: Uint8Array): number {
  if (String.fromCharCode(...block.subarray(0, 6)) !== "Exif\0\0") return UPRIGHT;
  const tiff = block.subarray(6);
  const little = tiff[0] === 0x49;
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  if (tiff.length < 8) return UPRIGHT;
  const list = view.getUint32(4, little);
  if (list + 2 > tiff.length) return UPRIGHT;
  const entries = view.getUint16(list, little);
  for (let i = 0; i < entries; i++) {
    const entry = list + 2 + i * 12;
    if (entry + 12 > tiff.length) break;
    if (view.getUint16(entry, little) === ORIENTATION) return view.getUint16(entry + 8, little);
  }
  return UPRIGHT;
}

/**
 * An EXIF block with one thing in it: the photo is upright. Without it, whoever makes the 3D does
 * not know, and one upside down gives a mirrored room.
 */
const IS_UPRIGHT = Uint8Array.from([
  ...[0xff, 0xe1, 0, 34],
  ...[0x45, 0x78, 0x69, 0x66, 0, 0], // "Exif"
  ...[0x4d, 0x4d, 0, 42, 0, 0, 0, 8], // big end first; the list starts 8 bytes from here
  ...[0, 1], // one entry: orientation, one short number, 1
  ...[0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, UPRIGHT, 0, 0],
  ...[0, 0, 0, 0], // and no other list
]);

/**
 * The same JPEG without EXIF, XMP, IPTC or comments, which is where a location, the phone's name and
 * the time go. It is done by hand, on the bytes that are saved, so it does not depend on what each
 * phone writes. The only mark it leaves is its own, that the photo is upright, so one that still has
 * to be turned is refused.
 */
export function withoutMetadata(jpeg: Uint8Array): Uint8Array {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("not a JPEG");
  const kept: Uint8Array[] = [jpeg.subarray(0, 2), IS_UPRIGHT];
  let at = 2;
  for (;;) {
    if (jpeg[at] !== 0xff) throw new Error("broken JPEG");
    const marker = jpeg[at + 1];
    if (marker === undefined) throw new Error("broken JPEG");
    if (marker === 0xff) {
      at++;
      continue;
    }
    // Start of the image itself: from here on it is copied whole.
    if (marker === 0xda) {
      kept.push(jpeg.subarray(at));
      break;
    }
    const size = ((jpeg[at + 2] ?? 0) << 8) | (jpeg[at + 3] ?? 0);
    const end = at + 2 + size;
    if (size < 2 || end > jpeg.length) throw new Error("broken JPEG");
    // APP1 to APP15 and comments, except the colour profile (APP2) and Adobe's colour mark (APP14).
    const metadata =
      (marker >= 0xe1 && marker <= 0xef && marker !== 0xe2 && marker !== 0xee) || marker === 0xfe;
    if (!metadata) kept.push(jpeg.subarray(at, end));
    else if (marker === 0xe1 && orientationIn(jpeg.subarray(at + 4, end)) > UPRIGHT) {
      throw new Error("the photo is not upright");
    }
    at = end;
  }
  const clean = new Uint8Array(kept.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of kept) {
    clean.set(part, offset);
    offset += part.length;
  }
  return clean;
}
