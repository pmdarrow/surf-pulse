import { http, HttpResponse } from "msw/http";
import { describe, expect, it } from "vitest";
import { CANDHIS_STATION, fetchCandhisBuoyData } from "../candhis";
import { server } from "./setup";

const endpoint = "https://candhis.cerema.fr/_public_/campagne.php";
const { stationId } = CANDHIS_STATION;
const now = new Date("2026-11-11T03:10:00Z");

describe("Candhis observations", () => {
  it("joins public chart measurements by UTC time and excludes reports outside the import window", async () => {
    const html = String.raw`
      <h4>Campagne  97501 Saint-Pierre et Miquelon</h4>
      <script>
        arrDataPHP[0] = eval('[["2026-11-11 03:30",2.4,"<b>H1\/3 (m)<\/b>",4.6,"<b>Hmax (m)<\/b>"],["2026-11-10 23:30",2.5,"<b>H1\/3 (m)<\/b>",4.7,"<b>Hmax (m)<\/b>"],["2026-11-10 15:00",2.1,"<b>H1\/3 (m)<\/b>",3.6,"<b>Hmax (m)<\/b>"]]');
        arrDataPHP[1] = eval('[["2026-11-11 00:00",999.9999,"<b>Th1\/3 (s)<\/b>"],["2026-11-10 23:30",6.8,"<b>Th1\/3 (s)<\/b>"]]');
        arrDataPHP[2] = eval('[["2026-11-10 23:30",267,"<b>Dir. au pic (\u00b0)<\/b>"]]');
        arrDataPHP[3] = eval('[["2026-11-10 23:30",24,"<b>Etal. au pic (\u00b0)<\/b>"]]');
        arrDataPHP[4] = eval('[["2026-11-10 23:30",6.7,"<b>Temp. mer (\u00b0C)<\/b>"]]');
      </script>
    `;
    server.use(
      http.get(endpoint, ({ request }) => {
        expect(request.url).toBe(CANDHIS_STATION.webUrl);
        expect(request.headers.has("Authorization")).toBe(false);
        return HttpResponse.html(html);
      })
    );

    expect(await fetchCandhisBuoyData(stationId, now)).toEqual([
      {
        source: "candhis",
        stationId: "97501",
        timestamp: new Date("2026-11-10T23:30:00Z"),
        sigWaveHeightM: 2.5,
        maxWaveHeightM: 4.7,
        sigWavePeriodS: 6.8,
        waveDirDeg: 267,
        waveSpreadDeg: 24,
        seaTempC: 6.7,
      },
    ]);
  });

  it("returns no observations when the station page has no live charts", async () => {
    server.use(
      http.get(endpoint, () =>
        HttpResponse.html("<h4>Campagne 97501</h4><p>Pas de données temps réel</p>")
      )
    );

    expect(await fetchCandhisBuoyData(stationId, now)).toBeNull();
  });
});
