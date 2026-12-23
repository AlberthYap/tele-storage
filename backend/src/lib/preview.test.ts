import { describe, test, expect, afterEach } from "bun:test";
import { encode as encodeJpeg } from "jpeg-js";
import { thumbHashToAverageRGBA } from "thumbhash";
import { fitRgba, jpegToThumbHash, fetchThumbHash } from "./preview";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function solidJpeg(width: number, height: number, [r, g, b]: [number, number, number]) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, 255], i);
  return new Uint8Array(encodeJpeg({ width, height, data }, 90).data);
}

describe("lib/preview", () => {
  test("ThumbHash is tiny and keeps the photo's colour", () => {
    const hash = jpegToThumbHash(solidJpeg(90, 60, [200, 40, 40]));
    expect(Buffer.from(hash, "base64").byteLength).toBeLessThanOrEqual(30);
    const avg = thumbHashToAverageRGBA(Buffer.from(hash, "base64"));
    expect(avg.r).toBeGreaterThan(0.6);
    expect(avg.g).toBeLessThan(0.3);
  });

  test("downscales sources larger than 100px instead of throwing", () => {
    const { width, height } = fitRgba(320, 240, new Uint8Array(320 * 240 * 4));
    expect([width, height]).toEqual([100, 75]);
    expect(() => jpegToThumbHash(solidJpeg(320, 240, [10, 120, 60]))).not.toThrow();
  });

  test("fetchThumbHash resolves to null instead of throwing when the download fails", async () => {
    process.env.BOT_TOKEN ??= "dummy-token";
    globalThis.fetch = (async (url: string | URL) =>
      String(url).includes("/getFile")
        ? new Response(JSON.stringify({ ok: true, result: { file_path: "photos/x.jpg" } }))
        : new Response("", { status: 500 })) as unknown as typeof fetch;
    expect(await fetchThumbHash("fid")).toBeNull();
  });
});
