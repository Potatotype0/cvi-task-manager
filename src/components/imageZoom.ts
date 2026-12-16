/** Zoom limits of the picture viewer, apart from the component so tests can load them. */
export const MIN_ZOOM = 1
export const MAX_ZOOM = 8
export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))
