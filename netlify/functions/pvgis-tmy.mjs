export default async (request) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=1800"
  };

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "GET") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });
  }

  try {
    const incoming = new URL(request.url);
    const lat = Number(incoming.searchParams.get("lat"));
    const lon = Number(incoming.searchParams.get("lon"));
    const angle = Number(incoming.searchParams.get("angle") ?? 10);
    const aspect = Number(incoming.searchParams.get("aspect") ?? 0);

    if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
        !Number.isFinite(lon) || lon < -180 || lon > 180) {
      return new Response(JSON.stringify({ error: "Latitude/longitude tidak valid." }), { status: 400, headers });
    }
    if (!Number.isFinite(angle) || angle < 0 || angle > 90 ||
        !Number.isFinite(aspect) || aspect < -180 || aspect > 180) {
      return new Response(JSON.stringify({ error: "Sudut modul atau azimuth tidak valid." }), { status: 400, headers });
    }

    // PVGIS-SARAH3 covers Europe, Africa and Asia, including Indonesia.
    const api = new URL("https://re.jrc.ec.europa.eu/api/v5_3/seriescalc");
    const params = {
      lat, lon,
      raddatabase: "PVGIS-SARAH3",
      outputformat: "json",
      pvcalculation: 0,
      components: 0,
      usehorizon: 1,
      angle,
      aspect,
      startyear: 2020,
      endyear: 2020
    };
    for (const [key, value] of Object.entries(params)) {
      api.searchParams.set(key, String(value));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    let response;
    try {
      response = await fetch(api, {
        method: "GET",
        headers: { "Accept": "application/json" },
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 204) {
      return new Response(JSON.stringify({
        error: "PVGIS mengembalikan HTTP 204 (tidak ada data).",
        detail: "Periksa koordinat dan ketersediaan database PVGIS-ERA5 untuk lokasi tersebut."
      }), { status: 502, headers });
    }

    const body = await response.text();
    if (!response.ok) {
      return new Response(JSON.stringify({
        error: `PVGIS 5.3 returned HTTP ${response.status}`,
        detail: body.slice(0, 1800)
      }), { status: 502, headers });
    }

    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      return new Response(JSON.stringify({
        error: "Respons PVGIS bukan JSON valid.",
        detail: body.slice(0, 1200)
      }), { status: 502, headers });
    }

    const hourly = parsed?.outputs?.hourly;
    if (!Array.isArray(hourly) || hourly.length === 0) {
      return new Response(JSON.stringify({
        error: "PVGIS tidak mengembalikan outputs.hourly.",
        response_keys: Object.keys(parsed || {}).join(", "),
        outputs_keys: Object.keys(parsed?.outputs || {}).join(", ")
      }), { status: 502, headers });
    }

    const first = hourly[0] || {};
    if (!Object.prototype.hasOwnProperty.call(first, "G(i)")) {
      return new Response(JSON.stringify({
        error: "Data hourly tidak memiliki kolom G(i).",
        detail: "Kolom yang diterima: " + Object.keys(first).join(", ")
      }), { status: 502, headers });
    }

    return new Response(JSON.stringify(parsed), { status: 200, headers });
  } catch (error) {
    const message = error?.name === "AbortError"
      ? "Koneksi PVGIS timeout setelah 60 detik."
      : (error?.message || "Kesalahan proxy PVGIS.");
    return new Response(JSON.stringify({ error: message }), { status: 502, headers });
  }
};
