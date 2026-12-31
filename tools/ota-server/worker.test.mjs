/**
 * Local protocol verifier: simulates expo-updates 58 checks —
 * signature over exact manifest bytes, asset hashes, no-update
 * and rollback directives — against the Worker handler with a
 * fake GitHub raw tree. Run: node --test tools/ota-server/
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

import { handleManifest } from "./worker.js";
import { signStructured } from "../publish-ota.mjs";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });

const bundle = Buffer.from("fake-hermes-bundle");
const manifest = {
  id: "11111111-2222-3333-4444-555555555555",
  createdAt: new Date().toISOString(),
  runtimeVersion: "fp-test",
  launchAsset: {
    hash: crypto.createHash("sha256").update(bundle).digest("base64url"),
    key: crypto.createHash("md5").update(bundle).digest("hex"),
    contentType: "application/javascript",
    url: "https://example.invalid/assets/bundle",
  },
  assets: [],
  metadata: {},
  extra: {},
};
const manifestBody = JSON.stringify(manifest);
const noUpdateBody = JSON.stringify({ type: "noUpdateAvailable", parameters: {} });
const rollbackBody = JSON.stringify({
  type: "rollBackToEmbedded",
  parameters: { commitTime: new Date().toISOString() },
});

function fakeTree(files) {
  return async (url) => {
    const name = url.split("/").at(-1);
    return files[name]
      ? new Response(files[name], { status: 200 })
      : new Response("not found", { status: 404 });
  };
}

function request(headers = {}) {
  return new Request("https://ota.example.workers.dev/manifest", {
    headers: {
      "expo-platform": "android",
      "expo-runtime-version": "fp-test",
      "expo-protocol-version": "1",
      ...headers,
    },
  });
}

function parseMultipart(text, contentType) {
  const boundary = contentType.split("boundary=")[1];
  const parts = {};
  for (const chunk of text.split(`--${boundary}`)) {
    const match = chunk.match(/name="([^"]+)"([\s\S]*?)\r\n\r\n([\s\S]*?)\r\n$/);
    if (match) parts[match[1]] = { headers: match[2], body: match[3] };
  }
  return parts;
}

function verifySignature(part) {
  const sig = part.headers.match(/expo-signature: sig="([^"]+)"/)?.[1];
  assert.ok(sig, "signature header present");
  const ok = crypto.verify("sha256", Buffer.from(part.body), publicKey, Buffer.from(sig, "base64"));
  assert.ok(ok, "signature verifies over exact bytes");
}

const tree = {
  "manifest.json": manifestBody,
  "manifest.sig": signStructured(manifestBody, privatePem),
  "noupdate.json": noUpdateBody,
  "noupdate.sig": signStructured(noUpdateBody, privatePem),
};

test("serves signed manifest multipart with protocol headers", async () => {
  const res = await handleManifest(request(), {}, fakeTree(tree));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("expo-protocol-version"), "1");
  assert.equal(res.headers.get("cache-control"), "private, max-age=0");
  const parts = parseMultipart(await res.text(), res.headers.get("content-type"));
  assert.ok(parts.manifest && parts.extensions);
  verifySignature(parts.manifest);
  const parsed = JSON.parse(parts.manifest.body);
  assert.equal(parsed.runtimeVersion, "fp-test");
  // Asset hash check the client performs after download.
  assert.equal(
    crypto.createHash("sha256").update(bundle).digest("base64url"),
    parsed.launchAsset.hash,
  );
  assert.equal(crypto.createHash("md5").update(bundle).digest("hex"), parsed.launchAsset.key);
});

test("same update id gets signed no-update directive", async () => {
  const res = await handleManifest(
    request({ "expo-current-update-id": manifest.id }),
    {},
    fakeTree(tree),
  );
  const parts = parseMultipart(await res.text(), res.headers.get("content-type"));
  assert.equal(JSON.parse(parts.directive.body).type, "noUpdateAvailable");
  verifySignature(parts.directive);
});

test("rollback directive wins over manifest", async () => {
  const res = await handleManifest(
    request(),
    {},
    fakeTree({
      ...tree,
      "rollback.json": rollbackBody,
      "rollback.sig": signStructured(rollbackBody, privatePem),
    }),
  );
  const parts = parseMultipart(await res.text(), res.headers.get("content-type"));
  assert.equal(JSON.parse(parts.directive.body).type, "rollBackToEmbedded");
  verifySignature(parts.directive);
});

test("unknown runtime with no files is 204, bad headers are 400", async () => {
  const res = await handleManifest(request(), {}, fakeTree({}));
  assert.equal(res.status, 204);
  const bad = await handleManifest(request({ "expo-platform": "windows" }), {}, fakeTree(tree));
  assert.equal(bad.status, 400);
  const badRuntime = await handleManifest(
    request({ "expo-runtime-version": "../etc" }),
    {},
    fakeTree(tree),
  );
  assert.equal(badRuntime.status, 400);
});

test("unsigned manifest is refused", async () => {
  const res = await handleManifest(request(), {}, fakeTree({ "manifest.json": manifestBody }));
  assert.equal(res.status, 502);
});
