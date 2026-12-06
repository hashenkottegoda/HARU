import { describe, expect, it } from "vitest";
import { STORED_IMAGE_NAME, detectImageType } from "./image-type";

const bytes = (...values: (number | string)[]) =>
  Uint8Array.from(
    values.flatMap((value) =>
      typeof value === "string" ? [...value].map((char) => char.charCodeAt(0)) : [value],
    ),
  );

describe("detectImageType", () => {
  it("recognises JPEG, PNG and WebP by their first bytes", () => {
    expect(detectImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0))).toBe("jpeg");
    expect(detectImageType(bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("png");
    expect(detectImageType(bytes("RIFF", 1, 2, 3, 4, "WEBPVP8 "))).toBe("webp");
  });

  it("refuses other formats, whatever the file is called", () => {
    expect(detectImageType(bytes("GIF89a"))).toBeNull();
    expect(detectImageType(bytes("<svg xmlns="))).toBeNull();
    expect(detectImageType(bytes("<!doctype html>"))).toBeNull();
    expect(detectImageType(bytes("%PDF-1.7"))).toBeNull();
    expect(detectImageType(bytes("RIFF", 1, 2, 3, 4, "WAVE"))).toBeNull();
  });

  it("refuses files too short to hold a signature", () => {
    expect(detectImageType(bytes())).toBeNull();
    expect(detectImageType(bytes(0xff, 0xd8))).toBeNull();
    expect(detectImageType(bytes("RIFF", 1, 2))).toBeNull();
  });
});

describe("STORED_IMAGE_NAME", () => {
  it("allows only a UUID with .webp, so a stored name can't point outside the folder", () => {
    expect(STORED_IMAGE_NAME.test("0199f0aa-1234-7abc-8def-0123456789ab.webp")).toBe(true);
    for (const name of ["../.env", "a.webp", "0199f0aa-1234-7abc-8def-0123456789ab.png", ""]) {
      expect(STORED_IMAGE_NAME.test(name), name).toBe(false);
    }
  });
});
