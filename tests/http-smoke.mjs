import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import nextEnv from "@next/env";
nextEnv.loadEnvConfig(process.cwd());
const base = "http://127.0.0.1:3101";
const origin = new URL(
  process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
).origin;
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3101",
  ],
  { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
let output = "";
server.stdout.on("data", (chunk) => {
  output = (output + chunk).slice(-6000);
});
server.stderr.on("data", (chunk) => {
  output = (output + chunk).slice(-6000);
});
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server.exitCode !== null)
      throw new Error(`Test server stopped: ${output}`);
    try {
      const r = await fetch(`${base}/login`, {
        signal: AbortSignal.timeout(1000),
      });
      if (r.status === 200) {
        ready = true;
        break;
      }
    } catch {}
    await setTimeout(500);
  }
  assert.ok(ready, `Server did not start: ${output}`);
  assert.doesNotMatch(
    await (await fetch(base + "/")).text(),
    /href="\/inventory"/,
  );
  for (const route of [
    "/",
    "/register",
    "/login",
    "/invite",
    "/customer",
    "/customer/restaurants",
    "/onboarding",
  ]) {
    assert.equal((await fetch(base + route)).status, 200, route);
  }
  for (const route of [
    "/workspace",
    "/dashboard",
    "/inventory",
    "/inventory/receive",
    "/suppliers",
    "/employees/new",
    "/employees/invite",
  ]) {
    const r = await fetch(base + route, { redirect: "manual" });
    if (r.status === 307) {
      assert.equal(r.headers.get("location"), "/login", route);
    } else {
      // Next.js can emit a redirect in streamed HTML after sending HTTP 200.
      assert.equal(r.status, 200, route);
      assert.match(
        await r.text(),
        /<meta id="__next-page-redirect" http-equiv="refresh" content="[01];url=\/login"\s*\/?>/,
        route,
      );
    }
  }
  for (const [route, destination] of [
    ["/ingredient/setup?ingredient=flour", "/inventory?ingredient=flour"],
    ["/ingredient/setup?tab=suppliers", "/suppliers"],
    ["/dashboard?tab=expiry&batch=raw", "/inventory?batch=raw"],
    ["/inventory/deduction", "/inventory?view=usage#kitchen-usage"],
  ]) {
    const r = await fetch(base + route, { redirect: "manual" });
    if (r.status === 307) {
      assert.equal(r.headers.get("location"), destination, route);
    } else {
      assert.equal(r.status, 200, route);
      assert.ok((await r.text()).includes(`url=${destination}"`), route);
    }
  }
  const account = await fetch(`${base}/api/backend/account`);
  assert.equal(account.status, 200);
  assert.equal((await account.json()).user, null);
  assert.equal((await fetch(`${base}/api/backend/workspace`)).status, 401);
  assert.equal(
    (
      await fetch(`${base}/api/backend/orders`, {
        headers: { "X-KitchenSync-Visit": "0123456789" },
      })
    ).status,
    400,
  );
  const post = (path, body, requestOrigin = origin) =>
    fetch(`${base}/api/backend/${path}`, {
      method: "POST",
      headers: { origin: requestOrigin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal(
    (await post("company", {}, "https://untrusted.example")).status,
    403,
  );
  assert.equal((await post("company", {})).status, 401);
  assert.equal((await post("kitchen/status", { open: false })).status, 401);
  assert.equal(
    (
      await post("employees/create", {
        fullName: "Test",
        email: "test@example.test",
        phone: "1234567",
        password: "secret123",
      })
    ).status,
    401,
  );
  assert.equal((await post("orders", { id: "not-a-uuid" })).status, 400);
  assert.equal(
    (await post("auth/register", { email: "not-an-email" })).status,
    400,
  );
  console.log(
    "HTTP smoke checks passed: public pages, protected pages, session status, mutation permissions, origin checks, and invalid submissions.",
  );
} finally {
  server.kill();
}
