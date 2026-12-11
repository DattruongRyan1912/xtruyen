import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(testsDir, "..");
const robotsPath = path.join(webRoot, "src/app/robots.ts");

const EXPECTED_DISALLOW = ["/account/", "/admin/", "/history", "/v1/", "/api/"];

describe("Wave 3 Track C — robots.ts SEO disallow & sitemap contract", () => {
  it("disallows all 5 private/API routes and points sitemap to /sitemap.xml", async () => {
    const robotsMod = await import(robotsPath);
    const result = robotsMod.default();

    assert.ok(Array.isArray(result.rules) && result.rules.length > 0, "robots.rules must be a non-empty array");
    const primaryRule = result.rules[0];
    assert.equal(primaryRule.userAgent, "*");
    assert.equal(primaryRule.allow, "/");

    const disallowList = Array.isArray(primaryRule.disallow)
      ? primaryRule.disallow
      : [primaryRule.disallow].filter(Boolean);

    for (const route of EXPECTED_DISALLOW) {
      assert.ok(disallowList.includes(route), `robots.rules[0].disallow must include ${route}`);
    }

    assert.equal(typeof result.sitemap, "string", "robots.sitemap must be a string");
    assert.ok(result.sitemap.endsWith("/sitemap.xml"), "robots.sitemap must end with /sitemap.xml");
  });
});
