/**
 * goStudy OTA manifest server — Cloudflare Worker, free tier.
 *
 * Speaks Expo Updates protocol v1. It holds no secrets and no
 * state: the signed manifest + bundle assets live in the public
 * GitHub repo under updates/, published by tools/publish-ota.mjs
 * (signature made offline; this Worker only passes it through).
 * The app verifies the signature against the certificate baked
 * into the APK, so a compromised Worker cannot forge a patch.
 *
 * Env: UPDATES_BASE_URL (default: GitHub raw updates/ tree).
 */
const DEFAULT_BASE = "https://raw.githubusercontent.com/ImGxbs/goStudy/main/updates";
const SAFE = /^[A-Za-z0-9._-]{1,128}$/;

function multipart(parts) {
  const boundary = "gostudy-ota-boundary";
  let body = "";
  for (const part of parts) {
    body += `--${boundary}\r\n`;
    body += `content-disposition: form-data; name="${part.name}"\r\n`;
    body += `content-type: ${part.contentType}\r\n`;
    if (part.signature) body += `expo-signature: ${part.signature}\r\n`;
    body += `\r\n${part.body}\r\n`;
  }
  body += `--${boundary}--\r\n`;
  return new Response(body, {
    headers: {
      "content-type": `multipart/mixed; boundary=${boundary}`,
      "expo-protocol-version": "1",
      "expo-sfv-version": "0",
      "cache-control": "private, max-age=0",
    },
  });
}

function directive(type, parameters, signature) {
  const body = JSON.stringify({ type, parameters: parameters ?? {} });
  return multipart([{ name: "directive", contentType: "application/json", body, signature }]);
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { accept: "text/plain, application/json" } });
  if (!res.ok) return null;
  return res.text();
}

export async function handleManifest(request, env = {}, fetchImpl = fetch) {
  const platform = request.headers.get("expo-platform");
  const runtime = request.headers.get("expo-runtime-version");
  const protocol = request.headers.get("expo-protocol-version");
  if (platform !== "android" && platform !== "ios") {
    return new Response("unsupported platform", { status: 400 });
  }
  if (!runtime || !SAFE.test(runtime)) {
    return new Response("missing runtime version", { status: 400 });
  }
  if (protocol !== null && protocol !== "1" && protocol !== "0") {
    return new Response("unsupported protocol", { status: 400 });
  }
  const base = (env.UPDATES_BASE_URL || DEFAULT_BASE).replace(/\/$/, "");
  const dir = `${base}/${runtime}/${platform}`;
  const get = async (name) => {
    const res = await fetchImpl(`${dir}/${name}`, {
      headers: { accept: "text/plain, application/json" },
    });
    return res.ok ? res.text() : null;
  };

  // Rollback wins over any manifest: publish-ota --rollback
  // writes rollback.json + rollback.sig and removes manifest.
  const rollback = await get("rollback.json");
  if (rollback) {
    const signature = await get("rollback.sig");
    let parsed;
    try {
      parsed = JSON.parse(rollback);
    } catch {
      return new Response("bad rollback", { status: 502 });
    }
    return directive("rollBackToEmbedded", parsed.parameters ?? {}, signature?.trim());
  }

  const manifest = await get("manifest.json");
  if (!manifest) {
    // No patch for this runtime: serve the pre-signed no-update
    // directive publish-ota wrote (Worker holds no signing key).
    const noUpdate = await get("noupdate.json");
    const noUpdateSig = await get("noupdate.sig");
    if (noUpdate && noUpdateSig) {
      return multipart([
        {
          name: "directive",
          contentType: "application/json",
          body: noUpdate,
          signature: noUpdateSig.trim(),
        },
      ]);
    }
    return new Response(null, {
      status: 204,
      headers: {
        "expo-protocol-version": "1",
        "expo-sfv-version": "0",
        "cache-control": "private, max-age=0",
      },
    });
  }
  let manifestId = null;
  try {
    manifestId = JSON.parse(manifest).id ?? null;
  } catch {
    return new Response("bad manifest", { status: 502 });
  }
  const currentId = request.headers.get("expo-current-update-id");
  if (manifestId && currentId && manifestId === currentId) {
    const noUpdate = await get("noupdate.json");
    const noUpdateSig = await get("noupdate.sig");
    if (noUpdate && noUpdateSig) {
      return multipart([
        {
          name: "directive",
          contentType: "application/json",
          body: noUpdate,
          signature: noUpdateSig.trim(),
        },
      ]);
    }
    // Fall through: re-serving the same manifest is safe, the
    // client deduplicates by update id.
  }
  const signature = await get("manifest.sig");
  if (!signature) return new Response("unsigned manifest refused", { status: 502 });
  if (protocol === "0") {
    return new Response(manifest, {
      headers: {
        "content-type": "application/json",
        "expo-protocol-version": "0",
        "expo-sfv-version": "0",
        "expo-signature": signature.trim(),
        "cache-control": "private, max-age=0",
      },
    });
  }
  return multipart([
    {
      name: "manifest",
      contentType: "application/json",
      body: manifest,
      signature: signature.trim(),
    },
    { name: "extensions", contentType: "application/json", body: "{}" },
  ]);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/manifest" || url.pathname === "/") {
      return handleManifest(request, env);
    }
    return new Response("not found", { status: 404 });
  },
};
