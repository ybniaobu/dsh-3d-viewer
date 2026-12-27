// Three exports used by the lazy format chunks. Rebuild and rerun the chunk
// analysis when a loader starts using another export; this bridge keeps the
// entry bundle tree-shaken while sharing one Three instance with every chunk.
export {
  AmbientLight, AnimationClip, Bone, Box3,
  BufferAttribute, BufferGeometry, Cache, ClampToEdgeWrapping,
  Color, ColorManagement, Curve, DataTexture,
  DataTextureLoader, DataUtils, DefaultLoadingManager, DirectionalLight,
  DoubleSide, EquirectangularReflectionMapping, Euler, FileLoader,
  Float32BufferAttribute, FloatType, FrontSide, Group,
  HalfFloatType, ImageBitmapLoader, ImageLoader, InstancedBufferAttribute,
  InstancedMesh, InterleavedBuffer, InterleavedBufferAttribute, Interpolant,
  InterpolateBezier, InterpolateDiscrete, InterpolateLinear, Line,
  LineBasicMaterial, LineLoop, LineSegments, LinearFilter,
  LinearMipmapLinearFilter, LinearMipmapNearestFilter, LinearSRGBColorSpace, Loader,
  LoaderUtils, LoadingManager, Material, MathUtils,
  Matrix3, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, MeshPhongMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  MirroredRepeatWrapping, NearestFilter, NearestMipmapLinearFilter, NearestMipmapNearestFilter,
  NoColorSpace, NumberKeyframeTrack, Object3D, OrthographicCamera,
  PerspectiveCamera, PointLight, Points, PointsMaterial,
  PropertyBinding, Quaternion, QuaternionKeyframeTrack, RedFormat,
  RepeatWrapping, RGFormat, RGBAFormat, Scene,
  SRGBColorSpace, ShapeUtils, Skeleton, SkinnedMesh,
  Sphere, SpotLight, Texture, TextureLoader,
  Triangle, TriangleFanDrawMode, TriangleStripDrawMode, TrianglesDrawMode,
  Uint16BufferAttribute, UnsignedByteType, Vector2, Vector3,
  Vector4, VectorKeyframeTrack,
} from 'three';
