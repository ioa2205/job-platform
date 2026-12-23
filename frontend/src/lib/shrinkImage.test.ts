import { afterEach, describe, expect, it, vi } from "vitest";
import { shrinkImage } from "./shrinkImage";

const MB = 1024 * 1024;
const file = (name: string, type: string, size: number) => new File([new Uint8Array(size)], name, { type });

afterEach(() => vi.unstubAllGlobals());

function browser(width: number, height: number, outputSize: number) {
  const drawn: number[][] = [];
  vi.stubGlobal("createImageBitmap", async () => ({ width, height, close: () => undefined }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect: () => undefined,
    drawImage: (_image: unknown, _x: number, _y: number, w: number, h: number) => drawn.push([w, h]),
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob([new Uint8Array(outputSize)])));
  return drawn;
}

describe("shrinkImage", () => {
  it("scales a large photo down to a JPEG that fits one request", async () => {
    const drawn = browser(4800, 3600, MB);
    const small = await shrinkImage(file("my.cv.png", "image/png", 5 * MB));
    expect([small.name, small.type, small.size]).toEqual(["my.cv.jpg", "image/jpeg", MB]);
    expect(drawn).toEqual([[2400, 1800]]);
  });

  it("leaves documents, small photos and results that are not smaller unchanged", async () => {
    browser(1000, 1000, 6 * MB);
    for (const f of [file("cv.pdf", "application/pdf", 3 * MB), file("a.jpg", "image/jpeg", MB), file("b.jpg", "image/jpeg", 3 * MB)])
      expect(await shrinkImage(f)).toBe(f);
  });

  it("sends a photo it cannot decode as it is", async () => {
    vi.stubGlobal("createImageBitmap", async () => Promise.reject(new Error("broken")));
    const f = file("broken.jpg", "image/jpeg", 3 * MB);
    expect(await shrinkImage(f)).toBe(f);
  });
});
