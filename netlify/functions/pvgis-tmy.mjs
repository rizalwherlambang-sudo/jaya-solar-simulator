
export default async (request) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=1800"
  };

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers
    });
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
      !Number.isFinite(lat) ||
      lat < -90 || lat > 90 ||
      !Number.isFinite(lon) ||
      lon < -180 || lon > 180
    ) {
      return new Response(
        JSON.stringify({
          error: "Latitude/longitude tidak valid."
        }),
        { status: 400, headers }
      );
    }

    if (
      !Number.isFinite(angle) ||
      angle < 0 || angle > 90 ||
      !Number.isFinite(aspect) ||
      aspect < -180 || aspect > 180
    ) {
      return new Response(
        JSON.stringify({
          error: "Sudut modul atau azimuth tidak valid."
        }),
        { status: 400, headers }
      );
    }

    const base =
      "https://re.jrc.ec.europa.eu/api/v5_3/seriescalc";

    async function getSeries(tilt, azimuth) {
      const api = new URL(base);

      const params = {
        lat,
        lon,
        raddatabase: "PVGIS-ERA5",
        outputformat: "json",
        pvcalculation: 0,
        components: 0,
        usehorizon: 1,
        angle: tilt,
        aspect: azimuth,
        startyear: 2020,
        endyear: 2020
      };

      for (const [key, value] of Object.entries(params)) {
        api.searchParams.set(key, String(value));
      }

      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        60000
      );

      let response;

      try {
        response = await fetch(api, {
          headers: {
            Accept: "application/json"
          },
          signal: controller.signal
        });
      } finally {
        clearTimeout(timer);
      }

      const body = await response.text();

      if (!response.ok) {
        throw new Error(
          `PVGIS-ERA5 HTTP ${response.status}: ${body.slice(0, 1000)}`
        );
      }

      let data;

      try {
        data = JSON.parse(body);
      } catch {
        throw new Error(
          "Respons PVGIS bukan JSON valid."
        );
      }

      const hourly = data?.outputs?.hourly;

      if (!Array.isArray(hourly) || !hourly.length) {
        throw new Error(
          "PVGIS tidak mengembalikan outputs.hourly."
        );
      }

      if (
        !Object.prototype.hasOwnProperty.call(
          hourly[0] || {},
          "G(i)"
        )
      ) {
        throw new Error(
          "Kolom G(i) tidak ditemukan pada data hourly."
        );
      }

      return data;
    }

    // POA: mengikuti tilt dan azimuth modul.
    const tilted = await getSeries(angle, aspect);

    // GHI: simulasi bidang horizontal dengan tilt 0°.
    const horizontal = await getSeries(0, 0);

    tilted.ghi_outputs = horizontal.outputs;

    return new Response(
      JSON.stringify(tilted),
      {
        status: 200,
        headers
      }
    );

  } catch (e) {
    return new Response(
      JSON.stringify({
        error: e?.name === "AbortError"
          ? "PVGIS timeout setelah 60 detik."
          : (
              e?.message ||
              "Kesalahan proxy PVGIS."
            )
      }),
      {
        status: 502,
        headers
      }
    );
  }
};
