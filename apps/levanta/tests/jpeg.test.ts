import jpeg from "jpeg-js";
import { describe, expect, it } from "vitest";
import { withoutMetadata } from "../src/logic/jpeg.ts";

const [width, height] = [16, 16];
const plain = new Uint8Array(
  jpeg.encode({ width, height, data: new Uint8Array(width * height * 4).fill(120) }, 80).data,
);
const segment = (marker: number, body: string): number[] => {
  const bytes = [...new TextEncoder().encode(body)];
  return [0xff, marker, (bytes.length + 2) >> 8, (bytes.length + 2) & 255, ...bytes];
};
const add = (...segments: number[][]) =>
  Uint8Array.from([...plain.subarray(0, 2), ...segments.flat(), ...plain.subarray(2)]);
/** What goes in front of every photo: an EXIF block that only says "upright". */
const upright = Uint8Array.from([
  ...plain.subarray(0, 2),
  ...[0xff, 0xe1, 0, 34, ...new TextEncoder().encode("Exif\0\0MM"), 0, 42, 0, 0, 0, 8],
  ...[0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0],
  ...plain.subarray(2),
]);
const text = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);

describe("a JPEG without location (AC-D5)", () => {
  it("takes out EXIF, XMP, IPTC and comments", () => {
    const photo = add(
      segment(0xe1, "Exif\0\0 GPSLatitude -33.45"),
      segment(0xe1, "http://ns.adobe.com/xap/1.0/\0 GPSLongitude"),
      segment(0xed, "Photoshop 3.0 Santiago"),
      segment(0xfe, "comentario"),
    );
    expect(text(photo)).toContain("GPSLatitude");
    const clean = withoutMetadata(photo);
    expect(text(clean)).not.toMatch(/GPS|Santiago|comentario/);
    expect(clean).toEqual(upright);
  });

  it("the picture is the same", () => {
    const pixels = (bytes: Uint8Array) => jpeg.decode(bytes, { useTArray: true }).data;
    expect(pixels(withoutMetadata(add(segment(0xe1, "Exif\0\0x"))))).toEqual(pixels(plain));
  });

  it("keeps the colour profile", () => {
    const profile = add(segment(0xe2, "ICC_PROFILE"));
    expect(text(withoutMetadata(profile))).toContain("ICC_PROFILE");
  });

  it("refuses what is not a whole JPEG", () => {
    expect(() => withoutMetadata(new Uint8Array([1, 2, 3]))).toThrow("not a JPEG");
    expect(() => withoutMetadata(new Uint8Array())).toThrow("not a JPEG");
    expect(() => withoutMetadata(add(segment(0xe1, "Exif")).subarray(0, 6))).toThrow("broken JPEG");
    expect(() => withoutMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1]))).toThrow(
      "broken",
    );
  });
});

it("cleaning it twice is cleaning it once", () => {
  expect(withoutMetadata(withoutMetadata(plain))).toEqual(upright);
});

describe("only upright photos are kept", () => {
  /** An EXIF block with nothing but the orientation. */
  const turned = (orientation: number, little: boolean) => {
    const block = new DataView(new ArrayBuffer(32));
    [..."Exif\0\0"].forEach((letter, i) => block.setUint8(i, letter.charCodeAt(0)));
    block.setUint16(6, little ? 0x4949 : 0x4d4d);
    block.setUint16(8, 42, little);
    block.setUint32(10, 8, little);
    block.setUint16(14, 1, little);
    block.setUint16(16, 0x0112, little);
    block.setUint16(18, 3, little);
    block.setUint32(20, 1, little);
    block.setUint16(24, orientation, little);
    return add([0xff, 0xe1, 0, 34, ...new Uint8Array(block.buffer)]);
  };

  it.each([
    ["upside down", 3],
    ["on its right side", 6],
    ["on its left side", 8],
    ["mirrored", 2],
  ])("refuses one %s that still has to be turned", (_, orientation) => {
    expect(() => withoutMetadata(turned(orientation, true))).toThrow("not upright");
    expect(() => withoutMetadata(turned(orientation, false))).toThrow("not upright");
  });

  it("one that is already upright goes on, with a mark that only says so", () => {
    expect(withoutMetadata(turned(1, true))).toEqual(upright);
    // Some phones write 0: they do not know.
    expect(withoutMetadata(turned(0, false))).toEqual(upright);
  });
});
