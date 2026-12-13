import { payfastSignature, rawWithoutSignature } from "./payfast";

interface Env {
  DB: D1Database;
  ADMIN_KEY: string;
  PAYFAST_LIVE_MERCHANT_ID: string;
  PAYFAST_LIVE_MERCHANT_KEY: string;
  PAYFAST_PROCESS_URL: string;
  PAYFAST_VALIDATE_URL: string;
  PAYFAST_LIVE_PASSPHRASE: string;
}

type JobStatus = "REQUESTED" | "ACCEPTED" | "ARRIVED" | "COMPLETED" | "CANCELLED";
type JobType = "RIDE" | "PARCEL";
type PaymentMethod = "CASH" | "ONLINE";

const ALLOWED_ORIGINS = new Set([
  "https://easyride-steel.vercel.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);
const SESSION_TTL_DAYS = 30;
const RESET_TTL_MINUTES = 30;
const PIN_ITERATIONS = 60_000;
const TERMS_VERSION = "2026-12-06";
const encoder = new TextEncoder();
let lastNominatimRequest = 0;

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function corsHeaders(origin: string | null): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-admin-key, x-job-token",
    "Access-Control-Max-Age": "86400",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Vary: "Origin",
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

function json(data: unknown, status = 200, origin: string | null = null): Response {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders(origin) });
}

async function body<T>(request: Request): Promise<T> {
  if (!(request.headers.get("content-type") || "").includes("application/json")) {
    throw new ApiError(415, "Send JSON content");
  }
  try {
    return (await request.json()) as T;
  } catch {
    throw new ApiError(400, "Invalid JSON body");
  }
}

function required(value: unknown, label: string, max = 160): string {
  if (typeof value !== "string" || !value.trim()) throw new ApiError(400, `${label} is required`);
  const clean = value.trim();
  if (clean.length > max) throw new ApiError(400, `${label} is too long`);
  return clean;
}

function optional(value: unknown, max = 300): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > max) throw new ApiError(400, "Invalid text value");
  return value.trim();
}

function phone(value: unknown): string {
  const digits = required(value, "Phone", 20).replace(/\D/g, "");
  const normalized = digits.startsWith("27") ? `0${digits.slice(2)}` : digits;
  if (!/^0[6-8]\d{8}$/.test(normalized)) throw new ApiError(400, "Enter a valid South African mobile number");
  return normalized;
}

function plate(value: unknown): string {
  const clean = required(value, "Plate number", 20).toUpperCase().replace(/\s+/g, " ");
  if (!/^[A-Z0-9 -]{3,20}$/.test(clean)) throw new ApiError(400, "Enter a valid plate number");
  return clean;
}

function pin(value: unknown): string {
  const clean = required(value, "PIN", 6);
  if (!/^\d{4,6}$/.test(clean)) throw new ApiError(400, "PIN must be 4 to 6 digits");
  return clean;
}

function coordinate(value: unknown, label: string): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || (label.includes("latitude") && Math.abs(number) > 90) || (label.includes("longitude") && Math.abs(number) > 180)) {
    throw new ApiError(400, `Invalid ${label}`);
  }
  return number;
}

function booleanInt(value: unknown): number {
  if (value === true || value === 1) return 1;
  if (value === false || value === 0) return 0;
  throw new ApiError(400, "Expected a boolean value");
}

function id(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
}

function base64Url(data: Uint8Array): string {
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(bytes = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) data[i] = binary.charCodeAt(i);
  return data;
}

async function sha256(value: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return base64Url(new Uint8Array(hash));
}

async function hashPin(value: string, salt = randomToken(16)): Promise<{ hash: string; salt: string }> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(value), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromBase64Url(salt), iterations: PIN_ITERATIONS },
    key,
    256,
  );
  return { hash: base64Url(new Uint8Array(bits)), salt };
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

function isoAfter(amount: number, unit: "minutes" | "days"): string {
  const ms = unit === "minutes" ? amount * 60_000 : amount * 86_400_000;
  return new Date(Date.now() + ms).toISOString();
}

function bearer(request: Request): string | null {
  const value = request.headers.get("authorization");
  return value?.startsWith("Bearer ") ? value.slice(7).trim() : null;
}

async function createSession(env: Env, driverId: string): Promise<string> {
  const token = randomToken();
  await env.DB.prepare("INSERT INTO sessions (id, driver_id, token_hash, expires_at) VALUES (?, ?, ?, ?)")
    .bind(id("ses"), driverId, await sha256(token), isoAfter(SESSION_TTL_DAYS, "days")).run();
  return token;
}

async function requireDriver(request: Request, env: Env): Promise<Record<string, unknown>> {
  const token = bearer(request);
  if (!token) throw new ApiError(401, "Driver sign-in required");
  const tokenHash = await sha256(token);
  const driver = await env.DB.prepare(
    `SELECT d.* FROM sessions s JOIN drivers d ON d.id = s.driver_id
     WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
  ).bind(tokenHash).first<Record<string, unknown>>();
  if (!driver) throw new ApiError(401, "Session expired. Sign in again");
  await env.DB.prepare("UPDATE sessions SET last_used_at = datetime('now') WHERE token_hash = ?").bind(tokenHash).run();
  return driver;
}

function requireAdmin(request: Request, env: Env): void {
  const candidate = request.headers.get("x-admin-key") || bearer(request);
  if (!env.ADMIN_KEY || !candidate || !safeEqual(candidate, env.ADMIN_KEY)) throw new ApiError(401, "Invalid admin key");
}

async function requireJobAccess(request: Request, env: Env, jobId: string): Promise<"RIDER" | "DRIVER"> {
  if (bearer(request)) {
    const driver = await requireDriver(request, env);
    const match = await env.DB.prepare("SELECT 1 FROM jobs WHERE id = ? AND driver_id = ?").bind(jobId, driver.id).first();
    if (match) return "DRIVER";
  }
  const jobToken = request.headers.get("x-job-token");
  if (jobToken) {
    const match = await env.DB.prepare("SELECT 1 FROM jobs WHERE id = ? AND rider_token_hash = ?")
      .bind(jobId, await sha256(jobToken)).first();
    if (match) return "RIDER";
  }
  throw new ApiError(401, "Trip access required");
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (degrees: number) => degrees * Math.PI / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value)) * 1.3;
}

function fareFor(type: JobType, distanceKm: number): number {
  const base = type === "RIDE" ? 20 : 30;
  const perKm = type === "RIDE" ? 12 : 15;
  return Math.max(base, Math.ceil((base + distanceKm * perKm) / 5) * 5);
}

function fareBreakdown(fareZar: number, paymentMethod: PaymentMethod) {
  const baseFareCents = Math.round(fareZar * 100);
  const processingFeeCents = paymentMethod === "ONLINE" ? (baseFareCents <= 6_000 ? 450 : 650) : 0;
  const platformCommissionCents = Math.round(baseFareCents * 0.1);
  return {
    baseFareCents,
    processingFeeCents,
    totalCents: baseFareCents + processingFeeCents,
    platformCommissionCents,
    driverNetCents: baseFareCents - platformCommissionCents,
  };
}

interface BookingInput {
  jobType: JobType;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  riderName: string;
  riderPhone: string;
  pickupPlaceName: string;
  pickupNote: string | null;
  dropoffPlaceName: string;
  dropoffNote: string | null;
  distanceKm: number;
  fareZar: number;
  receiverName: string | null;
  receiverPhone: string | null;
  parcelNote: string | null;
}

async function parseBooking(input: Record<string, unknown>, env: Env): Promise<BookingInput> {
  const jobType = input.job_type === "PARCEL" ? "PARCEL" : input.job_type === "RIDE" ? "RIDE" : null;
  if (!jobType) throw new ApiError(400, "Choose ride or parcel");
  const pickupLat = coordinate(input.pickup_lat, "pickup latitude");
  const pickupLng = coordinate(input.pickup_lng, "pickup longitude");
  const dropoffLat = coordinate(input.dropoff_lat, "drop-off latitude");
  const dropoffLng = coordinate(input.dropoff_lng, "drop-off longitude");
  const riderPhone = phone(input.rider_phone);
  const activeJob = await env.DB.prepare(
    "SELECT id FROM jobs WHERE rider_phone = ? AND status IN ('REQUESTED','ACCEPTED','ARRIVED') ORDER BY created_at DESC LIMIT 1",
  ).bind(riderPhone).first();
  if (activeJob) throw new ApiError(409, "You already have an active trip. Use Check Active Trip to open it");
  const distanceKm = haversineKm(pickupLat, pickupLng, dropoffLat, dropoffLng);
  const fareZar = fareFor(jobType, distanceKm);
  return {
    jobType,
    pickupLat,
    pickupLng,
    dropoffLat,
    dropoffLng,
    riderName: required(input.rider_name, jobType === "RIDE" ? "Rider name" : "Sender name", 100),
    riderPhone,
    pickupPlaceName: required(input.pickup_place_name, "Pickup place", 300),
    pickupNote: optional(input.pickup_note, 240),
    dropoffPlaceName: required(input.dropoff_place_name, "Drop-off place", 300),
    dropoffNote: optional(input.dropoff_note, 240),
    distanceKm,
    fareZar,
    receiverName: jobType === "PARCEL" ? required(input.parcel_receiver_name, "Receiver name", 100) : null,
    receiverPhone: jobType === "PARCEL" ? phone(input.parcel_receiver_phone) : null,
    parcelNote: jobType === "PARCEL" ? required(input.parcel_note, "Parcel details", 300) : null,
  };
}

function appBase(origin: string | null): string {
  return origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://easyride-steel.vercel.app";
}

function payfastFields(
  env: Env,
  request: Request,
  origin: string | null,
  paymentId: string,
  amountCents: number,
  itemName: string,
  kind: "TRIP" | "SERVICE_FEE",
  ownerId: string,
): Array<[string, string]> {
  const apiBase = new URL(request.url).origin;
  const fields: Array<[string, string]> = [
    ["merchant_id", env.PAYFAST_LIVE_MERCHANT_ID],
    ["merchant_key", env.PAYFAST_LIVE_MERCHANT_KEY],
    ["return_url", `${appBase(origin)}/#/${kind === "TRIP" ? "track" : "driver"}?payment=success`],
    ["cancel_url", `${appBase(origin)}/#/${kind === "TRIP" ? "book" : "driver"}?payment=cancelled`],
    ["notify_url", `${apiBase}/api/payments/payfast/itn`],
    ["m_payment_id", paymentId],
    ["amount", (amountCents / 100).toFixed(2)],
    ["item_name", itemName],
    ["custom_str1", kind],
  ];
  if (kind === "SERVICE_FEE") fields.push(["custom_str2", ownerId]);
  fields.push(["signature", payfastSignature(fields, env.PAYFAST_LIVE_PASSPHRASE)]);
  return fields;
}

async function enforceSuspensions(env: Env): Promise<number> {
  const result = await env.DB.prepare(
    `UPDATE drivers SET status = 'SUSPENDED', is_online = 0, updated_at = datetime('now')
     WHERE status = 'ACTIVE' AND service_fee_owed_cents > 0 AND oldest_unpaid_fee_at IS NOT NULL
     AND (oldest_unpaid_fee_at <= datetime('now', '-30 days')
       OR strftime('%Y-%m', oldest_unpaid_fee_at) < strftime('%Y-%m', 'now'))`,
  ).run();
  return result.meta.changes || 0;
}

function numericReference(): string {
  const data = crypto.getRandomValues(new Uint32Array(1));
  return String(10_000_000 + (data[0] % 90_000_000));
}

async function nominatim(path: "search" | "reverse", params: URLSearchParams): Promise<unknown> {
  const cacheUrl = `https://easyride-geocode-cache.invalid/${path}?${params.toString()}`;
  const cache = caches.default;
  const cached = await cache.match(cacheUrl);
  if (cached) return cached.json();
  const now = Date.now();
  if (now - lastNominatimRequest < 1_100) throw new ApiError(429, "Please wait a moment before searching again");
  lastNominatimRequest = now;
  const upstream = new URL(`https://nominatim.openstreetmap.org/${path}`);
  params.forEach((value, key) => upstream.searchParams.set(key, value));
  upstream.searchParams.set("format", "jsonv2");
  upstream.searchParams.set("addressdetails", "1");
  const response = await fetch(upstream, {
    headers: {
      Accept: "application/json",
      "Accept-Language": "en",
      "User-Agent": "EasyRide/1.0 (https://github.com/JabuKekana/easyride)",
    },
  });
  if (!response.ok) throw new ApiError(502, "Place search is temporarily unavailable. You can still pin the location on the map");
  const data = await response.json();
  await cache.put(cacheUrl, new Response(JSON.stringify(data), { headers: { "Cache-Control": "public, max-age=86400", "Content-Type": "application/json" } }));
  return data;
}

interface NearbyElement {
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, unknown>;
}

interface NearbyPlace {
  label: string;
  lat: number;
  lng: number;
  distance: number;
  landmark: boolean;
}

const NEARBY_OSM_VALUES = new Set([
  "town", "village", "suburb", "neighbourhood", "locality",
  "mall", "hospital", "clinic", "taxi", "taxi_station", "bus_station", "marketplace",
  "stadium", "sports_centre", "college", "school", "university", "aerodrome", "police",
]);

function isSouthAfricaCoordinate(lat: number, lng: number): boolean {
  return lat >= -35 && lat <= -22 && lng >= 16 && lng <= 33;
}

function nearbyText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function cleanNearbyPart(value: string): string {
  return value
    .replace(/\b(local|district) municipality\b/gi, "")
    .replace(/\bward\s+\d+\b/gi, "")
    .replace(/^greater\s+/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[,\s-]+|[,\s-]+$/g, "")
    .trim();
}

function nearbyLabel(name: string, context = ""): string {
  const cleanName = cleanNearbyPart(name);
  const cleanContext = cleanNearbyPart(context);
  if (!cleanContext || cleanContext.toLowerCase() === cleanName.toLowerCase() || cleanName.toLowerCase().includes(cleanContext.toLowerCase())) {
    return cleanName;
  }
  return `${cleanName}, ${cleanContext}`;
}

function uniqueNearbyPlaces(places: NearbyPlace[], limit = 14): NearbyPlace[] {
  const unique: NearbyPlace[] = [];
  for (const place of places) {
    if (!place.label || !isSouthAfricaCoordinate(place.lat, place.lng)) continue;
    const duplicate = unique.some((item) =>
      item.label.toLowerCase() === place.label.toLowerCase()
      || (Math.abs(item.lat - place.lat) < 0.0002 && Math.abs(item.lng - place.lng) < 0.0002));
    if (!duplicate) unique.push(place);
  }
  return unique.slice(0, limit);
}

function balancedNearbyPlaces(places: NearbyPlace[]): NearbyPlace[] {
  const landmarks = places.filter((place) => place.landmark).sort((a, b) => a.distance - b.distance);
  const communities = places.filter((place) => !place.landmark).sort((a, b) => a.distance - b.distance);
  const balanced: NearbyPlace[] = [];
  for (let index = 0; index < Math.max(landmarks.length, communities.length); index += 1) {
    if (communities[index]) balanced.push(communities[index]);
    if (landmarks[index]) balanced.push(landmarks[index]);
  }
  return uniqueNearbyPlaces(balanced);
}

async function photonNearbyPlaces(lat: number, lng: number): Promise<NearbyPlace[]> {
  const reverseUrl = new URL("https://photon.komoot.io/reverse");
  reverseUrl.searchParams.set("lat", String(lat));
  reverseUrl.searchParams.set("lon", String(lng));
  const reverseResponse = await fetch(reverseUrl, { headers: { Accept: "application/json" } });
  if (!reverseResponse.ok) return [];
  const reverse = await reverseResponse.json() as { features?: PhotonFeature[] };
  const current = (reverse.features || []).find((feature) => feature.properties?.countrycode === "ZA");
  const currentProperties = current?.properties || {};
  const contextCandidates = ["locality", "city", "district", "county", "name"]
    .map((key) => cleanNearbyPart(nearbyText(currentProperties[key])))
    .filter((value) => value && !/^limpopo|south africa$/i.test(value));
  const context = contextCandidates[0];
  if (!context) return [];

  const searchUrl = new URL("https://photon.komoot.io/api/");
  searchUrl.searchParams.set("q", context);
  searchUrl.searchParams.set("lat", String(lat));
  searchUrl.searchParams.set("lon", String(lng));
  searchUrl.searchParams.set("limit", "30");
  const searchResponse = await fetch(searchUrl, { headers: { Accept: "application/json" } });
  if (!searchResponse.ok) return [];
  const search = await searchResponse.json() as { features?: PhotonFeature[] };
  const places = (search.features || []).flatMap((feature): NearbyPlace[] => {
    const coordinates = feature.geometry?.coordinates;
    const properties = feature.properties || {};
    if (!coordinates || properties.countrycode !== "ZA") return [];
    const [placeLng, placeLat] = coordinates;
    if (!Number.isFinite(placeLat) || !Number.isFinite(placeLng)) return [];
    const distance = haversineKm(lat, lng, placeLat, placeLng);
    if (distance > 40) return [];
    const name = nearbyText(properties.name);
    const osmValue = nearbyText(properties.osm_value);
    if (!name || !NEARBY_OSM_VALUES.has(osmValue) || /\bward\s+\d+\b|municipality/i.test(name)) return [];
    const placeContext = nearbyText(properties.locality) || nearbyText(properties.city);
    return [{
      label: nearbyLabel(name, placeContext),
      lat: placeLat,
      lng: placeLng,
      distance,
      landmark: !["town", "village", "suburb", "neighbourhood", "locality"].includes(osmValue),
    }];
  });
  return balancedNearbyPlaces(places);
}

async function nearbyPlaces(lat: number, lng: number): Promise<Array<{ label: string; lat: number; lng: number }>> {
  if (!isSouthAfricaCoordinate(lat, lng)) return [];
  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cacheUrl = `https://easyride-geocode-cache.invalid/nearby?point=${encodeURIComponent(cacheKey)}`;
  const cache = caches.default;
  const cached = await cache.match(cacheUrl);
  if (cached) return cached.json();

  let places: NearbyPlace[];
  try {
    const query = `[out:json][timeout:12];area["ISO3166-1"="ZA"][admin_level=2]->.country;(
      node(area.country)(around:25000,${lat},${lng})["name"]["place"~"^(town|village|suburb|neighbourhood|locality)$"];
      node(area.country)(around:18000,${lat},${lng})["name"]["amenity"~"^(hospital|clinic|taxi_station|bus_station|marketplace)$"];
      node(area.country)(around:18000,${lat},${lng})["name"]["shop"="mall"];
      node(area.country)(around:18000,${lat},${lng})["name"]["leisure"~"^(stadium|sports_centre)$"];
    );out body;`;
    const upstream = new URL("https://overpass.kumi.systems/api/interpreter");
    upstream.searchParams.set("data", query);
    const response = await fetch(upstream, {
      headers: { Accept: "application/json", "User-Agent": "EasyRide/1.0 nearby-place search" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok || !(response.headers.get("content-type") || "").includes("json")) throw new Error("Nearby OpenStreetMap lookup failed");
    const data = await response.json() as { elements?: NearbyElement[] };
    places = (data.elements || []).flatMap((element): NearbyPlace[] => {
      if (!Number.isFinite(element.lat) || !Number.isFinite(element.lon)) return [];
      const placeLat = Number(element.lat);
      const placeLng = Number(element.lon);
      const tags = element.tags || {};
      const name = tags.name?.trim();
      if (!name) return [];
      const placeContext = tags["addr:village"] || tags["addr:town"] || tags["addr:city"] || tags["addr:suburb"] || "";
      return [{
        label: nearbyLabel(name, placeContext),
        lat: placeLat,
        lng: placeLng,
        distance: haversineKm(lat, lng, placeLat, placeLng),
        landmark: Boolean(tags.amenity || tags.shop || tags.leisure),
      }];
    });
  } catch {
    places = [];
  }

  const balanced = places.length ? balancedNearbyPlaces(places) : await photonNearbyPlaces(lat, lng).catch(() => []);
  const results = balanced.map(({ label, lat: placeLat, lng: placeLng }) => ({ label, lat: placeLat, lng: placeLng }));
  if (results.length) {
    await cache.put(cacheUrl, new Response(JSON.stringify(results), {
      headers: { "Cache-Control": "public, max-age=21600", "Content-Type": "application/json" },
    }));
  }
  return results;
}

function publicJobSelect(): string {
  return `SELECT j.id, j.reference, j.job_type, j.status, j.payment_method, j.rider_name, j.rider_phone,
    j.pickup_lat, j.pickup_lng, j.pickup_place_name, j.pickup_note,
    j.dropoff_lat, j.dropoff_lng, j.dropoff_place_name, j.dropoff_note,
    j.distance_km, j.estimated_fare_zar, j.eta_minutes, j.parcel_receiver_name, j.parcel_note,
    j.payment_status, j.processing_fee_cents, j.platform_commission_cents, j.driver_net_cents,
    j.pf_payment_id, j.paid_at,
    j.created_at, j.accepted_at, j.arrived_at, j.completed_at,
    d.full_name AS driver_name, d.business_name AS driver_business_name,
    d.phone AS driver_phone, d.vehicle_make_color, d.plate_number
    FROM jobs j LEFT JOIN drivers d ON d.id = j.driver_id`;
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, "") || "/";
  const origin = request.headers.get("Origin");

  if (path === "/health" && request.method === "GET") {
    const row = await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    return json({ ok: true, db: row?.ok === 1, timestamp: new Date().toISOString() }, 200, origin);
  }

  if (path === "/availability" && request.method === "GET") {
    await enforceSuspensions(env);
    const counts = await env.DB.prepare(
      `SELECT COUNT(*) AS online,
       COALESCE(SUM(CASE WHEN active_job_id IS NULL THEN 1 ELSE 0 END), 0) AS available,
       COALESCE(SUM(CASE WHEN active_job_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS busy
       FROM drivers WHERE is_verified = 1 AND is_online = 1 AND status = 'ACTIVE'`,
    ).first();
    return json({ online: 0, available: 0, busy: 0, ...counts }, 200, origin);
  }

  if (path === "/geocode/search" && request.method === "GET") {
    const query = required(url.searchParams.get("q"), "Place", 120);
    const raw = await nominatim("search", new URLSearchParams({ q: query, countrycodes: "za", limit: "5" })) as Array<Record<string, unknown>>;
    const results = raw.map((item) => ({
      label: String(item.display_name || "Selected place"),
      lat: Number(item.lat),
      lng: Number(item.lon),
    })).filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng));
    return json({ results }, 200, origin);
  }

  if (path === "/geocode/nearby" && request.method === "GET") {
    const lat = coordinate(url.searchParams.get("lat"), "latitude");
    const lng = coordinate(url.searchParams.get("lng"), "longitude");
    return json({ results: await nearbyPlaces(lat, lng) }, 200, origin);
  }

  if (path === "/geocode/reverse" && request.method === "GET") {
    const lat = coordinate(url.searchParams.get("lat"), "latitude");
    const lng = coordinate(url.searchParams.get("lng"), "longitude");
    const raw = await nominatim("reverse", new URLSearchParams({ lat: String(lat), lon: String(lng), zoom: "18" })) as Record<string, unknown>;
    return json({ label: String(raw.display_name || "Current location"), lat, lng }, 200, origin);
  }

  if (path === "/auth/driver/register" && request.method === "POST") {
    const input = await body<Record<string, unknown>>(request);
    if (input.terms_accepted !== true) throw new ApiError(400, "Accept the Terms of Service to register");
    const driverPhone = phone(input.phone);
    const driverPlate = plate(input.plate_number);
    const driverPin = pin(input.pin);
    const photo = required(input.plate_photo_ref, "Number-plate photo", 240_000);
    if (!/^data:image\/(jpeg|webp);base64,/.test(photo)) throw new ApiError(400, "Upload a JPEG or WebP plate photo");
    const existing = await env.DB.prepare("SELECT 1 FROM drivers WHERE phone = ? OR plate_number = ?")
      .bind(driverPhone, driverPlate).first();
    if (existing) throw new ApiError(409, "That phone or plate is already registered");
    const driverId = id("drv");
    const hashed = await hashPin(driverPin);
    await env.DB.prepare(
      `INSERT INTO drivers
       (id, full_name, business_name, phone, pin_hash, pin_salt, vehicle_make_color, plate_number, plate_photo_ref,
        terms_accepted_at, terms_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)`,
    ).bind(
      driverId, required(input.full_name, "Full name", 100), optional(input.business_name, 100), driverPhone,
      hashed.hash, hashed.salt, required(input.vehicle_make_color, "Vehicle make and colour", 100), driverPlate, photo, TERMS_VERSION,
    ).run();
    const token = await createSession(env, driverId);
    return json({ token, driver: { id: driverId, phone: driverPhone, is_verified: 0 }, message: "Registration received. An admin must verify you before you can accept jobs." }, 201, origin);
  }

  if (path === "/auth/driver/login" && request.method === "POST") {
    const input = await body<Record<string, unknown>>(request);
    const driverPhone = phone(input.phone);
    const driverPin = pin(input.pin);
    const driver = await env.DB.prepare(
      "SELECT id, pin_hash, pin_salt, failed_login_attempts, locked_until FROM drivers WHERE phone = ?",
    ).bind(driverPhone).first<{ id: string; pin_hash: string; pin_salt: string | null; failed_login_attempts: number; locked_until: string | null }>();
    if (!driver) throw new ApiError(401, "Incorrect phone or PIN");
    if (driver.locked_until && new Date(driver.locked_until).getTime() > Date.now()) {
      throw new ApiError(429, "Too many attempts. Try again later or reset your PIN");
    }
    const hashed = driver.pin_salt ? await hashPin(driverPin, driver.pin_salt) : null;
    if (!hashed || !safeEqual(hashed.hash, driver.pin_hash)) {
      const attempts = (driver.failed_login_attempts || 0) + 1;
      const lockedUntil = attempts >= 5 ? isoAfter(15, "minutes") : null;
      await env.DB.prepare("UPDATE drivers SET failed_login_attempts = ?, locked_until = ? WHERE id = ?")
        .bind(attempts >= 5 ? 0 : attempts, lockedUntil, driver.id).run();
      throw new ApiError(401, attempts >= 5 ? "Too many attempts. Sign-in locked for 15 minutes" : "Incorrect phone or PIN");
    }
    await env.DB.prepare("UPDATE drivers SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?").bind(driver.id).run();
    return json({ token: await createSession(env, driver.id) }, 200, origin);
  }

  if (path === "/auth/driver/logout" && request.method === "POST") {
    const token = bearer(request);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
    return json({ ok: true }, 200, origin);
  }

  if (path === "/auth/driver/forgot-pin" && request.method === "POST") {
    const input = await body<Record<string, unknown>>(request);
    const driverPhone = phone(input.phone);
    const driverPlate = input.plate_number ? plate(input.plate_number) : null;
    const driver = await env.DB.prepare("SELECT id, plate_number FROM drivers WHERE phone = ?").bind(driverPhone).first<{ id: string; plate_number: string }>();
    if (driver && (!driverPlate || driverPlate === driver.plate_number)) {
      const current = await env.DB.prepare(
        "SELECT 1 FROM pin_reset_requests WHERE driver_id = ? AND status = 'PENDING' AND expires_at > datetime('now')",
      ).bind(driver.id).first();
      if (!current) {
        await env.DB.prepare("INSERT INTO pin_reset_requests (id, driver_id, phone, plate_number, expires_at) VALUES (?, ?, ?, ?, ?)")
          .bind(id("rst"), driver.id, driverPhone, driverPlate, isoAfter(RESET_TTL_MINUTES, "minutes")).run();
      }
    }
    return json({ message: "If the details match, your request is waiting for admin verification. Call the EasyRide admin to complete verification." }, 202, origin);
  }

  if (path === "/auth/driver/reset-pin" && request.method === "POST") {
    const input = await body<Record<string, unknown>>(request);
    const driverPhone = phone(input.phone);
    const code = required(input.code, "Reset code", 12).toUpperCase();
    const newPin = pin(input.new_pin);
    const reset = await env.DB.prepare(
      `SELECT id, driver_id, reset_code_hash FROM pin_reset_requests
       WHERE phone = ? AND status = 'APPROVED' AND used = 0 AND expires_at > datetime('now')
       ORDER BY approved_at DESC LIMIT 1`,
    ).bind(driverPhone).first<{ id: string; driver_id: string; reset_code_hash: string }>();
    if (!reset || !safeEqual(await sha256(code), reset.reset_code_hash)) throw new ApiError(400, "Invalid or expired reset code");
    const hashed = await hashPin(newPin);
    await env.DB.batch([
      env.DB.prepare("UPDATE drivers SET pin_hash = ?, pin_salt = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?")
        .bind(hashed.hash, hashed.salt, reset.driver_id),
      env.DB.prepare("UPDATE pin_reset_requests SET status = 'USED', used = 1, used_at = datetime('now') WHERE id = ? AND used = 0").bind(reset.id),
      env.DB.prepare("DELETE FROM sessions WHERE driver_id = ?").bind(reset.driver_id),
    ]);
    return json({ message: "PIN updated. You can sign in now." }, 200, origin);
  }

  if (path === "/jobs" && request.method === "POST") {
    const input = await body<Record<string, unknown>>(request);
    const booking = await parseBooking(input, env);
    const jobId = id("job");
    const reference = numericReference();
    const accessToken = randomToken(24);
    const fees = fareBreakdown(booking.fareZar, "CASH");
    await env.DB.prepare(
      `INSERT INTO jobs
       (id, reference, rider_token_hash, job_type, payment_method, rider_name, rider_phone,
        pickup_lat, pickup_lng, pickup_place_name, pickup_note,
        dropoff_lat, dropoff_lng, dropoff_place_name, dropoff_note,
        distance_km, estimated_fare_zar, parcel_receiver_name, parcel_receiver_phone, parcel_note,
        platform_commission_cents, driver_net_cents)
       VALUES (?, ?, ?, ?, 'CASH', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      jobId, reference, await sha256(accessToken), booking.jobType,
      booking.riderName, booking.riderPhone,
      booking.pickupLat, booking.pickupLng, booking.pickupPlaceName, booking.pickupNote,
      booking.dropoffLat, booking.dropoffLng, booking.dropoffPlaceName, booking.dropoffNote,
      Number(booking.distanceKm.toFixed(1)), booking.fareZar, booking.receiverName, booking.receiverPhone, booking.parcelNote,
      fees.platformCommissionCents, fees.driverNetCents,
    ).run();
    const job = await env.DB.prepare(`${publicJobSelect()} WHERE j.id = ?`).bind(jobId).first();
    return json({ job, access_token: accessToken, distance_km: Number(booking.distanceKm.toFixed(1)) }, 201, origin);
  }

  if (path === "/api/payments/payfast/trip" && request.method === "POST") {
    const input = await body<Record<string, unknown>>(request);
    const booking = await parseBooking(input, env);
    const jobId = id("job");
    const paymentId = id("pay");
    const reference = numericReference();
    const accessToken = randomToken(24);
    const fees = fareBreakdown(booking.fareZar, "ONLINE");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO jobs
         (id, reference, rider_token_hash, job_type, payment_method, rider_name, rider_phone,
          pickup_lat, pickup_lng, pickup_place_name, pickup_note,
          dropoff_lat, dropoff_lng, dropoff_place_name, dropoff_note,
          distance_km, estimated_fare_zar, parcel_receiver_name, parcel_receiver_phone, parcel_note,
          payment_status, processing_fee_cents, platform_commission_cents, driver_net_cents)
         VALUES (?, ?, ?, ?, 'ONLINE', ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          'PENDING_PAYMENT', ?, ?, ?)`,
      ).bind(
        jobId, reference, await sha256(accessToken), booking.jobType,
        booking.riderName, booking.riderPhone,
        booking.pickupLat, booking.pickupLng, booking.pickupPlaceName, booking.pickupNote,
        booking.dropoffLat, booking.dropoffLng, booking.dropoffPlaceName, booking.dropoffNote,
        Number(booking.distanceKm.toFixed(1)), booking.fareZar, booking.receiverName, booking.receiverPhone, booking.parcelNote,
        fees.processingFeeCents, fees.platformCommissionCents, fees.driverNetCents,
      ),
      env.DB.prepare(
        `INSERT INTO payfast_payments
         (m_payment_id, payment_kind, job_id, expected_amount_cents) VALUES (?, 'TRIP', ?, ?)`,
      ).bind(paymentId, jobId, fees.totalCents),
    ]);
    const fields = payfastFields(env, request, origin, paymentId, fees.totalCents, `EasyRide ${booking.jobType.toLowerCase()} ${reference}`, "TRIP", jobId);
    const job = await env.DB.prepare(`${publicJobSelect()} WHERE j.id = ?`).bind(jobId).first();
    return json({ job, access_token: accessToken, process_url: env.PAYFAST_PROCESS_URL, fields: Object.fromEntries(fields) }, 201, origin);
  }

  if (path === "/api/payments/payfast/itn" && request.method === "POST") {
    const raw = await request.text();
    const params = new URLSearchParams(raw);
    const signature = params.get("signature") || "";
    const calculated = payfastSignature(Array.from(params.entries()), env.PAYFAST_LIVE_PASSPHRASE);
    if (!signature || !safeEqual(signature.toLowerCase(), calculated)) throw new ApiError(400, "Invalid payment signature");
    if (params.get("merchant_id") !== env.PAYFAST_LIVE_MERCHANT_ID) throw new ApiError(400, "Invalid payment merchant");
    if (params.get("payment_status") !== "COMPLETE") throw new ApiError(400, "Payment is not complete");

    const validation = await fetch(env.PAYFAST_VALIDATE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: rawWithoutSignature(raw),
    });
    if (!validation.ok || (await validation.text()).trim() !== "VALID") throw new ApiError(400, "Payment validation failed");

    const paymentId = required(params.get("m_payment_id"), "Payment ID", 120);
    const payment = await env.DB.prepare(
      "SELECT * FROM payfast_payments WHERE m_payment_id = ?",
    ).bind(paymentId).first<Record<string, unknown>>();
    if (!payment) throw new ApiError(404, "Payment record not found");
    const paidCents = Math.round(Number(params.get("amount_gross")) * 100);
    if (!Number.isFinite(paidCents) || Math.abs(paidCents - Number(payment.expected_amount_cents)) > 1) {
      throw new ApiError(400, "Payment amount does not match");
    }
    if (payment.status === "COMPLETE") return new Response("OK", { status: 200 });
    const pfPaymentId = required(params.get("pf_payment_id"), "Payfast payment ID", 120);

    if (payment.payment_kind === "TRIP") {
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE payfast_payments SET status = 'COMPLETE', pf_payment_id = ?, processed_at = datetime('now')
           WHERE m_payment_id = ? AND status = 'PENDING'`,
        ).bind(pfPaymentId, paymentId),
        env.DB.prepare(
          `UPDATE jobs SET payment_status = 'PAID', pf_payment_id = ?, paid_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ? AND payment_method = 'ONLINE' AND payment_status = 'PENDING_PAYMENT'`,
        ).bind(pfPaymentId, payment.job_id),
      ]);
    } else {
      const driverId = String(payment.driver_id);
      const amount = Number(payment.expected_amount_cents);
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE drivers SET
             service_fee_owed_cents = MAX(0, service_fee_owed_cents - ?),
             oldest_unpaid_fee_at = CASE WHEN service_fee_owed_cents <= ? THEN NULL ELSE oldest_unpaid_fee_at END,
             status = CASE WHEN service_fee_owed_cents <= ? THEN 'ACTIVE' ELSE status END,
             updated_at = datetime('now')
           WHERE id = ? AND EXISTS (
             SELECT 1 FROM payfast_payments WHERE m_payment_id = ? AND status = 'PENDING'
           )`,
        ).bind(amount, amount, amount, driverId, paymentId),
        env.DB.prepare(
          `INSERT OR IGNORE INTO driver_ledger
           (id, driver_id, entry_type, service_fee_cents, reference)
           SELECT ?, ?, 'SERVICE_FEE_PAID', ?, ?
           WHERE EXISTS (SELECT 1 FROM payfast_payments WHERE m_payment_id = ? AND status = 'PENDING')`,
        ).bind(id("led"), driverId, -amount, pfPaymentId, paymentId),
        env.DB.prepare(
          `UPDATE payfast_payments SET status = 'COMPLETE', pf_payment_id = ?, processed_at = datetime('now')
           WHERE m_payment_id = ? AND status = 'PENDING'`,
        ).bind(pfPaymentId, paymentId),
      ]);
    }
    return new Response("OK", { status: 200 });
  }

  if (path === "/jobs/lookup" && request.method === "POST") {
    const input = await body<Record<string, unknown>>(request);
    const riderPhone = phone(input.phone);
    const reference = required(input.reference, "Trip reference", 20).toUpperCase();
    const match = await env.DB.prepare("SELECT id FROM jobs WHERE rider_phone = ? AND reference = ?")
      .bind(riderPhone, reference).first<{ id: string }>();
    if (!match) throw new ApiError(404, "Trip not found. Check the phone and reference");
    const accessToken = randomToken(24);
    await env.DB.prepare("UPDATE jobs SET rider_token_hash = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(await sha256(accessToken), match.id).run();
    const job = await env.DB.prepare(`${publicJobSelect()} WHERE j.id = ?`).bind(match.id).first();
    return json({ job, access_token: accessToken }, 200, origin);
  }

  if (path === "/jobs/active" && request.method === "POST") {
    const input = await body<Record<string, unknown>>(request);
    const riderPhone = phone(input.phone);
    const match = await env.DB.prepare(
      "SELECT id FROM jobs WHERE rider_phone = ? AND status IN ('REQUESTED','ACCEPTED','ARRIVED') ORDER BY created_at DESC LIMIT 1",
    ).bind(riderPhone).first<{ id: string }>();
    if (!match) throw new ApiError(404, "No active ride or parcel was found for this number");
    const accessToken = randomToken(24);
    await env.DB.prepare("UPDATE jobs SET rider_token_hash = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(await sha256(accessToken), match.id).run();
    const job = await env.DB.prepare(`${publicJobSelect()} WHERE j.id = ?`).bind(match.id).first();
    return json({ job, access_token: accessToken }, 200, origin);
  }

  const jobMatch = path.match(/^\/jobs\/([^/]+)$/);
  if (jobMatch && request.method === "GET") {
    await requireJobAccess(request, env, jobMatch[1]);
    const job = await env.DB.prepare(`${publicJobSelect()} WHERE j.id = ?`).bind(jobMatch[1]).first();
    if (!job) throw new ApiError(404, "Trip not found");
    return json({ job }, 200, origin);
  }

  const cancelMatch = path.match(/^\/jobs\/([^/]+)\/cancel$/);
  if (cancelMatch && request.method === "POST") {
    const role = await requireJobAccess(request, env, cancelMatch[1]);
    if (role !== "RIDER") throw new ApiError(403, "Only the customer can cancel this trip");
    const results = await env.DB.batch([
      env.DB.prepare(
        "UPDATE jobs SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ? AND status IN ('REQUESTED','ACCEPTED')",
      ).bind(cancelMatch[1]),
      env.DB.prepare(
        `UPDATE drivers SET active_job_id = NULL, updated_at = datetime('now')
         WHERE active_job_id = ? AND EXISTS (SELECT 1 FROM jobs WHERE id = ? AND status = 'CANCELLED')`,
      ).bind(cancelMatch[1], cancelMatch[1]),
    ]);
    if (!results[0].meta.changes) throw new ApiError(409, "This trip can no longer be cancelled because the driver has arrived or it is already closed");
    return json({ ok: true, status: "CANCELLED" }, 200, origin);
  }

  const messageMatch = path.match(/^\/jobs\/([^/]+)\/messages$/);
  if (messageMatch && request.method === "GET") {
    await requireJobAccess(request, env, messageMatch[1]);
    const messages = await env.DB.prepare(
      "SELECT id, sender_role, message, created_at FROM job_messages WHERE job_id = ? ORDER BY created_at ASC LIMIT 100",
    ).bind(messageMatch[1]).all();
    return json({ messages: messages.results }, 200, origin);
  }
  if (messageMatch && request.method === "POST") {
    const role = await requireJobAccess(request, env, messageMatch[1]);
    const input = await body<Record<string, unknown>>(request);
    const job = await env.DB.prepare("SELECT status FROM jobs WHERE id = ?").bind(messageMatch[1]).first<{ status: JobStatus }>();
    if (!job || ["COMPLETED", "CANCELLED"].includes(job.status)) throw new ApiError(409, "Chat is closed for this trip");
    await env.DB.prepare("INSERT INTO job_messages (id, job_id, sender_role, message) VALUES (?, ?, ?, ?)")
      .bind(id("msg"), messageMatch[1], role, required(input.message, "Message", 500)).run();
    return json({ ok: true }, 201, origin);
  }

  if (path === "/api/payments/payfast/service-fee" && request.method === "POST") {
    await enforceSuspensions(env);
    const driver = await requireDriver(request, env);
    const amountCents = Number(driver.service_fee_owed_cents || 0);
    if (amountCents <= 0) throw new ApiError(409, "There is no outstanding service fee to pay");
    const paymentId = id("pay");
    await env.DB.prepare(
      `INSERT INTO payfast_payments
       (m_payment_id, payment_kind, driver_id, expected_amount_cents) VALUES (?, 'SERVICE_FEE', ?, ?)`,
    ).bind(paymentId, driver.id, amountCents).run();
    const fields = payfastFields(
      env,
      request,
      origin,
      paymentId,
      amountCents,
      "EasyRide driver service fees",
      "SERVICE_FEE",
      String(driver.id),
    );
    return json({ process_url: env.PAYFAST_PROCESS_URL, fields: Object.fromEntries(fields) }, 201, origin);
  }

  if (path === "/driver/dashboard" && request.method === "GET") {
    await enforceSuspensions(env);
    const driver = await requireDriver(request, env);
    const requests = await env.DB.prepare(
      `SELECT id, reference, job_type, rider_name, pickup_lat, pickup_lng, pickup_place_name, pickup_note,
       dropoff_lat, dropoff_lng, dropoff_place_name, dropoff_note, distance_km,
       estimated_fare_zar, payment_method, payment_status, processing_fee_cents,
       platform_commission_cents, driver_net_cents, parcel_note, created_at
       FROM jobs WHERE status = 'REQUESTED'
       AND (payment_method = 'CASH' OR payment_status = 'PAID')
       ORDER BY created_at ASC LIMIT 30`,
    ).all();
    const active = driver.active_job_id
      ? await env.DB.prepare(`${publicJobSelect()} WHERE j.id = ? AND j.driver_id = ?`).bind(driver.active_job_id, driver.id).first()
      : null;
    const history = await env.DB.prepare(
      `SELECT id, reference, job_type, status, estimated_fare_zar, payment_method,
       processing_fee_cents, platform_commission_cents, driver_net_cents, completed_at, is_flagged
       FROM jobs WHERE driver_id = ? AND status IN ('COMPLETED', 'CANCELLED') ORDER BY COALESCE(completed_at, created_at) DESC LIMIT 5`,
    ).bind(driver.id).all();
    const ledger = await env.DB.prepare(
      `SELECT id, job_id, entry_type, trip_amount_cents, service_fee_cents, driver_net_cents, reference, created_at
       FROM driver_ledger WHERE driver_id = ? ORDER BY created_at DESC LIMIT 30`,
    ).bind(driver.id).all();
    const safeDriver = { ...driver };
    delete safeDriver.pin_hash;
    delete safeDriver.pin_salt;
    delete safeDriver.plate_photo_ref;
    return json({ driver: safeDriver, requests: requests.results, active_job: active, history: history.results, ledger: ledger.results }, 200, origin);
  }

  if (path === "/driver/availability" && request.method === "PATCH") {
    await enforceSuspensions(env);
    const driver = await requireDriver(request, env);
    const input = await body<Record<string, unknown>>(request);
    const online = booleanInt(input.is_online);
    if (online && driver.status !== "ACTIVE") throw new ApiError(403, "Pay outstanding service fees before going online");
    await env.DB.prepare("UPDATE drivers SET is_online = ?, updated_at = datetime('now') WHERE id = ?").bind(online, driver.id).run();
    return json({ is_online: online }, 200, origin);
  }

  const acceptMatch = path.match(/^\/driver\/jobs\/([^/]+)\/accept$/);
  if (acceptMatch && request.method === "POST") {
    await enforceSuspensions(env);
    const driver = await requireDriver(request, env);
    const jobId = acceptMatch[1];
    const results = await env.DB.batch([
      env.DB.prepare(
        `UPDATE drivers SET active_job_id = ?, updated_at = datetime('now')
         WHERE id = ? AND active_job_id IS NULL AND is_verified = 1 AND status = 'ACTIVE'
         AND EXISTS (SELECT 1 FROM jobs WHERE id = ? AND status = 'REQUESTED'
           AND (payment_method = 'CASH' OR payment_status = 'PAID'))`,
      ).bind(jobId, driver.id, jobId),
      env.DB.prepare(
        `UPDATE jobs SET status = 'ACCEPTED', driver_id = ?, accepted_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ? AND status = 'REQUESTED'
         AND (payment_method = 'CASH' OR payment_status = 'PAID')
         AND EXISTS (SELECT 1 FROM drivers WHERE id = ? AND active_job_id = ? AND is_verified = 1 AND status = 'ACTIVE')`,
      ).bind(driver.id, jobId, driver.id, jobId),
    ]);
    if ((results[0].meta.changes || 0) !== 1 || (results[1].meta.changes || 0) !== 1) {
      await env.DB.prepare(
        "UPDATE drivers SET active_job_id = NULL WHERE id = ? AND active_job_id = ? AND NOT EXISTS (SELECT 1 FROM jobs WHERE id = ? AND driver_id = ?)",
      ).bind(driver.id, jobId, jobId, driver.id).run();
      throw new ApiError(409, driver.is_verified !== 1 ? "Admin verification is required" : driver.status !== "ACTIVE" ? "Pay outstanding service fees before accepting jobs" : driver.active_job_id ? "Complete your active job first" : "This job was already accepted");
    }
    return json({ ok: true }, 200, origin);
  }

  const etaMatch = path.match(/^\/driver\/jobs\/([^/]+)\/eta$/);
  if (etaMatch && request.method === "PATCH") {
    const driver = await requireDriver(request, env);
    const input = await body<Record<string, unknown>>(request);
    const eta = Number(input.eta_minutes);
    if (!Number.isInteger(eta) || eta < 1 || eta > 180) throw new ApiError(400, "ETA must be between 1 and 180 minutes");
    const result = await env.DB.prepare(
      "UPDATE jobs SET eta_minutes = ?, updated_at = datetime('now') WHERE id = ? AND driver_id = ? AND status IN ('ACCEPTED', 'ARRIVED')",
    ).bind(eta, etaMatch[1], driver.id).run();
    if (!result.meta.changes) throw new ApiError(409, "This job is no longer active");
    return json({ eta_minutes: eta }, 200, origin);
  }

  const statusMatch = path.match(/^\/driver\/jobs\/([^/]+)\/status$/);
  if (statusMatch && request.method === "PATCH") {
    const driver = await requireDriver(request, env);
    const input = await body<Record<string, unknown>>(request);
    const next = input.status;
    const jobId = statusMatch[1];
    if (next === "ARRIVED") {
      const result = await env.DB.prepare(
        "UPDATE jobs SET status = 'ARRIVED', arrived_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND driver_id = ? AND status = 'ACCEPTED'",
      ).bind(jobId, driver.id).run();
      if (!result.meta.changes) throw new ApiError(409, "Job cannot be marked arrived");
    } else if (next === "COMPLETED") {
      const completedJob = await env.DB.prepare(
        `SELECT id, reference, payment_method, payment_status, estimated_fare_zar,
         platform_commission_cents, driver_net_cents
         FROM jobs WHERE id = ? AND driver_id = ? AND status IN ('ACCEPTED', 'ARRIVED')`,
      ).bind(jobId, driver.id).first<Record<string, unknown>>();
      if (!completedJob) throw new ApiError(409, "Job cannot be completed");
      if (completedJob.payment_method === "ONLINE" && completedJob.payment_status !== "PAID") {
        throw new ApiError(409, "Online payment has not been confirmed");
      }
      const completed = await env.DB.prepare(
        "UPDATE jobs SET status = 'COMPLETED', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND driver_id = ? AND status IN ('ACCEPTED', 'ARRIVED')",
      ).bind(jobId, driver.id).run();
      if (!completed.meta.changes) throw new ApiError(409, "Job cannot be completed");
      const baseFareCents = Math.round(Number(completedJob.estimated_fare_zar) * 100);
      const commissionCents = Number(completedJob.platform_commission_cents);
      const driverNetCents = Number(completedJob.driver_net_cents);
      const financeStatements = completedJob.payment_method === "CASH"
        ? [
            env.DB.prepare(
              `UPDATE drivers SET service_fee_owed_cents = service_fee_owed_cents + ?,
               oldest_unpaid_fee_at = COALESCE(oldest_unpaid_fee_at, datetime('now')), updated_at = datetime('now') WHERE id = ?`,
            ).bind(commissionCents, driver.id),
            env.DB.prepare(
              `INSERT INTO driver_ledger
               (id, driver_id, job_id, entry_type, trip_amount_cents, service_fee_cents, driver_net_cents, reference)
               VALUES (?, ?, ?, 'CASH_COMMISSION_OWED', ?, ?, ?, ?)`,
            ).bind(id("led"), driver.id, jobId, baseFareCents, commissionCents, driverNetCents, String(completedJob.reference)),
          ]
        : [
            env.DB.prepare(
              "UPDATE drivers SET payout_owed_cents = payout_owed_cents + ?, updated_at = datetime('now') WHERE id = ?",
            ).bind(driverNetCents, driver.id),
            env.DB.prepare(
              `INSERT INTO driver_ledger
               (id, driver_id, job_id, entry_type, trip_amount_cents, driver_net_cents, reference)
               VALUES (?, ?, ?, 'ONLINE_PAYOUT_EARNED', ?, ?, ?)`,
            ).bind(id("led"), driver.id, jobId, baseFareCents, driverNetCents, String(completedJob.reference)),
          ];
      await env.DB.batch([
        ...financeStatements,
        env.DB.prepare("UPDATE drivers SET active_job_id = NULL, updated_at = datetime('now') WHERE id = ? AND active_job_id = ?").bind(driver.id, jobId),
        env.DB.prepare(
          `DELETE FROM job_messages WHERE job_id IN (
             SELECT id FROM jobs WHERE driver_id = ? AND status = 'COMPLETED' AND is_flagged = 0
             ORDER BY completed_at DESC LIMIT -1 OFFSET 5
           )`,
        ).bind(driver.id),
        env.DB.prepare(
          `DELETE FROM jobs WHERE id IN (
             SELECT id FROM jobs WHERE driver_id = ? AND status = 'COMPLETED' AND is_flagged = 0
             ORDER BY completed_at DESC LIMIT -1 OFFSET 5
           )`,
        ).bind(driver.id),
      ]);
    } else {
      throw new ApiError(400, "Invalid job milestone");
    }
    return json({ ok: true, status: next }, 200, origin);
  }

  if (path === "/complaints" && request.method === "POST") {
    const input = await body<Record<string, unknown>>(request);
    const complaintPhone = phone(input.phone);
    const tripReference = optional(input.trip_reference, 20)?.toUpperCase() || null;
    if (tripReference && !/^[A-Z0-9]{6,20}$/.test(tripReference)) throw new ApiError(400, "Enter a valid trip code");
    const description = required(input.description, "Complaint description", 500);
    const linked = tripReference
      ? await env.DB.prepare("SELECT id, driver_id FROM jobs WHERE reference = ? AND rider_phone = ?")
          .bind(tripReference, complaintPhone).first<{ id: string; driver_id: string | null }>()
      : null;
    const complaintId = id("cmp");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO complaints (id, phone, trip_reference, job_id, driver_id, description)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(complaintId, complaintPhone, tripReference, linked?.id || null, linked?.driver_id || null, description),
      env.DB.prepare("UPDATE jobs SET is_flagged = 1 WHERE id = ?").bind(linked?.id || ""),
    ]);
    return json({ id: complaintId, message: "Your issue has been submitted for admin review" }, 201, origin);
  }

  if (path === "/admin/dashboard" && request.method === "GET") {
    requireAdmin(request, env);
    await enforceSuspensions(env);
    const [stats, drivers, resets, jobs, complaints, financials, ledger] = await Promise.all([
      env.DB.prepare(
        `SELECT COUNT(*) AS drivers,
         COALESCE(SUM(CASE WHEN is_verified = 1 THEN 1 ELSE 0 END), 0) AS verified_drivers,
         (SELECT COUNT(*) FROM jobs WHERE status IN ('REQUESTED','ACCEPTED','ARRIVED')) AS active_jobs,
         (SELECT COUNT(*) FROM jobs WHERE status = 'COMPLETED') AS completed_jobs,
         (SELECT COUNT(*) FROM complaints WHERE status = 'OPEN') AS open_complaints FROM drivers`,
      ).first(),
      env.DB.prepare(
        `SELECT id, full_name, business_name, phone, vehicle_make_color, plate_number, plate_photo_ref,
         is_verified, is_online, active_job_id, status, service_fee_owed_cents, payout_owed_cents,
         oldest_unpaid_fee_at, terms_accepted_at, terms_version, created_at
         FROM drivers ORDER BY created_at DESC LIMIT 100`,
      ).all(),
      env.DB.prepare(
        `SELECT r.id, r.driver_id, r.phone, r.plate_number, r.status, r.expires_at, r.created_at,
         d.full_name, d.vehicle_make_color, d.plate_number AS registered_plate
         FROM pin_reset_requests r JOIN drivers d ON d.id = r.driver_id
         WHERE r.status IN ('PENDING','APPROVED') ORDER BY r.created_at DESC LIMIT 50`,
      ).all(),
      env.DB.prepare(
        `SELECT j.id, j.reference, j.job_type, j.status, j.rider_name, j.rider_phone,
         j.estimated_fare_zar, j.payment_method, j.payment_status, j.processing_fee_cents,
         j.platform_commission_cents, j.driver_net_cents, j.pf_payment_id,
         j.is_flagged, j.created_at, j.completed_at, d.full_name AS driver_name
         FROM jobs j LEFT JOIN drivers d ON d.id = j.driver_id ORDER BY j.created_at DESC LIMIT 100`,
      ).all(),
      env.DB.prepare(
        `SELECT c.id, c.phone, c.trip_reference, c.description, c.status, c.created_at, c.resolved_at,
         j.id AS job_id, j.job_type, j.status AS job_status, d.full_name AS driver_name,
         d.plate_number AS driver_plate
         FROM complaints c
         LEFT JOIN jobs j ON j.id = c.job_id
         LEFT JOIN drivers d ON d.id = c.driver_id
         ORDER BY CASE c.status WHEN 'OPEN' THEN 0 ELSE 1 END, c.created_at DESC LIMIT 100`,
      ).all(),
      env.DB.prepare(
        `SELECT
         COALESCE((SELECT SUM(service_fee_owed_cents) FROM drivers), 0) AS service_fees_owed_cents,
         COALESCE((SELECT SUM(payout_owed_cents) FROM drivers), 0) AS payouts_owed_cents,
         COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN estimated_fare_zar * 100 ELSE 0 END), 0) AS completed_base_fare_cents,
         COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN estimated_fare_zar * 100 + processing_fee_cents ELSE 0 END), 0) AS completed_total_charged_cents,
         COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN platform_commission_cents ELSE 0 END), 0) AS commission_earned_cents,
         COALESCE(SUM(CASE WHEN status = 'COMPLETED' AND payment_method = 'ONLINE' THEN processing_fee_cents ELSE 0 END), 0) AS processing_fees_earned_cents,
         COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN platform_commission_cents + CASE WHEN payment_method = 'ONLINE' THEN processing_fee_cents ELSE 0 END ELSE 0 END), 0) AS platform_revenue_cents,
         COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN driver_net_cents ELSE 0 END), 0) AS driver_net_earned_cents,
         COALESCE(SUM(CASE WHEN payment_method = 'ONLINE' AND payment_status = 'PAID' THEN estimated_fare_zar * 100 + processing_fee_cents ELSE 0 END), 0) AS online_collected_cents
         FROM jobs`,
      ).first(),
      env.DB.prepare(
        `SELECT l.id, l.driver_id, l.job_id, l.entry_type, l.trip_amount_cents, l.service_fee_cents,
         l.driver_net_cents, l.reference, l.created_at, d.full_name AS driver_name
         FROM driver_ledger l JOIN drivers d ON d.id = l.driver_id
         ORDER BY l.created_at DESC LIMIT 200`,
      ).all(),
    ]);
    return json({
      stats,
      financials,
      drivers: drivers.results,
      reset_requests: resets.results,
      jobs: jobs.results,
      complaints: complaints.results,
      ledger: ledger.results,
    }, 200, origin);
  }

  if (path === "/admin/month-end/enforce" && request.method === "POST") {
    requireAdmin(request, env);
    return json({ ok: true, suspended: await enforceSuspensions(env) }, 200, origin);
  }

  const adminPayoutMatch = path.match(/^\/admin\/drivers\/([^/]+)\/payout-settled$/);
  if (adminPayoutMatch && request.method === "POST") {
    requireAdmin(request, env);
    const driver = await env.DB.prepare(
      "SELECT payout_owed_cents FROM drivers WHERE id = ?",
    ).bind(adminPayoutMatch[1]).first<{ payout_owed_cents: number }>();
    if (!driver) throw new ApiError(404, "Driver not found");
    if (driver.payout_owed_cents <= 0) throw new ApiError(409, "No payout is currently owed");
    const reference = id("payout");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO driver_ledger
         (id, driver_id, entry_type, driver_net_cents, reference)
         SELECT ?, ?, 'PAYOUT_SETTLED', ?, ? FROM drivers
         WHERE id = ? AND payout_owed_cents = ?`,
      ).bind(id("led"), adminPayoutMatch[1], -driver.payout_owed_cents, reference, adminPayoutMatch[1], driver.payout_owed_cents),
      env.DB.prepare(
        "UPDATE drivers SET payout_owed_cents = 0, updated_at = datetime('now') WHERE id = ? AND payout_owed_cents = ?",
      ).bind(adminPayoutMatch[1], driver.payout_owed_cents),
    ]);
    return json({ ok: true, reference, settled_cents: driver.payout_owed_cents }, 200, origin);
  }

  const adminDriverMatch = path.match(/^\/admin\/drivers\/([^/]+)$/);
  if (adminDriverMatch && request.method === "PATCH") {
    requireAdmin(request, env);
    const input = await body<Record<string, unknown>>(request);
    if (input.is_verified !== undefined) {
      await env.DB.prepare("UPDATE drivers SET is_verified = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(booleanInt(input.is_verified), adminDriverMatch[1]).run();
    }
    if (input.is_online !== undefined) {
      await env.DB.prepare("UPDATE drivers SET is_online = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(booleanInt(input.is_online), adminDriverMatch[1]).run();
    }
    if (input.status !== undefined) {
      if (input.status !== "ACTIVE" && input.status !== "SUSPENDED") throw new ApiError(400, "Choose ACTIVE or SUSPENDED");
      await env.DB.prepare(
        `UPDATE drivers SET status = ?,
         is_online = CASE WHEN ? = 'SUSPENDED' THEN 0 ELSE is_online END,
         oldest_unpaid_fee_at = CASE
           WHEN ? = 'ACTIVE' AND service_fee_owed_cents > 0 THEN datetime('now')
           ELSE oldest_unpaid_fee_at END,
         updated_at = datetime('now') WHERE id = ?`,
      ).bind(input.status, input.status, input.status, adminDriverMatch[1]).run();
    }
    return json({ ok: true }, 200, origin);
  }

  const adminResetMatch = path.match(/^\/admin\/pin-resets\/([^/]+)$/);
  if (adminResetMatch && request.method === "PATCH") {
    requireAdmin(request, env);
    const input = await body<Record<string, unknown>>(request);
    if (input.action === "reject") {
      await env.DB.prepare("UPDATE pin_reset_requests SET status = 'REJECTED' WHERE id = ? AND status = 'PENDING'").bind(adminResetMatch[1]).run();
      return json({ ok: true }, 200, origin);
    }
    if (input.action !== "approve") throw new ApiError(400, "Choose approve or reject");
    const code = randomToken(6).replace(/[-_]/g, "A").slice(0, 8).toUpperCase();
    const result = await env.DB.prepare(
      "UPDATE pin_reset_requests SET status = 'APPROVED', reset_code_hash = ?, approved_at = datetime('now'), expires_at = ? WHERE id = ? AND status = 'PENDING'",
    ).bind(await sha256(code), isoAfter(RESET_TTL_MINUTES, "minutes"), adminResetMatch[1]).run();
    if (!result.meta.changes) throw new ApiError(409, "Request was already handled");
    return json({ ok: true, reset_code: code, expires_in_minutes: RESET_TTL_MINUTES }, 200, origin);
  }

  const adminJobMatch = path.match(/^\/admin\/jobs\/([^/]+)\/flag$/);
  if (adminJobMatch && request.method === "PATCH") {
    requireAdmin(request, env);
    const input = await body<Record<string, unknown>>(request);
    await env.DB.prepare("UPDATE jobs SET is_flagged = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(booleanInt(input.is_flagged), adminJobMatch[1]).run();
    return json({ ok: true }, 200, origin);
  }

  const adminComplaintMatch = path.match(/^\/admin\/complaints\/([^/]+)$/);
  if (adminComplaintMatch && request.method === "PATCH") {
    requireAdmin(request, env);
    const result = await env.DB.prepare(
      "UPDATE complaints SET status = 'RESOLVED', resolved_at = datetime('now') WHERE id = ? AND status = 'OPEN'",
    ).bind(adminComplaintMatch[1]).run();
    if (!result.meta.changes) throw new ApiError(409, "Complaint is already resolved or unavailable");
    return json({ ok: true }, 200, origin);
  }
  if (adminComplaintMatch && request.method === "DELETE") {
    requireAdmin(request, env);
    const result = await env.DB.prepare("DELETE FROM complaints WHERE id = ? AND status = 'RESOLVED'").bind(adminComplaintMatch[1]).run();
    if (!result.meta.changes) throw new ApiError(409, "Resolve the complaint before deleting it");
    return json({ ok: true }, 200, origin);
  }

  throw new ApiError(404, "Not found");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    if (request.method === "OPTIONS") {
      if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.message }, error.status, origin);
      console.error(error);
      return json({ error: "Something went wrong. Please try again" }, 500, origin);
    }
  },
};
