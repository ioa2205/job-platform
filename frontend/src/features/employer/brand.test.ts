import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { imageProblem, IMAGE_MAX_BYTES, memberPhotoUrl, publicCompanyUrl } from "./brand";
import { shareText } from "./share";

/** HIRING_PLAN.md H11: link previews, the ready Telegram post, logo and photos, the public company page. */

describe("link previews in nginx", () => {
  const conf = readFileSync(resolve(process.cwd(), "nginx/default.conf.template"), "utf8");

  it("sends only the known preview crawlers to the share pages", () => {
    const map = /map \$http_user_agent \$preview_bot \{([\s\S]*?)\n\}/.exec(conf)?.[1] ?? "";
    expect(map).toContain("default 0;");
    for (const agent of ["TelegramBot", "facebookexternalhit", "Twitterbot", "WhatsApp", "Slackbot", "LinkedInBot", "Discordbot"]) {
      expect(map).toContain(agent);
    }
    // Case-insensitive, matched anywhere in the agent string.
    expect(map).toMatch(/"~\*\(/);
  });

  it("rewrites /v/<uuid> and /c/<slug> for crawlers and serves the app to everyone else", () => {
    const vacancy = /location ~ "\^\/v\/\[0-9A-Fa-f-\]\{36\}\/\?\$" \{([\s\S]*?)\n {4}\}/.exec(conf)?.[1] ?? "";
    const company = /location ~ "\^\/c\/\[a-z0-9-\]\{1,60\}\/\?\$" \{([\s\S]*?)\n {4}\}/.exec(conf)?.[1] ?? "";
    expect(vacancy).toContain("rewrite \"^/v/([0-9A-Fa-f-]{36})/?$\" /api/v1/public/share/v/$1 break;");
    expect(company).toContain("rewrite \"^/c/([a-z0-9-]{1,60})/?$\" /api/v1/public/share/c/$1 break;");
    for (const block of [vacancy, company]) {
      expect(block).toMatch(/if \(\$preview_bot\) \{\s+rewrite [^\n]+\s+proxy_pass \$api_upstream;\s+\}/);
      expect(block).toContain("include /etc/nginx/snippets/security-headers.conf;");
      expect(block).toContain("try_files $uri /index.html;");
    }
    // The share locations come before the catch-all app location.
    expect(conf.indexOf('location ~ "^/v/')).toBeLessThan(conf.indexOf("location / {"));
  });
});

describe("company images", () => {
  it("checks the type and size before uploading", () => {
    expect(imageProblem({ type: "image/png", size: 1000 })).toBeNull();
    expect(imageProblem({ type: "image/webp", size: IMAGE_MAX_BYTES })).toBeNull();
    expect(imageProblem({ type: "image/jpeg", size: IMAGE_MAX_BYTES + 1 })).toBe("image_too_large");
    expect(imageProblem({ type: "image/svg+xml", size: 10 })).toBe("invalid_image");
    expect(imageProblem({ type: "application/pdf", size: 10 })).toBe("invalid_image");
  });

  it("builds the members' preview and the public page addresses", () => {
    expect(memberPhotoUrl("c1", { id: "p1", version: "a b" })).toMatch(/\/api\/v1\/employer\/companies\/c1\/photos\/p1\?v=a%20b$/);
    expect(publicCompanyUrl("oila-market", "https://ishbor.uz")).toBe("https://ishbor.uz/c/oila-market");
  });
});

describe("the ready post in Telegram's share sheet", () => {
  it("leaves out the post's own link line, since the sheet adds the link", () => {
    const url = "https://ishbor.uz/v/abc";
    const post = `📌 Buxgalter\n💰 7 000 000 so‘m\n\n👉 Ariza berish: ${url}\n\n#vakansiya #buxgalter`;
    expect(shareText(post, url)).toBe("📌 Buxgalter\n💰 7 000 000 so‘m\n\n#vakansiya #buxgalter");
  });
});
