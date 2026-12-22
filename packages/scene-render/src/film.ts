/**
 * Sums per pixel. Light is kept apart by how the first surface returned it (body or gloss), and
 * what that surface looks like is kept too, so noise can be removed from the light alone.
 */
export const FILM = {
  diffuse: 0,
  gloss: 3,
  /** Lamps, sky and glowing things seen directly: no noise, never blurred. */
  direct: 6,
  diffuseAlbedo: 9,
  glossAlbedo: 12,
  normal: 15,
  position: 18,
  roughness: 21,
  /** Samples that found a surface. */
  surface: 22,
  /** Sums of squares of the light without the colour. */
  diffuseMoment: 23,
  glossMoment: 24,
  count: 25,
} as const;
export const FILM_STRIDE = 26;
