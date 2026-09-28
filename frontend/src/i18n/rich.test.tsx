import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { rich } from "./rich";

describe("rich", () => {
  it("renders tagged parts with their renderer and keeps the words around them", () => {
    render(<p>{rich("Hisobingiz bormi? <link>Kirish</link>.", { link: (chunk) => <a href="/login">{chunk}</a> })}</p>);
    expect(screen.getByRole("link", { name: "Kirish" })).toHaveAttribute("href", "/login");
    expect(screen.getByText(/Hisobingiz bormi\?/)).toHaveTextContent("Hisobingiz bormi? Kirish.");
  });

  it("shows the text of a tag it has no renderer for", () => {
    render(<p>{rich("a <b>bold</b> word", {})}</p>);
    expect(screen.getByText(/a bold word/)).toBeInTheDocument();
  });
});
