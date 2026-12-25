/**
 * Server-side LiveKit credentials — single source of truth for API routes.
 *
 * LIVEKIT_API_SECRET has no default and must match `keys:` in livekit.yaml
 * (git-ignored; see livekit.example.yaml). Set it, and optionally
 * LIVEKIT_API_KEY, in apps/web/.env.local. Never import this
 * module (or these values) into client components.
 */

const DEV_KEY = "devkey";

export function livekitApiKey(): string {
  return process.env.LIVEKIT_API_KEY || DEV_KEY;
}

export function livekitApiSecret(): string {
  const secret = process.env.LIVEKIT_API_SECRET;
  if (!secret) throw new Error("LIVEKIT_API_SECRET is not set (see apps/web/.env.example)");
  return secret;
}

export function livekitHttpUrl(): string {
  const ws = process.env.LIVEKIT_URL || process.env.NEXT_PUBLIC_LIVEKIT_URL || "ws://localhost:15580";
  return ws.replace(/^wss?:\/\//, "http://");
}
