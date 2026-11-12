export function mapHeaderClearance(element: HTMLElement): number {
  return parseFloat(getComputedStyle(element).getPropertyValue("--map-header-clearance")) || 0;
}
