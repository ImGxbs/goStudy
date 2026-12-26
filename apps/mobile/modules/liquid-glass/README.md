# goStudy Liquid Glass (Android local module)

Clean-room prototype for two floating controls only: the island
(including the Now Bar morph) and the Responder pill. No third-party
glass code, shader, or dependency is included.

## Rendering tiers

- **Android 13+ (API 33+) in a native build:** shared reduced-resolution
  capture of the content behind island + Responder, GPU blur, then an
  AGSL rounded-rect SDF lens (edge refraction, chromatic dispersion,
  saturation, adaptive tint, Fresnel/specular rim). Foreground labels
  and icons are children of the native view and render crisply after
  the backdrop.
- **Android 12 (API 31–32):** same captured backdrop with GPU blur and
  tint/rim, no refraction lens.
- **Expo Go, Android < 12, low-end mode, reduce-transparency,
  high-contrast, non-glass themes, capture failure, or repeated frame
  budget misses:** the previous translucent fallback. Expo Go cannot
  load local native code, so the JS bridge probes
  `requireOptionalNativeModule` and never mounts a placeholder view.

## Performance guardrails

- One shared capture for island + Responder, limited to their union
  plus a 32dp refraction margin; glass controls exclude themselves
  from the capture without visibility toggles.
- Capture scale starts at 0.5 and adapts to 0.35/0.25; captures are
  throttled to about 60fps (30fps when expensive).
- If capture cost stays above the frame budget, the coordinator
  degrades permanently for the process to translucent tint instead of
  making navigation laggy.
- Cards, chips, buttons, and list surfaces never opt in.

## Limits

- This is not Apple's system material on Android; it is a modelled
  lens over a captured backdrop. SurfaceView/TextureView/video and
  some WebView content may capture blank, in which case tint/rim keep
  the controls legible.
- It only becomes visible in a development/release native build. No
  APK was generated for this prototype; device proof on the Galaxy
  S24+ (scrolling colorful content under island + Responder, tab
  switches, Now Bar, keyboard/modal, rotation if enabled, TalkBack)
  is still required before calling the effect correct.
