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
    expect(text(clean)).not.toMatch(/GPS|Exif|Santiago|comentario/);
    expect(clean).toEqual(plain);
  });

  it("the picture is the same", () => {
    const back = jpeg.decode(withoutMetadata(add(segment(0xe1, "Exif\0\0x"))), { useTArray: true });
    expect(back).toEqual(jpeg.decode(plain, { useTArray: true }));
  });

  it("keeps the colour profile", () => {
    const profile = add(segment(0xe2, "ICC_PROFILE"));
    expect(withoutMetadata(profile)).toEqual(profile);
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
