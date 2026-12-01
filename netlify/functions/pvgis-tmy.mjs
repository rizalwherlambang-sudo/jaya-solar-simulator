export default async (request) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=1800"
  };

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (request.method !== "GET") {
    return new Response(
      JSON.stringify({ error: "Method not allowed" }),
      { status: 405, headers }
    );
  }

  try {
    const u = new URL(request.url);
    const lat = Number(u.searchParams.get("lat"));
    const lon = Number(u.searchParams.get("lon"));
    const angle = Number(u.searchParams.get("angle") ?? 10);
    const aspect = Number(u.searchParams.get("aspect") ?? 0);

    if (
      !Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lon) || lon < -180 || lon > 180
    ) {
      return new Response(
        JSON.stringify({ error: "Latitude/longitude tidak valid." }),
        { status: 400, headers }
      );
    }

    if (
      !Number.isFinite(angle) || angle < 0 || angle > 90 ||
      !Number.isFinite(aspect) || aspect < -180 || aspect > 180
    ) {
      return new Response(
        JSON.stringify({ error: "Sudut modul atau azimuth tidak valid." }),
        { status: 400, headers }
      );
    }

    const api = new URL(
      "https://re.jrc.ec.europa.eu/api/v5_3/seriescalc"
    );

    const params = {
      lat,
      lon,
      raddatabase: "PVGIS-ERA5",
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
        headers: { Accept: "application/json" },
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    const body = await response.text();

    if (!response.ok) {
      return new Response(
        JSON.stringify({
          error: `PVGIS-ERA5 returned HTTP ${response.status}`,
          detail: body.slice(0, 1800)
        }),
        { status: 502, headers }
      );
    }

    let data;

    try {
      data = JSON.parse(body);
    } catch {
      return new Response(
        JSON.stringify({
          error: "Respons PVGIS bukan JSON valid.",
          detail: body.slice(0, 1000)
        }),
        { status: 502, headers }
      );
    }

    const hourly = data?.outputs?.hourly;

    if (!Array.isArray(hourly) || !hourly.length) {
      return new Response(
        JSON.stringify({
          error: "PVGIS-ERA5 tidak mengembalikan outputs.hourly.",
          response_keys: Object.keys(data || {}).join(", "),
          outputs_keys: Object.keys(data?.outputs || {}).join(", ")
        }),
        { status: 502, headers }
      );
    }

    if (!Object.prototype.hasOwnProperty.call(hourly[0] || {}, "G(i)")) {
      return new Response(
        JSON.stringify({
          error: "Kolom G(i) tidak ditemukan dalam data hourly.",
          detail: "Kolom tersedia: " +
            Object.keys(hourly[0] || {}).join(", ")
        }),
        { status: 502, headers }
      );
    }

    return new Response(
      JSON.stringify(data),
      { status: 200, headers }
    );

  } catch (e) {
    return new Response(
      JSON.stringify({
        error: e?.name === "AbortError"
          ? "PVGIS timeout setelah 60 detik."
          : (e?.message || "Kesalahan proxy PVGIS.")
      }),
      { status: 502, headers }
    );
  }
};
