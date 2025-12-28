declare module "magvar" {
  /**
   * Calculate magnetic variation (declination) for a given location.
   *
   * @param lat - Latitude in decimal degrees
   * @param lon - Longitude in decimal degrees
   * @param altitude - Altitude in km (optional, defaults to 0)
   * @returns Magnetic variation in degrees (negative = west)
   */
  export function magvar(lat: number, lon: number, altitude?: number): number;

  /**
   * Calculate magnetic variation with a specific Julian date.
   *
   * @param lat - Latitude in decimal degrees
   * @param lon - Longitude in decimal degrees
   * @param altitude - Altitude in km
   * @param julianDays - Julian days
   * @returns Magnetic variation in degrees (negative = west)
   */
  export function calculateMagVar(
    lat: number,
    lon: number,
    altitude: number,
    julianDays: number
  ): number;

  /**
   * Get the current Julian days.
   *
   * @returns Current Julian days
   */
  export function julianDaysNow(): number;
}
