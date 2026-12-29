// Reuse the app's local r185 runtime; do not load a second copy of Three.js.
export const {
  BufferAttribute, ClampToEdgeWrapping, Color, DoubleSide,
  InterpolateDiscrete, InterpolateLinear, NoColorSpace, LinearFilter,
  LinearMipmapLinearFilter, LinearMipmapNearestFilter, MathUtils, Matrix4,
  MirroredRepeatWrapping, NearestFilter, NearestMipmapLinearFilter,
  NearestMipmapNearestFilter, PropertyBinding, RGBAFormat, RepeatWrapping,
  Scene, Source, SRGBColorSpace, CompressedTexture, Vector3, Quaternion,
  REVISION, ImageUtils,
} = globalThis.THREE;
