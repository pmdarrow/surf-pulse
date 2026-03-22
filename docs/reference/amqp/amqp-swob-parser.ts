/**
 * REFERENCE ONLY — not currently in use. Kept here in case we revisit the
 * AMQP-based approach for ingesting Environment Canada data.
 *
 * SWOB-ML (Surface Weather Observation Markup Language) XML Parser
 *
 * Parses Environment Canada SWOB-ML observation XML files.
 * Used by the AMQP listener to extract observation data.
 */

export interface SwobObservation {
  // Station identification
  stationId?: string;
  stationName?: string;
  wmoId?: string;
  tcId?: string; // Transport Canada ID (land stations)
  latitude?: number;
  longitude?: number;

  // Timing
  observationTime?: Date;
  resultTime?: Date; // When the observation was processed/published

  // Wind (km/h for speed, degrees for direction)
  windSpeedKmh?: number;
  windGustKmh?: number;
  windDirDeg?: number;

  // Waves (meters for height, seconds for period)
  sigWaveHeightM?: number;
  sigWavePeriodS?: number;
  maxWaveHeightM?: number;
  peakWavePeriodS?: number;
  waveDirDeg?: number;

  // Temperature (Celsius)
  airTempC?: number;
  seaTempC?: number;
  dewPointC?: number;

  // Atmosphere
  humidityPct?: number;
  pressureHpa?: number;

  // Precipitation
  precip1hrMm?: number;
  precip24hrMm?: number;
}

/**
 * Extract element value from SWOB XML by name attribute.
 */
function extractElement(xml: string, name: string): string | undefined {
  // Match: <om:element name="NAME" ... value="VALUE" ... />
  // or: <om:element ... name="NAME" ... value="VALUE" ... />
  // Handles both attribute orderings
  const regex = new RegExp(
    `<[^>]*element[^>]*name=["']${name}["'][^>]*value=["']([^"']*)["'][^>]*>|` +
      `<[^>]*element[^>]*value=["']([^"']*)["'][^>]*name=["']${name}["'][^>]*>`,
    "i"
  );
  const match = xml.match(regex);
  return match?.[1] ?? match?.[2] ?? undefined;
}

/**
 * Extract timestamp from gml:timePosition element.
 */
function extractTimePosition(xml: string, parentTag: string): Date | undefined {
  // Match: <om:samplingTime><gml:TimeInstant><gml:timePosition>VALUE</gml:timePosition>
  const regex = new RegExp(
    `<om:${parentTag}[^>]*>.*?<gml:timePosition>([^<]+)</gml:timePosition>`,
    "is"
  );
  const match = xml.match(regex);
  if (match?.[1]) {
    const date = new Date(match[1]);
    return isNaN(date.getTime()) ? undefined : date;
  }
  return undefined;
}

/**
 * Parse a float value, returning undefined for missing/invalid values.
 */
function parseFloat(value: string | undefined): number | undefined {
  if (value === undefined || value === "" || value === "MSNG") return undefined;
  const num = Number.parseFloat(value);
  return isNaN(num) ? undefined : num;
}

/**
 * Parse an integer value, returning undefined for missing/invalid values.
 */
function parseInt(value: string | undefined): number | undefined {
  if (value === undefined || value === "" || value === "MSNG") return undefined;
  const num = Number.parseInt(value, 10);
  return isNaN(num) ? undefined : num;
}

/**
 * Parse a timestamp string to Date.
 */
function parseTimestamp(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return isNaN(date.getTime()) ? undefined : date;
}

/**
 * Parse SWOB-ML XML and extract observation data.
 */
export function parseSwobXml(xmlText: string): SwobObservation {
  const get = (name: string) => extractElement(xmlText, name);

  // Determine station type by checking for buoy-specific fields
  const isBuoy = xmlText.includes("moored_buoy") || get("avg_sig_wave_hgt_pst20mts") !== undefined;

  const obs: SwobObservation = {
    // Station identification
    stationId: get("msc_id"),
    stationName: get("stn_nam"),
    wmoId: get("wmo_synop_id"),
    tcId: get("tc_id"),
    latitude: parseFloat(get("lat")),
    longitude: parseFloat(get("long")),

    // Timing
    observationTime: parseTimestamp(get("date_tm")),
    resultTime: extractTimePosition(xmlText, "resultTime"),
  };

  if (isBuoy) {
    // Buoy-specific fields
    Object.assign(obs, {
      // Wind (10-minute averages)
      windSpeedKmh: parseFloat(get("avg_wnd_spd_pst10mts")),
      windGustKmh: parseFloat(get("max_wnd_spd_pst10mts")),
      windDirDeg: parseInt(get("avg_wnd_dir_pst10mts")),

      // Waves (20-minute averages)
      sigWaveHeightM: parseFloat(get("avg_sig_wave_hgt_pst20mts")),
      sigWavePeriodS: parseFloat(get("avg_sig_wave_pd_pst20mts")),
      maxWaveHeightM: parseFloat(get("max_wave_hgt_pst20mts")),
      peakWavePeriodS: parseFloat(get("pk_wave_pd_pst20mts")),
      waveDirDeg: parseInt(get("avg_pk_wave_dir_pst20mts")),

      // Temperature
      airTempC: parseFloat(get("avg_air_temp_pst10mts")),
      seaTempC: parseFloat(get("avg_sea_sfc_temp_pst10mts")),

      // Atmosphere
      pressureHpa: parseFloat(get("avg_mslp_pst10mts")),
    });
  } else {
    // Land station fields
    Object.assign(obs, {
      // Wind
      windSpeedKmh: parseFloat(get("avg_wnd_spd_10m_pst10mts")),
      windGustKmh: parseFloat(get("max_wnd_spd_10m_pst1hr")),
      windDirDeg: parseInt(get("avg_wnd_dir_10m_pst10mts")),

      // Temperature
      airTempC: parseFloat(get("air_temp")),
      dewPointC: parseFloat(get("dwpt_temp")),

      // Atmosphere
      humidityPct: parseFloat(get("rel_hum")),
      pressureHpa: parseFloat(get("mslp")),

      // Precipitation
      precip1hrMm: parseFloat(get("pcpn_amt_pst1hr")),
      precip24hrMm: parseFloat(get("pcpn_amt_pst24hrs")),
    });
  }

  return obs;
}
