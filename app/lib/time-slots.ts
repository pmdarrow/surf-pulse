/**
 * Utilities for generating expected observation time slots based on station schedules.
 *
 * Fixed schedule stations (e.g., govt buoys at :05 hourly) use reportingMinutes.
 * Drifting schedule stations (e.g., Luna Ocean) project backwards from last observation.
 */

import type { Observation, Station } from "@db/schema";

export type ObservationSlot =
  | { type: "observation"; observation: Observation }
  | { type: "missing"; expectedTimestamp: string };

/**
 * Generate expected time slots for a fixed-schedule station, working backwards from endTime.
 *
 * @param reportingMinutes - Array of minutes past the hour when reports are expected (e.g., [5] or [23, 53])
 * @param endTime - End of the time window (newest, typically now)
 * @param count - Number of slots to generate
 * @returns Array of expected ISO timestamps (newest first)
 */
function generateFixedSlotsBackward(
  reportingMinutes: number[],
  endTime: Date,
  count: number
): string[] {
  const slots: string[] = [];
  const sortedMinutes = [...reportingMinutes].sort((a, b) => b - a); // Descending

  // Start from the hour containing endTime
  const current = new Date(endTime);
  current.setMinutes(0, 0, 0);

  while (slots.length < count) {
    for (const minute of sortedMinutes) {
      const slotTime = new Date(current);
      slotTime.setMinutes(minute, 0, 0);

      // Only include if not in the future
      if (slotTime <= endTime) {
        slots.push(slotTime.toISOString());
        if (slots.length >= count) break;
      }
    }
    // Move to previous hour
    current.setHours(current.getHours() - 1);
  }

  return slots;
}

/**
 * Generate expected time slots for a drifting-schedule station.
 * Projects from the latest observation backwards.
 *
 * @param intervalMinutes - Expected interval between reports (e.g., 60)
 * @param latestObservation - The most recent observation timestamp
 * @param endTime - End of the time window (newest, typically now)
 * @param count - Number of slots to generate
 * @returns Array of expected ISO timestamps (newest first)
 */
function generateDriftingSlotsBackward(
  intervalMinutes: number,
  latestObservation: Date,
  endTime: Date,
  count: number
): string[] {
  const slots: string[] = [];
  const intervalMs = intervalMinutes * 60 * 1000;

  // First, project forward from latest observation to endTime (if latest is before endTime)
  let current = new Date(latestObservation);
  while (current <= endTime) {
    slots.push(current.toISOString());
    current = new Date(current.getTime() + intervalMs);
  }

  // Then, project backwards from latest observation until we have enough
  current = new Date(latestObservation.getTime() - intervalMs);
  while (slots.length < count) {
    slots.push(current.toISOString());
    current = new Date(current.getTime() - intervalMs);
  }

  // Sort newest first
  return slots.sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
}

/**
 * Merge actual observations with expected time slots.
 * Produces a combined list with observations where available, and "missing" markers where expected but absent.
 *
 * @param observations - Actual observations (should be sorted newest first)
 * @param station - Station with schedule metadata
 * @param endTime - End of the time window (typically now)
 * @param latestTimestamp - The latest observation timestamp for this station (may be outside window)
 * @param maxSlots - Maximum number of slots to return (default 12)
 * @returns Array of ObservationSlot in chronological order (newest first)
 */
export function mergeWithExpectedSlots(
  observations: Observation[],
  station: Station,
  endTime: Date,
  latestTimestamp: string | null,
  maxSlots: number = 12
): ObservationSlot[] {
  // Parse reportingMinutes from JSON if present
  let reportingMinutes: number[] | null = null;
  if (station.reportingMinutes) {
    try {
      reportingMinutes = JSON.parse(station.reportingMinutes);
    } catch {
      reportingMinutes = null;
    }
  }

  const intervalMinutes = station.reportingIntervalMinutes;

  // If we don't have schedule info, just return observations as-is (limited)
  if (!intervalMinutes) {
    return observations
      .slice(0, maxSlots)
      .map((obs) => ({ type: "observation", observation: obs }));
  }

  // Generate expected slots working backwards from endTime
  // We generate more than needed to ensure we have enough after merging
  const generateCount = maxSlots + observations.length;
  let expectedSlots: string[];

  if (reportingMinutes && reportingMinutes.length > 0) {
    // Fixed schedule: generate slots backwards from endTime
    expectedSlots = generateFixedSlotsBackward(reportingMinutes, endTime, generateCount);
  } else if (latestTimestamp) {
    // Drifting schedule: project backwards from latest observation
    const latestTime = new Date(latestTimestamp);
    expectedSlots = generateDriftingSlotsBackward(
      intervalMinutes,
      latestTime,
      endTime,
      generateCount
    );
  } else {
    // No observations ever - can't generate expected slots
    return [];
  }

  // Create a map of actual observations by timestamp (with some tolerance for matching)
  const observationMap = new Map<string, Observation>();
  for (const obs of observations) {
    observationMap.set(obs.timestamp, obs);
  }

  // For matching, we allow a tolerance window (e.g., ±5 minutes)
  const toleranceMs = 5 * 60 * 1000;

  // Merge: for each expected slot, find matching observation or mark as missing
  const result: ObservationSlot[] = [];
  const usedObservations = new Set<string>();

  for (const expectedTs of expectedSlots) {
    const expectedTime = new Date(expectedTs).getTime();

    // Look for an observation within tolerance
    let matchedObs: Observation | null = null;
    for (const obs of observations) {
      if (usedObservations.has(obs.timestamp)) continue;

      const obsTime = new Date(obs.timestamp).getTime();
      if (Math.abs(obsTime - expectedTime) <= toleranceMs) {
        matchedObs = obs;
        usedObservations.add(obs.timestamp);
        break;
      }
    }

    if (matchedObs) {
      result.push({ type: "observation", observation: matchedObs });
    } else {
      result.push({ type: "missing", expectedTimestamp: expectedTs });
    }
  }

  // Add any observations that didn't match an expected slot (unexpected reports)
  for (const obs of observations) {
    if (!usedObservations.has(obs.timestamp)) {
      // Find the right position to insert (maintain chronological order)
      const obsTime = new Date(obs.timestamp).getTime();
      let insertIdx = result.findIndex((slot) => {
        const slotTime =
          slot.type === "observation"
            ? new Date(slot.observation.timestamp).getTime()
            : new Date(slot.expectedTimestamp).getTime();
        return obsTime > slotTime;
      });
      if (insertIdx === -1) insertIdx = result.length;
      result.splice(insertIdx, 0, { type: "observation", observation: obs });
    }
  }

  // Limit to maxSlots
  return result.slice(0, maxSlots);
}
