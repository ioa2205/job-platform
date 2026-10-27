import { defineConfig } from "@playwright/test";
import base from "./playwright.candidate.config";

export default defineConfig({ ...base, testMatch: "current-cv-real-api.spec.ts" });
