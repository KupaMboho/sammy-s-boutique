/**
 * Metro resolves an image import to a number (its asset registry id), but
 * TypeScript has no idea — expo-env.d.ts covers this for an Expo app that has
 * one, and this project does not. Declared here so a logo can be a static
 * import rather than a `require()`, which the lint config forbids.
 */
declare module "*.png" {
  const asset: number;
  export default asset;
}
