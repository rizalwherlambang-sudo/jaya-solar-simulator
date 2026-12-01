export default async (request) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=3600"
  };
  if (request.method === "OPTIONS") return new Response(null,{status:204,headers});
  if (request.method !== "GET") return new Response(JSON.stringify({error:"Method not allowed"}),{status:405,headers});

  try {
    const incoming=new URL(request.url);
    const lat=Number(incoming.searchParams.get("lat"));
    const lon=Number(incoming.searchParams.get("lon"));
    const angle=Number(incoming.searchParams.get("angle")??10);
    const aspect=Number(incoming.searchParams.get("aspect")??0);
    if(!Number.isFinite(lat)||lat < -90||lat > 90||!Number.isFinite(lon)||lon < -180||lon > 180)
      return new Response(JSON.stringify({error:"Latitude/longitude tidak valid."}),{status:400,headers});
    if(!Number.isFinite(angle)||angle < 0||angle > 90||!Number.isFinite(aspect)||aspect < -180||aspect > 180)
      return new Response(JSON.stringify({error:"Sudut modul atau azimuth tidak valid."}),{status:400,headers});

    // UI azimuth: 0=south, +/-180=north.
    // PVGIS v6 orientation: clockwise from north, 180=south.
    const orientation=((aspect+180)%360+360)%360;
    const api=new URL("https://photovoltaic-geographic-information-system.ec.europa.eu/api/v6/performance/broadband");
    const params={
      latitude:lat,longitude:lon,surface_tilt:angle,surface_orientation:orientation,
      start_time:"2020-01-01T00:00:00",end_time:"2020-12-31T23:00:00",
      frequency:"Hourly",timezone:"UTC",irradiance_source:"ERA5",analysis:"Simple"
    };
    for(const [k,v] of Object.entries(params))api.searchParams.set(k,String(v));

    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),45000);
    let response;
    try{response=await fetch(api,{headers:{Accept:"application/json"},signal:controller.signal});}
    finally{clearTimeout(timer);}
    const body=await response.text();
    if(!response.ok)return new Response(JSON.stringify({
      error:`PVGIS v6 returned HTTP ${response.status}`,detail:body.slice(0,1600)
    }),{status:502,headers});
    let parsed;
    try{parsed=JSON.parse(body);}catch{
      return new Response(JSON.stringify({error:"Respons PVGIS v6 bukan JSON valid.",detail:body.slice(0,800)}),{status:502,headers});
    }
    return new Response(JSON.stringify(parsed),{status:200,headers});
  }catch(error){
    const message=error?.name==="AbortError"?"Koneksi ke PVGIS timeout (45 detik).":(error?.message||"Kesalahan proxy PVGIS.");
    return new Response(JSON.stringify({error:message}),{status:502,headers});
  }
};
