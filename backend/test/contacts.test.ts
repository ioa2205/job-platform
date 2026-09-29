import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDocumentProxy } from "unpdf";
import { sqlClient } from "../src/db/client.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { readDocument } from "../src/modules/profile/cv.js";
import { ContactsBody, linkType, webLink } from "../src/modules/profile/contacts.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(resetDb);
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});
async function candidate(email: string) {
  const client = new Client(app);
  expect(
    (
      await client.req("POST", "/api/v1/auth/register", {
        email,
        password: "contact-testing-passphrase-29",
        displayName: "Aziza Karimova",
        locale: "en",
      })
    ).status,
  ).toBe(201);
  return client;
}

describe("CV contact details", () => {
  it("normalizes web addresses and refuses unsafe or mismatched links", () => {
    expect(webLink("github.com/aziza")).toBe("https://github.com/aziza");
    expect(linkType("https://www.linkedin.com/in/aziza")).toBe("linkedin");
    for (const value of ["javascript:alert(1)", "data:text/html,hello", "https://secret@example.com", "file:///resume", "not a link"])
      expect(webLink(value)).toBeNull();
    expect(ContactsBody.safeParse({ contacts: [{ type: "github", value: "https://github.com.attacker.example/aziza" }] }).success).toBe(
      false,
    );
    expect(ContactsBody.safeParse({ contacts: [{ type: "email", value: "broken" }] }).success).toBe(false);
  });

  it("saves, edits and removes CV contacts without changing the account login email", async () => {
    const client = await candidate("aziza-login@example.com");
    const saved = await client.req("PUT", "/api/v1/profile/contacts", {
      contacts: [
        { type: "email", value: "aziza-career@example.com" },
        { type: "linkedin", value: "linkedin.com/in/aziza" },
        { type: "github", value: "github.com/aziza" },
        { type: "website", value: "https://work.example.com", label: "Selected work" },
      ],
    });
    expect(saved.status).toBe(200);
    expect(saved.body.facts).toHaveLength(4);
    expect(saved.body.facts.every((fact: { status: string }) => fact.status === "confirmed")).toBe(true);
    const linkedin = saved.body.facts.find((fact: { data: { type: string } }) => fact.data.type === "linkedin");
    expect(linkedin.data.value).toBe("https://linkedin.com/in/aziza");
    const updated = await client.req("PUT", "/api/v1/profile/contacts", {
      contacts: [{ id: linkedin.id, type: "linkedin", value: "linkedin.com/in/aziza-karimova" }],
    });
    expect(updated.body.facts).toHaveLength(1);
    expect(updated.body.facts[0].id).toBe(linkedin.id);
    const cv = (await client.req("GET", "/api/v1/profile/cv-preview")).body.cv;
    expect(cv.contacts).toEqual([{ type: "linkedin", value: "https://linkedin.com/in/aziza-karimova" }]);
    expect((await client.req("GET", "/api/v1/auth/me")).body.user.email).toBe("aziza-login@example.com");
  });

  it("rejects another candidate's fact ID atomically and protects exports", async () => {
    const first = await candidate("first@example.com");
    const second = await candidate("second@example.com");
    const saved = await first.req("PUT", "/api/v1/profile/contacts", { contacts: [{ type: "email", value: "first-career@example.com" }] });
    const result = await second.req("PUT", "/api/v1/profile/contacts", {
      contacts: [
        { type: "email", value: "new@example.com" },
        { id: saved.body.facts[0].id, type: "website", value: "https://example.com" },
      ],
    });
    expect(result.status).toBe(400);
    expect((await second.req("GET", "/api/v1/profile/cv-preview")).body.cv.contacts).toEqual([]);
    expect((await first.req("GET", "/api/v1/profile/cv-preview")).body.cv.contacts[0].value).toBe("first-career@example.com");
    const anonymous = new Client(app);
    expect((await anonymous.req("GET", "/api/v1/profile/cv.pdf")).status).toBe(401);
    expect((await anonymous.req("GET", "/api/v1/profile/cv-preview")).status).toBe(401);
  });

  it("exports confirmed content and preserves clickable targets when that PDF is imported again", async () => {
    const client = await candidate("pdf@example.com");
    await client.req("PUT", "/api/v1/profile/contacts", {
      contacts: [
        { type: "linkedin", value: "https://linkedin.com/in/aziza" },
        { type: "github", value: "https://github.com/aziza" },
      ],
    });
    await client.req("POST", "/api/v1/profile/facts", {
      kind: "summary",
      text: "Engineer building useful software for people, with experience in accessible interfaces and reliable data services.",
    });
    const rejected = await client.req("POST", "/api/v1/profile/facts", { kind: "skill", text: "SECRET_REJECTED_SKILL" });
    await client.req("PATCH", `/api/v1/profile/facts/${rejected.body.fact.id}`, { status: "rejected" });
    const response = await app.inject({ method: "GET", url: "/api/v1/profile/cv.pdf", headers: { cookie: client.cookie } });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    const pdf = await getDocumentProxy(new Uint8Array(response.rawPayload));
    const page = await pdf.getPage(1);
    const annotations = await page.getAnnotations();
    expect(annotations.map((item) => item.url)).toContain("https://linkedin.com/in/aziza");
    await pdf.loadingTask.destroy();
    const read = await readDocument(response.rawPayload, "application/pdf");
    expect(read.text).toContain("Aziza Karimova");
    expect(read.text).not.toContain("SECRET_REJECTED_SKILL");
    expect(read.links).toContain("https://github.com/aziza");
  });
});
