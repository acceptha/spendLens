import { describe, it, expect } from "vitest";
import { isCard, paymentBaseLabel, paymentLabel, paymentOptions } from "./paymentMethods";

describe("paymentLabel", () => {
  it("labels the fixed methods", () => {
    expect(paymentLabel("cash")).toBe("현금");
    expect(paymentLabel("transfer")).toBe("계좌이체");
    expect(paymentLabel("card")).toBe("카드(기타)");
    expect(paymentLabel("unknown")).toBe("미지정");
  });
  it("labels a card by issuer and last four digits", () => {
    expect(paymentLabel("card:woori:6247")).toBe("우리카드 6247");
    expect(paymentLabel("card:samsung:")).toBe("삼성카드");
    expect(paymentLabel("card:kb:1234")).toBe("kb 1234");
  });
  it("prefers the name the user gave", () => {
    const names = { "card:woori:6247": "생활비 카드" };
    expect(paymentLabel("card:woori:6247", names)).toBe("생활비 카드");
    expect(paymentBaseLabel("card:woori:6247")).toBe("우리카드 6247");
    expect(paymentLabel("card:woori:5102", names)).toBe("우리카드 5102");
  });
});

describe("paymentOptions", () => {
  it("offers cash, transfer, the user's cards, then a generic card", () => {
    expect(paymentOptions(["card:woori:6247", "unknown", "transfer", "card:samsung:3456"]))
      .toEqual(["cash", "transfer", "card:samsung:3456", "card:woori:6247", "card"]);
  });
});

describe("isCard", () => {
  it("is true for generic and specific cards only", () => {
    expect(isCard("card")).toBe(true);
    expect(isCard("card:woori:6247")).toBe(true);
    expect(isCard("cash")).toBe(false);
  });
});
