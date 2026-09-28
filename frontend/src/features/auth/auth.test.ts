import { describe, expect, it } from "vitest";
import { displayNumber, formatNational, fullNumber, nationalDigits } from "./phone";
import { isSafeNext } from "./session";

describe("phone numbers", () => {
  it("keeps the 9 national digits from typed or pasted input", () => {
    expect(nationalDigits("90 123 45 67")).toBe("901234567");
    expect(nationalDigits("+998 (90) 123-45-67")).toBe("901234567");
    expect(nationalDigits("998901234567")).toBe("901234567");
    expect(nationalDigits("9012345678999")).toBe("901234567");
  });

  it("groups digits as they are read aloud", () => {
    expect(formatNational("9")).toBe("9");
    expect(formatNational("90123")).toBe("90 123");
    expect(formatNational("901234567")).toBe("90 123 45 67");
    expect(fullNumber("901234567")).toBe("+998901234567");
    expect(displayNumber("+998901234567")).toBe("+998 90 123 45 67");
  });
});

describe("return path after sign-in", () => {
  it("accepts only paths inside the app", () => {
    expect(isSafeNext("/jobs/12?tab=fit")).toBe(true);
    expect(isSafeNext("//evil.example")).toBe(false);
    expect(isSafeNext("/\\evil.example")).toBe(false);
    expect(isSafeNext("https://evil.example")).toBe(false);
    expect(isSafeNext(undefined)).toBe(false);
  });
});
