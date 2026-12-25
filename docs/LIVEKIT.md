# LiveKit Configuration — SOTA 2026 (Server v1.13.6)

> New to LiveKit? Read [LIVEKIT_OVERVIEW.md](LIVEKIT_OVERVIEW.md) first — what it is, history,
> who uses it, community links. This page is the technical reference: server config, rooms, tokens.

## 2026 Feature Upgrades

Available with LiveKit Server v1.13.6 (2026-08-26) and Agents SDK v1.8.0.

### Room Auto-Creation from JWT Grants (v1.12)
Tokens with `roomCreate` grant auto-create rooms on the first participant join. No separate `room_create` API call needed. Add `grant.roomCreate: true` to your token payload.

### User Turn Duration Limits (Agents v1.5.12)
`UserTurnLimitOptions(max_user_turn_duration=60)` caps user speech to 60 seconds. Prevents long monologues from hijacking the Visio agent loop. Enabled by default in `agent.py` with graceful fallback for older SDKs.

### Barge-In Cooldown (Agents v1.5.8)
Cooldown window after the agent starts speaking prevents rapid successive interruptions. Configured via the voice pipeline.

### TURN Credential TTL (v1.12+, enforced v1.13.1)
TURN credentials now carry a `ttl_seconds` (default 300). Rotate TURN secrets periodically to expire stale credentials. Also: `allow_restricted_peer_cidrs` / `deny_peer_cidrs` for private-IP access control. v1.13.1 removed no-TTL compat — old creds stop working after upgrade.

### OpenTelemetry Tracing (v1.9.11+)
Send spans to Jaeger or any OTLP-compatible collector. Enables distributed tracing across LiveKit, agent, and MCP tools. Config section in `livekit.yaml`.

### Agent Auto-Restart (v1.10)
`AutoRestartPolicy.ALWAYS` on `WorkerOptions` ensures the Visio agent restarts on crash. Enabled in `agent.py`.

### Data Tracks On By Default (v1.11)
Ordered data tracks replace lossy data-channel for transcripts/intel broadcasts. Existing `publish_data` calls keep working.

### Egress v2 + Participant Capabilities (v1.13.2)
`EgressClient.createRoomCompositeEgress` v2 API, `ParticipantInfo.capabilities`, join-latency + `rtc_success` Prometheus metrics, async participant attributes (data blob). Wired in `/api/egress`.

### Per-Participant TURN Quota + Body Limits (v1.13.6)
Relay quota default 12 per participant, WS read-size + API body-size limits enforced, H.264 baseline `42001f` removed from default codecs.

### Log Field Rename (v1.10)
Participant session ID key changed `pID` -> `participantID`. Update Loki/Grafana filters accordingly. Agents 1.7+ further tag content keys as `lk.pii.*` for redaction.

---

## Overview

[LiveKit](https://livekit.io) is the WebRTC infrastructure powering all real-time audio/video communication. On this fleet it runs as the Windows service `LiveKitSFU` and provides:

- **SFU** (Selective Forwarding Unit) for multi-participant video
- **Room management** via REST API
- **Token-based authentication** with `roomCreate` grants
- **Data channels** for transcription and agent messages
- **Agent dispatch** for Visio AI voice assistant

---

## Server Configuration

### `livekit.yaml`

```yaml
port: 15580
rtc:
  port_range_start: 50000
  port_range_end: 60000
  use_external_ip: false
  stun_servers:
    - stun.l.google.com:19302
    - stun1.l.google.com:19302
  # TURN (v1.12 security hardening, enforced v1.13.1):
  # turn:
  #   enabled: false
  #   secret: rotate-this-regularly
  #   ttl_seconds: 300
  #   allow_restricted_peer_cidrs: []
  #   deny_peer_cidrs: []
keys:
  devkey: <your secret, from: openssl rand -hex 32>
logging:
  level: info
  # json: true   # structured logging (v1.10+)
# tracing:        # OpenTelemetry (v1.9.11+)
#   enabled: true
#   jaeger:
#     endpoint: http://localhost:14268/api/traces
```

| Setting | Default | Notes |
|---------|---------|-------|
| `port` | 15580 | WebSocket port for client connections |
| `rtc.port_range_start` | 50000 | First UDP port for WebRTC media |
| `rtc.port_range_end` | 60000 | Last UDP port for WebRTC media |
| `rtc.stun_servers` | Google STUN | Public STUN for NAT traversal |
| `rtc.turn.enabled` | false | Enable for production behind NAT |
| `keys` | placeholder | Copy `livekit.example.yaml` to `livekit.yaml` (git-ignored) and set a fresh secret |
| `logging.level` | info | Set to `debug` for troubleshooting |
| `logging.json` | false | Structured JSON logging (v1.10+) |
| `tracing.enabled` | false | OpenTelemetry to Jaeger/OTLP (v1.9.11+) |

### Starting LiveKit

**Fleet standard (Goliath, 2026-08):** LiveKit runs as a **Windows service** (`LiveKitSFU`) — NSSM-wrapped native `livekit-server` 1.13.6, config from this repo's `livekit.yaml`, auto-start + crash-restart. Docker is NOT required for the fleet SFU.

```powershell
# Verify (should be Running, Automatic)
Get-Service LiveKitSFU

# Logs (rotated by NSSM)
Get-Content D:\Dev\repos\teleconference-mcp\logs\livekit.out.log -Tail 50

# Reinstall/repair service (elevated — UAC prompt)
powershell -ExecutionPolicy Bypass -File D:\Dev\repos\teleoperator-mcp\scripts\install-livekit-service.ps1
```

`docker-compose.yaml` has no `livekit` service. A container bound to :15580
takes the port from `LiveKitSFU` and the service dies. Start the native service:

```powershell
sc.exe start LiveKitSFU
```

> **Note:** `teleoperator-mcp/scripts/install-livekit-service.ps1` is the canonical service installer. The service reads the git-ignored `livekit.yaml` in this repo; on a fresh clone, create it from `livekit.example.yaml` first.

---

## Room Management

LiveKit rooms are managed via the **conferencing-mcp** server, which wraps the `livekit-api` Python SDK.

### Available MCP Tools

| Tool | Description |
|------|-------------|
| `room_create` | Create a new room with configurable max participants and empty timeout |
| `room_list` | List all active rooms, optionally filtered by name |
| `room_delete` | Delete a room (kicks all participants) |
| `room_update_metadata` | Update metadata string on a room |
| `room_participant_list` | List live participants in a room |
| `room_participant_kick` | Remove a participant from a room |
| `room_participant_mute` | Mute/unmute a participant's track |
| `room_send_data` | Send data message to room participants |

### Environment Variables

```
LIVEKIT_URL=ws://localhost:15580
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=<same secret as livekit.yaml>
```

These must match the keys in `livekit.yaml`.

---

## Token Authentication & Room Auto-Create

The web dashboard fetches a room token via `/api/token`. With LiveKit v1.12+, tokens can include a `roomCreate` grant that auto-creates the room on first join — eliminating the need for explicit `room_create` API calls.

```typescript
// Token payload (next-auth server side):
{
  roomCreate: true,      // auto-create room (v1.12+)
  roomJoin: true,
  room: roomName,
  participantName: name,
}

---

## STUN / TURN

LiveKit includes built-in STUN for NAT traversal. Google public STUN servers are configured by default.

For TURN (v1.12+): credentials carry an expiry TTL (`ttl_seconds: 300`). TURN blocks relay to private IPs by default. Allow specific CIDRs via `allow_restricted_peer_cidrs`:

```yaml
rtc:
  stun_servers:
    - stun.l.google.com:19302
    - stun1.l.google.com:19302
```

For production deployments behind symmetric NATs, deploy a TURN server separately (e.g. [coturn](https://github.com/coturn/coturn)) and point LiveKit at it. This version of LiveKit does not support TURN configuration via config file — use environment variables or a reverse proxy if needed.

---

## Docker Compose Service

```yaml
livekit:
  build:
    context: .
    dockerfile: livekit.Dockerfile
  ports:
    - "15580:15580"     # WebSocket
    - "15581:15581"     # WebRTC
    - "15582:15582/udp" # WebRTC UDP
  restart: always
  volumes:
    - livekit_data:/var/lib/livekit
```

---

## Network Ports

| Port | Protocol | Purpose | Firewall |
|------|----------|---------|----------|
| 15580 | TCP | WebSocket (client → server) | Open |
| 15581 | TCP | WebRTC signaling | Open |
| 15582 | UDP | WebRTC media | Open if remote participants |
| 50000–60000 | UDP | WebRTC media (configurable) | Open if remote participants |

---

## Health Check

The conferencing-mCP server probes LiveKit availability:

```python
# TCP connectivity test
check_tcp_port("localhost", 15580)
# → {"status": "ALIVE", "latency_ms": 2}
```

The web dashboard at `/health` shows LiveKit reachability and active rooms.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `ConnectionError` on join | LiveKit not running | `Get-Service LiveKitSFU` (service must be Running); restart with `Restart-Service LiveKitSFU` (elevated). Docker fallback: `docker compose up -d livekit` |
| `401 Unauthorized` | Key mismatch | Check `livekit.yaml` keys match env vars |
| No video from remote | UDP ports blocked | Open ports 15582 + 50000–60000 |
| Room list empty | Wrong `LIVEKIT_URL` | Check port (15580, not 7880) |
| Agent can't connect | Wrong `LIVEKIT_API_KEY` | Verify agent environment |

---

## Authentication via Authentik

AG-Visio supports OIDC authentication via [Authentik](https://goauthentik.io/), a self-hosted identity provider.

### Prerequisites

- Authentik instance (see docker-compose.yaml for a commented-out service definition)
- Administrator access to create an OAuth2/OIDC provider

### Authentik Setup

1. Log into your Authentik admin interface (default: `http://localhost:9000`)
2. Navigate to **Applications → Providers**
3. Click **Create → OAuth2/OIDC Provider**
   - **Client Type**: Confidential
   - **Redirect URIs**: `http://localhost:10886/api/auth/callback/authentik`
   - **Scopes**: OpenID, Email, Profile
4. Save and note the **Client ID** and **Client Secret**
5. Navigate to **Applications → Applications**
6. Click **Create** and link to the provider above

### Dashboard Configuration

Create `apps/web/.env.local` with the Authentik credentials:

```env
# Required: a random secret for JWT encryption (generate: openssl rand -base64 32)
AUTH_SECRET=your-random-secret-here

# Authentik OIDC
AUTH_AUTHENTIK_ID=your-client-id
AUTH_AUTHENTIK_SECRET=your-client-secret
AUTH_AUTHENTIK_ISSUER=http://localhost:9000/application/o/ag-visio
```

### How It Works

1. User visits any dashboard page → middleware checks for session cookie
2. No session → redirect to `/auth/signin`
3. User clicks "Sign in with Authentik" → OIDC flow to Authentik
4. Authentik validates credentials → redirects back to `/api/auth/callback/authentik`
5. next-auth creates a JWT session → user is redirected to original page
6. When user joins a room → `/api/token` uses the authenticated identity (name, email) for the LiveKit token
7. LiveKit token includes user metadata (auth_provider, email) for agent context

### Disabling Auth for Development

Set `AUTH_DISABLED=true` in your env to bypass the middleware and token check.
