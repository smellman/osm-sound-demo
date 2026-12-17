import type { VfxJumpTransition } from 'maplibre-vfx-jump'
import {
  Crossfade,
  Crosszoom,
  DistortFade,
  Glitch,
  GlitchSlide,
  JpegGlitch,
  LensDistortion,
  PixelScan,
  PixelStretch,
  Pixelsort,
  SlitScan,
  Swipe,
  Tile,
  Zoom,
  ZoomBlur,
} from '@vfx-js/transitions'

// Presets of @vfx-js/transitions, except Datamosh: it is barely visible on the map.
export const jumpTransitions: VfxJumpTransition[] = [
  Crossfade,
  Crosszoom,
  DistortFade,
  Glitch,
  GlitchSlide,
  JpegGlitch,
  LensDistortion,
  PixelScan,
  PixelStretch,
  Pixelsort,
  SlitScan,
  Swipe,
  Tile,
  Zoom,
  ZoomBlur,
]
