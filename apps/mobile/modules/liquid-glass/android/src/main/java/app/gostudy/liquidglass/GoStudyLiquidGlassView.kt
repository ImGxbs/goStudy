package app.gostudy.liquidglass

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.util.Collections
import java.util.WeakHashMap
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Clean-room Android Liquid Glass for the floating functional
 * layer only: island, Now Bar, Responder pill, FAB, return pill,
 * drawer/sheet shells and the buttons that live on them (sheet
 * primary/close). Content surfaces never opt in.
 *
 * Android has no backdrop material before the future backdrop
 * RenderEffect APIs, so this view captures only the union of the
 * registered glass bounds (plus a refraction margin) at reduced
 * resolution, hides glass controls from that capture by making
 * onDraw/dispatchDraw no-ops while capturing, then draws the
 * captured backdrop through a GPU blur + AGSL rounded-rect SDF
 * lens. The native view is CHILDLESS: foreground (icons/labels) is
 * a plain RN sibling above it inside a dedicated wrapper, because
 * RN children mounted inside this ExpoView never painted on the
 * S24+ (0.3 invisible island/Responder, twice).
 *
 * Capture runs from an OnPreDrawListener, i.e. BEFORE the hardware
 * traversal records display lists. Software-drawing the hierarchy
 * there clears dirty flags, so any glass subtree it traversed would
 * keep an empty/stale display list and render invisible (the 0.3
 * island/Responder labels bug: overriding draw(Canvas) does not
 * intercept ViewGroup.drawChild, which calls the internal
 * draw(canvas, parent, drawingTime)). The dispatchDraw guard keeps
 * children out of the capture entirely, and the coordinator
 * re-invalidates each glass subtree after capturing so the same
 * frame's hardware traversal records glass + foreground. Capture
 * additionally hides each glass view's parent wrapper (glass +
 * foreground sibling) for the software draw, restoring visibility
 * before the hardware traversal.
 *
 * The capture is shared per window root, throttled and adaptively
 * downscaled. Large drawer shells freeze the backdrop in screen
 * coordinates (Gabriel 2026-12-31, drawer trail): one full-width
 * capture at 0.25 scale on open, sampled by sub-rect as the sheet
 * slides over it, recaptured once it settles. While the sheet is
 * moving (entrance, drag, spring, exit) it renders the cheap
 * material — tint + blur of the frozen snapshot, no AGSL
 * refraction/dispersion chain — and the full lens returns on
 * settle. Recapturing a moving sheet every 350ms was the trail:
 * the refracted backdrop lagged, clipped and jumped. Sheets
 * MUST live in the app window (GlassSheetHostProvider portal):
 * in an RN Modal window the capture saw only the dim layer over
 * the erased background, a uniform bitmap whose refraction is
 * invisible — the sheet rendered as flat opaque paint on device
 * (2026-12-27). Large-surface captures never degrade the root:
 * they are rare and amortized, and degrading would kill the
 * island's lens for the session. Small controls still degrade
 * the root to the translucent tint if capture repeatedly misses
 * the frame budget. Expo Go never loads this code; the JS
 * wrapper keeps the fallback there.
 */
class GoStudyLiquidGlassView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext) {

  private var cornerRadiusDp = 999f
  private var topCornerRadiusDp: Float? = null
  private var bottomCornerRadiusDp: Float? = null
  internal var attachedRoot: View? = null
  // Drawer motion tracking (coordinator-owned): last bounds in the
  // root and when movement last exceeded the threshold. A large
  // surface whose bounds keep changing is animating/dragging.
  internal var lastBoundsInRoot: Rect? = null
  internal var movingUntilMs = 0L
  internal var largeSurface = false
  private var tintColor: Int = Color.argb(150, 2, 6, 18)
  private var dark = true
  private var refraction = 1f
  private var blurRadiusDp = 5f
  private var rimWidthDp: Float? = null
  private var effectDirty = true
  private var lastBlurOnly: Boolean? = null

  // Any avoids loading API 31/33 types on older Android versions.
  private var renderNode: Any? = null
  private var runtimeShader: Any? = null

  private val clipPath = Path()
  private val fallbackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val bitmapPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)

  // RenderEffect/uniform cache: the AGSL chain is rebuilt only
  // when a prop or the geometry actually changes, never per frame.
  private var lastEffectKey: Long? = null
  // Recording cache: skip re-recording the backdrop bitmap into
  // the RenderNode when snapshot + source/dest rects are identical.
  private var lastRecordedKey: Long? = null

  init {
    setWillNotDraw(false)
    setBackgroundColor(Color.TRANSPARENT)
  }

  fun setCornerRadiusDp(radius: Float) {
    val next = radius.coerceAtLeast(0f)
    if (next == cornerRadiusDp) return
    cornerRadiusDp = next
    effectDirty = true
    invalidate()
  }

  fun setTopCornerRadiusDp(radius: Float?) {
    val next = radius?.coerceAtLeast(0f)
    if (next == topCornerRadiusDp) return
    topCornerRadiusDp = next
    effectDirty = true
    invalidate()
  }

  fun setBottomCornerRadiusDp(radius: Float?) {
    val next = radius?.coerceAtLeast(0f)
    if (next == bottomCornerRadiusDp) return
    bottomCornerRadiusDp = next
    effectDirty = true
    invalidate()
  }

  fun setTintColor(color: String) {
    val next = try {
      Color.parseColor(color)
    } catch (_: IllegalArgumentException) {
      tintColor
    }
    if (next == tintColor) return
    tintColor = next
    effectDirty = true
    invalidate()
  }

  fun setDark(value: Boolean) {
    val next = value
    if (next == dark) return
    dark = next
    effectDirty = true
    invalidate()
  }

  fun setRefraction(value: Float) {
    val next = value.coerceIn(0f, 2f)
    if (next == refraction) return
    refraction = next
    effectDirty = true
    invalidate()
  }

  fun setBlurRadiusDp(value: Float) {
    val next = value.coerceIn(0f, 32f)
    if (next == blurRadiusDp) return
    blurRadiusDp = next
    effectDirty = true
    invalidate()
  }

  fun setRimWidthDp(value: Float?) {
    val next = value?.coerceIn(0.5f, 6f)
    if (next == rimWidthDp) return
    rimWidthDp = next
    effectDirty = true
    invalidate()
  }

  internal fun isDark(): Boolean = dark

  /** One UI frosted material: blur only, never the AGSL lens. */
  internal fun isFrosted(): Boolean = refraction == 0f

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    attachedRoot = rootView
    // One preDraw + scroll listener per window root, owned by the
    // coordinator — not one per glass view.
    BackdropCaptureCoordinator.register(this)
    invalidate()
  }

  override fun onDetachedFromWindow() {
    BackdropCaptureCoordinator.unregister(this)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      (renderNode as? RenderNode)?.discardDisplayList()
    }
    // The display list is gone, so the recording/effect caches
    // must not claim it still exists: on reattach with the same
    // snapshot version and rects (static screen, dirty-check
    // skipping recapture) the node would draw nothing and the
    // surface would stay flat tint until content moved (QA
    // 2027-01-01).
    lastRecordedKey = null
    lastEffectKey = null
    lastBlurOnly = null
    effectDirty = true
    super.onDetachedFromWindow()
  }

  override fun draw(canvas: Canvas) {
    // Direct draw() calls only. ViewGroup.drawChild bypasses this
    // override (it calls the internal draw(canvas, parent, time)),
    // so the guards that actually keep the glass subtree out of the
    // backdrop capture are onDraw/dispatchDraw below.
    if (BackdropCaptureCoordinator.capturing) return
    super.draw(canvas)
  }

  override fun dispatchDraw(canvas: Canvas) {
    // Never traverse foreground children during backdrop capture:
    // software-drawing them in preDraw clears their dirty flags
    // before the hardware traversal records their display lists,
    // leaving icons/labels invisible while touches still work.
    if (BackdropCaptureCoordinator.capturing) return
    super.dispatchDraw(canvas)
  }

  override fun onDrawForeground(canvas: Canvas) {
    if (BackdropCaptureCoordinator.capturing) return
    super.onDrawForeground(canvas)
  }

  /**
   * Re-dirty this view and every descendant after a backdrop
   * capture. The capture's software root.draw() cleared dirty
   * flags on the way down; without this, the hardware traversal
   * that follows in the same frame can reuse an empty display
   * list for the glass and its foreground children.
   */
  internal fun invalidateSubtree() {
    invalidate()
    for (index in 0 until childCount) {
      val child = getChildAt(index)
      child.invalidate()
      if (child is ViewGroup) invalidateDescendants(child)
    }
  }

  private fun invalidateDescendants(group: ViewGroup) {
    for (index in 0 until group.childCount) {
      val child = group.getChildAt(index)
      child.invalidate()
      if (child is ViewGroup) invalidateDescendants(child)
    }
  }

  override fun onDraw(canvas: Canvas) {
    if (BackdropCaptureCoordinator.capturing) return
    super.onDraw(canvas)
    if (width <= 0 || height <= 0) return

    val radiusPx = min(dp(cornerRadiusDp), min(width, height) / 2f)
    // Drawer shells round only the top corners (square against the
    // screen edge below); pills/island keep one symmetric radius.
    val topRadiusPx = min(dp(topCornerRadiusDp ?: cornerRadiusDp), min(width, height) / 2f)
    val bottomRadiusPx = min(dp(bottomCornerRadiusDp ?: cornerRadiusDp), min(width, height) / 2f)
    clipPath.reset()
    clipPath.addRoundRect(
      RectF(0f, 0f, width.toFloat(), height.toFloat()),
      floatArrayOf(
        topRadiusPx, topRadiusPx, topRadiusPx, topRadiusPx,
        bottomRadiusPx, bottomRadiusPx, bottomRadiusPx, bottomRadiusPx,
      ),
      Path.Direction.CW,
    )

    // Translucent tint first: this is also the complete fallback if
    // capture is unavailable, degraded, or the canvas is software.
    fallbackPaint.color = tintColor
    canvas.drawPath(clipPath, fallbackPaint)

    val snapshot = BackdropCaptureCoordinator.snapshot(rootView)
    // Single edge owner (0.3 double-border bug): on API 33+ the
    // AGSL shader draws the Fresnel/specular rim, so the stroke
    // below must not stack a second parallel outline inside it.
    // The stroke remains the only rim where the shader cannot run
    // (Android 12 blur tier, software canvas, degraded capture).
    var shaderOwnsRim = false
    // Cheap material while a large sheet moves: tint + blur of the
    // frozen backdrop, no AGSL lens. The tint is painted OVER the
    // blurred snapshot (the lens shader normally mixes it in), and
    // the stroke rim returns because the shader is not running.
    val cheapMaterial = BackdropCaptureCoordinator.isCheapMaterial(this)
    // A: frosted (refraction 0) is blur-only at rest too — paying
    // the AGSL lens chain for no lens was the One UI drawer cost.
    val blurOnly = cheapMaterial || isFrosted()
    if (snapshot != null && !BackdropCaptureCoordinator.isDegraded(rootView)) {
      val covered = if (
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && canvas.isHardwareAccelerated
      ) {
        drawBackdropWithRenderNode(canvas, snapshot, topRadiusPx, bottomRadiusPx, blurOnly)
      } else {
        drawBackdropBitmap(canvas, snapshot)
      }
      shaderOwnsRim = covered != null && !blurOnly &&
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && canvas.isHardwareAccelerated &&
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
      if (blurOnly && covered != null) {
        // Tint over only where backdrop actually drew: elsewhere
        // the initial tint is already the fallback (no double).
        val save = canvas.save()
        canvas.clipPath(clipPath)
        canvas.clipRect(covered)
        fallbackPaint.color = tintColor
        canvas.drawRect(covered, fallbackPaint)
        canvas.restoreToCount(save)
      }
    }

    if (!shaderOwnsRim) {
      rimPaint.strokeWidth = max(1f, dp(rimWidthDp ?: 1f))
      rimPaint.color = if (dark) Color.argb(96, 255, 255, 255) else Color.argb(140, 255, 255, 255)
      val inset = rimPaint.strokeWidth / 2f
      val rimPath = Path()
      val rimTop = max(0f, topRadiusPx - inset)
      val rimBottom = max(0f, bottomRadiusPx - inset)
      rimPath.addRoundRect(
        RectF(inset, inset, width - inset, height - inset),
        floatArrayOf(rimTop, rimTop, rimTop, rimTop, rimBottom, rimBottom, rimBottom, rimBottom),
        Path.Direction.CW,
      )
      canvas.drawPath(rimPath, rimPaint)
    }
  }

  private fun drawBackdropBitmap(
    canvas: Canvas,
    snapshot: BackdropCaptureCoordinator.Snapshot,
  ): RectF? {
    val margin = dp(BACKDROP_MARGIN_DP).roundToInt()
    val desired = desiredBackdropRect(margin) ?: return null
    val intersection = Rect(desired)
    if (!intersection.intersect(snapshot.rect)) return null
    val source = sourceRect(snapshot, intersection)
    val destination = RectF(
      (intersection.left - desired.left - margin).toFloat(),
      (intersection.top - desired.top - margin).toFloat(),
      (intersection.right - desired.left - margin).toFloat(),
      (intersection.bottom - desired.top - margin).toFloat(),
    )
    val save = canvas.save()
    canvas.clipPath(clipPath)
    canvas.drawBitmap(snapshot.bitmap, source, destination, bitmapPaint)
    canvas.restoreToCount(save)
    return destination
  }

  @RequiresApi(Build.VERSION_CODES.S)
  private fun drawBackdropWithRenderNode(
    canvas: Canvas,
    snapshot: BackdropCaptureCoordinator.Snapshot,
    topRadiusPx: Float,
    bottomRadiusPx: Float,
    blurOnly: Boolean,
  ): RectF? {
    val margin = dp(BACKDROP_MARGIN_DP).roundToInt()
    val nodeWidth = width + margin * 2
    val nodeHeight = height + margin * 2
    val node = (renderNode as? RenderNode) ?: RenderNode("goStudyLiquidGlass").also {
      renderNode = it
    }
    node.setPosition(0, 0, nodeWidth, nodeHeight)

    val desired = desiredBackdropRect(margin) ?: return null
    val intersection = Rect(desired)
    if (!intersection.intersect(snapshot.rect)) return null
    val source = sourceRect(snapshot, intersection)
    val destination = RectF(
      (intersection.left - desired.left).toFloat(),
      (intersection.top - desired.top).toFloat(),
      (intersection.right - desired.left).toFloat(),
      (intersection.bottom - desired.top).toFloat(),
    )

    val recordedKey = snapshot.version * 1_000_003L +
      source.hashCode() * 31L + destination.hashCode() +
      nodeWidth * 131L + nodeHeight * 137L
    if (recordedKey != lastRecordedKey) {
      val recording = node.beginRecording(nodeWidth, nodeHeight)
      try {
        recording.drawBitmap(snapshot.bitmap, source, destination, bitmapPaint)
      } finally {
        node.endRecording()
      }
      lastRecordedKey = recordedKey
    }

    // Cache the RenderEffect + shader uniforms: rebuild only when
    // a prop changed (effectDirty), the blur-only tier flipped, or
    // the geometry the uniforms encode actually moved. Previously
    // API 33+ rebuilt the whole AGSL chain every single frame.
    val effectKey = nodeWidth.toLong() * 1_000_003L + nodeHeight * 31L +
      topRadiusPx.toBits() + bottomRadiusPx.toBits() * 7L +
      (if (blurOnly) 1L else 0L)
    if (effectDirty || blurOnly != lastBlurOnly || effectKey != lastEffectKey) {
      node.setRenderEffect(
        if (blurOnly || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
          // Moving sheet (or Android 12 tier): blur only. The AGSL
          // refraction/dispersion chain over a near-full-screen
          // surface is the expensive part and is unreadable in
          // motion anyway; tint + rim are painted by onDraw.
          blurEffect()
        } else {
          liquidGlassEffect(nodeWidth, nodeHeight, margin.toFloat(), topRadiusPx, bottomRadiusPx)
        },
      )
      effectDirty = false
      lastBlurOnly = blurOnly
      lastEffectKey = effectKey
    }

    val save = canvas.save()
    canvas.clipPath(clipPath)
    canvas.translate(-margin.toFloat(), -margin.toFloat())
    canvas.drawRenderNode(node)
    canvas.restoreToCount(save)
    return RectF(
      destination.left - margin,
      destination.top - margin,
      destination.right - margin,
      destination.bottom - margin,
    )
  }

  @RequiresApi(Build.VERSION_CODES.S)
  private fun blurEffect(): RenderEffect? {
    val blurPx = dp(blurRadiusDp)
    if (blurPx <= 0f) return null
    return RenderEffect.createBlurEffect(blurPx, blurPx, Shader.TileMode.CLAMP)
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun liquidGlassEffect(
    nodeWidth: Int,
    nodeHeight: Int,
    marginPx: Float,
    topRadiusPx: Float,
    bottomRadiusPx: Float,
  ): RenderEffect {
    val shader = (runtimeShader as? RuntimeShader) ?: RuntimeShader(LIQUID_GLASS_AGSL).also {
      runtimeShader = it
    }
    shader.setFloatUniform("size", nodeWidth.toFloat(), nodeHeight.toFloat())
    shader.setFloatUniform("glassOrigin", marginPx, marginPx)
    shader.setFloatUniform("glassSize", width.toFloat(), height.toFloat())
    shader.setFloatUniform("radiusTop", topRadiusPx)
    shader.setFloatUniform("radiusBottom", bottomRadiusPx)
    // Proportional bevel: min(20dp, height * 0.35) — small
    // controls keep a tight rim band instead of a full-pill lens.
    shader.setFloatUniform("bevel", min(dp(20f), height * 0.35f))
    shader.setFloatUniform("refractionPx", dp(14f) * refraction)
    // Dispersion contained at the rim: <= 1.4dp, never a rainbow edge.
    shader.setFloatUniform("dispersionPx", min(dp(1.4f), dp(1.4f) * refraction))
    shader.setFloatUniform(
      "tint",
      Color.red(tintColor) / 255f,
      Color.green(tintColor) / 255f,
      Color.blue(tintColor) / 255f,
      Color.alpha(tintColor) / 255f,
    )
    shader.setFloatUniform("saturation", if (dark) 1.18f else 1.10f)
    shader.setFloatUniform("specularStrength", if (dark) 0.85f else 0.65f)
    // Sheets pass a wider rim: at the default ~1dp the specular
    // edge of a full-width drawer was nearly invisible on device.
    shader.setFloatUniform("rimWidthPx", dp(rimWidthDp ?: 1f))

    val material = RenderEffect.createRuntimeShaderEffect(shader, "content")
    val blur = blurEffect() ?: return material
    // Chain order: blur the captured backdrop first, then refract it.
    return RenderEffect.createChainEffect(material, blur)
  }

  private fun desiredBackdropRect(margin: Int): Rect? {
    val root = rootView ?: return null
    val bounds = boundsInRoot(root) ?: return null
    return Rect(
      bounds.left - margin,
      bounds.top - margin,
      bounds.right + margin,
      bounds.bottom + margin,
    )
  }

  private fun sourceRect(
    snapshot: BackdropCaptureCoordinator.Snapshot,
    intersection: Rect,
  ): Rect {
    val scale = snapshot.scale
    return Rect(
      floor((intersection.left - snapshot.rect.left) * scale).toInt().coerceIn(0, snapshot.bitmap.width),
      floor((intersection.top - snapshot.rect.top) * scale).toInt().coerceIn(0, snapshot.bitmap.height),
      ceil((intersection.right - snapshot.rect.left) * scale).toInt().coerceIn(0, snapshot.bitmap.width),
      ceil((intersection.bottom - snapshot.rect.top) * scale).toInt().coerceIn(0, snapshot.bitmap.height),
    )
  }

  internal fun boundsInRoot(root: View): Rect? {
    if (width <= 0 || height <= 0) return null
    val viewLocation = IntArray(2)
    val rootLocation = IntArray(2)
    getLocationOnScreen(viewLocation)
    root.getLocationOnScreen(rootLocation)
    val left = viewLocation[0] - rootLocation[0]
    val top = viewLocation[1] - rootLocation[1]
    return Rect(left, top, left + width, top + height)
  }

  private fun dp(value: Float): Float =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, resources.displayMetrics)

  companion object {
    internal const val BACKDROP_MARGIN_DP = 32f

    // Original clean-room AGSL: rounded-rect SDF, edge-weighted
    // inward sampling (lens magnification at the rim), RGB split,
    // saturation, adaptive tint and Fresnel/specular rim.
    private const val LIQUID_GLASS_AGSL = """
      uniform shader content;
      uniform float2 size;
      uniform float2 glassOrigin;
      uniform float2 glassSize;
      uniform float radiusTop;
      uniform float radiusBottom;
      uniform float bevel;
      uniform float refractionPx;
      uniform float dispersionPx;
      uniform float4 tint;
      uniform float saturation;
      uniform float specularStrength;
      uniform float rimWidthPx;

      half4 main(float2 coord) {
        float2 center = glassOrigin + glassSize * 0.5;
        float2 p = coord - center;
        float2 halfSize = glassSize * 0.5;
        // Drawer shells: rounded top, square bottom. Picking the
        // radius by hemisphere keeps one SDF for both shapes.
        float r = min(p.y < 0.0 ? radiusTop : radiusBottom, min(halfSize.x, halfSize.y));
        float2 innerHalf = max(halfSize - float2(r), float2(0.0));
        float2 closest = clamp(p, -innerHalf, innerHalf);
        float2 delta = p - closest;
        float deltaLength = length(delta);
        float2 q = abs(p) - innerHalf;
        float sdf = length(max(q, float2(0.0))) + min(max(q.x, q.y), 0.0) - r;

        float2 normal;
        if (deltaLength > 0.001) {
          normal = delta / deltaLength;
        } else {
          float2 ratio = abs(p) / max(halfSize, float2(1.0));
          if (ratio.x > ratio.y) {
            normal = float2(p.x < 0.0 ? -1.0 : 1.0, 0.0);
          } else {
            normal = float2(0.0, p.y < 0.0 ? -1.0 : 1.0);
          }
        }

        float edge = smoothstep(-max(bevel, 1.0), 0.0, sdf);
        float edgeWeight = pow(edge, 1.6);
        float2 displacement = -normal * refractionPx * edgeWeight
          - p * 0.012 * (1.0 - edge);
        float2 sampleCoord = clamp(coord + displacement, float2(1.0), size - float2(1.0));
        float2 dispersion = normal * dispersionPx * edgeWeight;

        half4 color;
        color.r = content.eval(sampleCoord + dispersion).r;
        color.g = content.eval(sampleCoord).g;
        color.b = content.eval(sampleCoord - dispersion).b;
        color.a = content.eval(sampleCoord).a;

        float luminance = dot(color.rgb, float3(0.2126, 0.7152, 0.0722));
        color.rgb = mix(float3(luminance), color.rgb, saturation);

        // Keep the center legible; let the rim become clearer so the
        // refracted backdrop is visible where the lens bends most.
        float tintAlpha = tint.a * (1.0 - 0.38 * edgeWeight);
        color.rgb = mix(color.rgb, tint.rgb, tintAlpha);
        color.a = max(color.a, tintAlpha);

        float rim = smoothstep(-rimWidthPx, 0.0, sdf);
        float topLight = clamp(-normal.y, 0.0, 1.0);
        float bottomShade = clamp(normal.y, 0.0, 1.0);
        color.rgb += float3(rim * (0.16 + 0.52 * topLight) * specularStrength);
        color.rgb *= 1.0 - rim * bottomShade * 0.18;
        color.a *= smoothstep(1.0, -1.0, sdf);
        return color;
      }
    """
  }
}

internal object BackdropCaptureCoordinator {
  data class Snapshot(val bitmap: Bitmap, val rect: Rect, val scale: Float, val version: Long)

  /**
   * One capture state per window root. Sheets portal into the app
   * window (a Modal window's capture contains only its dim layer
   * — flat paint on device, 2026-12-27), so a drawer shares the
   * island's root: large-surface captures are downscaled, slow
   * and exempt from degradation so they can never kill the
   * island's lens.
   */
  private class RootState {
    var bitmap: Bitmap? = null
    var captureRect = Rect()
    var captureScale = 0.5f
    var version = 0L
    var lastCaptureAtMs = 0L
    var captureCostEmaMs = 0.0
    var expensiveFrames = 0
    var degraded = false
    // Dirty-check (A): capture only when content actually changed
    // (scroll signal, glass bounds moved, or a slow idle refresh).
    // The old retry-invalidate rescheduled a frame whenever the
    // throttle skipped, and the post-capture subtree invalidation
    // fed the next preDraw — together a self-perpetuating ~60fps
    // capture loop on a completely static screen.
    var contentDirty = true
    var lastUnion: Rect? = null
    var preDrawListener: ViewTreeObserver.OnPreDrawListener? = null
    var scrollListener: ViewTreeObserver.OnScrollChangedListener? = null
    // Frozen drawer backdrop: captured while moving (veil still
    // fading / sheet not at rest), so one recapture is owed when
    // the sheet settles. Set on movement, cleared by a settled
    // capture.
    var frozenRecaptureOwed = false
    var settleWakeupScheduled = false
  }

  private val views: MutableSet<GoStudyLiquidGlassView> =
    Collections.newSetFromMap(WeakHashMap<GoStudyLiquidGlassView, Boolean>())
  private val states: MutableMap<View, RootState> =
    Collections.synchronizedMap(WeakHashMap<View, RootState>())

  @Volatile
  var capturing: Boolean = false
    private set

  fun register(view: GoStudyLiquidGlassView) {
    views.add(view)
    val root = view.attachedRoot ?: return
    val state = states.getOrPut(root) { RootState() }
    state.contentDirty = true
    // Exactly one preDraw + one scroll listener per window root,
    // however many glass surfaces share it.
    if (state.preDrawListener == null && root.viewTreeObserver.isAlive) {
      val preDraw = ViewTreeObserver.OnPreDrawListener {
        captureIfNeeded(root)
        true
      }
      val scroll = ViewTreeObserver.OnScrollChangedListener {
        // Real content movement: the backdrop under the glass is
        // stale and the next preDraw may recapture (throttled).
        state.contentDirty = true
      }
      state.preDrawListener = preDraw
      state.scrollListener = scroll
      root.viewTreeObserver.addOnPreDrawListener(preDraw)
      root.viewTreeObserver.addOnScrollChangedListener(scroll)
    }
  }

  fun unregister(view: GoStudyLiquidGlassView) {
    views.remove(view)
    val root = view.attachedRoot ?: return
    view.attachedRoot = null
    // Last glass view of a window (drawer closed): drop the root
    // listeners and free its backdrop bitmap instead of holding a
    // modal-sized capture.
    if (views.none { it.attachedRoot === root }) {
      val state = states.remove(root)
      if (root.viewTreeObserver.isAlive) {
        state?.preDrawListener?.let { root.viewTreeObserver.removeOnPreDrawListener(it) }
        state?.scrollListener?.let { root.viewTreeObserver.removeOnScrollChangedListener(it) }
      }
      state?.bitmap?.recycle()
    }
  }

  fun snapshot(root: View?): Snapshot? {
    if (root == null) return null
    val state = states[root] ?: return null
    val current = state.bitmap ?: return null
    if (current.isRecycled || state.captureRect.isEmpty) return null
    return Snapshot(current, Rect(state.captureRect), state.captureScale, state.version)
  }

  fun isDegraded(root: View?): Boolean = root?.let { states[it]?.degraded } ?: false

  /** Large sheet in motion renders tint + blur, no AGSL lens. */
  fun isCheapMaterial(view: GoStudyLiquidGlassView): Boolean =
    view.largeSurface && SystemClock.uptimeMillis() < view.movingUntilMs

  fun captureIfNeeded(root: View?) {
    if (root == null || capturing) return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    if (!root.isAttachedToWindow || root.width <= 0 || root.height <= 0) return
    val state = states.getOrPut(root) { RootState() }
    if (state.degraded) return

    val active = views.filter { view ->
      view.isAttachedToWindow &&
        view.visibility == View.VISIBLE &&
        view.rootView === root &&
        view.width > 0 &&
        view.height > 0
    }
    if (active.isEmpty()) return

    val marginPx = TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      GoStudyLiquidGlassView.BACKDROP_MARGIN_DP,
      root.resources.displayMetrics,
    ).roundToInt()

    val now = SystemClock.uptimeMillis()
    val rootArea = max(1f, root.width.toFloat() * root.height)
    var union: Rect? = null
    var anyLarge = false
    var anyLargeFrosted = false
    var anyLargeLens = false
    var anyLargeMoving = false
    var movingUntilMs = 0L
    for (view in active) {
      val bounds = view.boundsInRoot(root) ?: continue
      val areaFraction = (bounds.width().toFloat() * bounds.height()) / rootArea
      view.largeSurface = areaFraction > 0.35f
      if (view.largeSurface) {
        anyLarge = true
        if (view.isFrosted()) anyLargeFrosted = true else anyLargeLens = true
        val previous = view.lastBoundsInRoot
        val moved = previous == null ||
          kotlin.math.abs(bounds.left - previous.left) >= MOTION_THRESHOLD_PX ||
          kotlin.math.abs(bounds.top - previous.top) >= MOTION_THRESHOLD_PX ||
          kotlin.math.abs(bounds.width() - previous.width()) >= MOTION_THRESHOLD_PX ||
          kotlin.math.abs(bounds.height() - previous.height()) >= MOTION_THRESHOLD_PX
        if (moved) {
          // Entrance, drag, spring or exit: freeze the backdrop
          // and owe one recapture when the sheet settles.
          view.movingUntilMs = now + SETTLE_MS
          state.frozenRecaptureOwed = true
          if (!state.settleWakeupScheduled) {
            state.settleWakeupScheduled = true
            root.postDelayed(
              {
                state.settleWakeupScheduled = false
                root.invalidate()
              },
              SETTLE_MS + 16L,
            )
          }
        }
        if (now < view.movingUntilMs) {
          anyLargeMoving = true
          movingUntilMs = max(movingUntilMs, view.movingUntilMs)
        }
      }
      view.lastBoundsInRoot = Rect(bounds)
      bounds.inset(-marginPx, -marginPx)
      if (union == null) union = Rect(bounds) else union.union(bounds)
    }
    val largeSurface = anyLarge

    // Frozen drawer backdrop (A): while a large sheet is present
    // the capture is one full-width, full-height strip in screen
    // coordinates at 0.25 scale. The sheet samples the sub-rect
    // under its current position as it slides — the backdrop
    // stays fixed in the world, so there is no trail, clipping or
    // jump. Small floating controls keep frame-rate capture of
    // their union so content refracts live while scrolling
    // beneath them (island unchanged when no sheet is open).
    val requested = if (largeSurface) {
      Rect(0, 0, root.width, root.height)
    } else {
      val rect = union ?: return
      if (!rect.intersect(0, 0, root.width, root.height) || rect.isEmpty) return
      rect
    }

    // B: frosted-only drawer snapshots at 0.15 — blur hides the
    // lower resolution; lens drawers keep 0.25 for refraction.
    val frozenScale = if (anyLargeFrosted && !anyLargeLens) FROZEN_FROSTED_SCALE else FROZEN_SCALE
    if (largeSurface) {
      val coversStrip = state.bitmap != null && !state.bitmap!!.isRecycled &&
        state.captureRect == requested && state.captureScale == frozenScale
      val settledRecapture = !anyLargeMoving && state.frozenRecaptureOwed
      // Content behind a settled sheet can still change (timers,
      // media): refresh the frozen backdrop at most every 2s, and
      // only when a preDraw actually happens.
      val staleRefresh = !anyLargeMoving &&
        state.lastCaptureAtMs != 0L && now - state.lastCaptureAtMs >= SETTLED_REFRESH_MS
      if (coversStrip && !settledRecapture && !staleRefresh) {
        // Wake up when movement expires so the settled recapture
        // and full lens return even if nothing else invalidates.
        // (A wakeup scheduled at movement start can fire before
        // the final movingUntil; this reschedules the remainder.)
        if (anyLargeMoving && !state.settleWakeupScheduled) {
          state.settleWakeupScheduled = true
          root.postDelayed(
            {
              state.settleWakeupScheduled = false
              root.invalidate()
            },
            (movingUntilMs - now).coerceAtLeast(0L) + 16L,
          )
        }
        return
      }
    } else {
      // Adaptive interval: 30fps backdrop for small controls (the
      // blur hides it), slower when capture itself is expensive.
      val minIntervalMs = when {
        state.captureCostEmaMs > 10.0 -> 66L
        state.captureCostEmaMs > 6.0 -> 50L
        else -> 33L
      }
      val elapsed = now - state.lastCaptureAtMs
      if (state.lastCaptureAtMs != 0L && elapsed < minIntervalMs) {
        // No retry-invalidate: a real scroll/animation frame will
        // bring the next preDraw; scheduling one ourselves was
        // half of the self-perpetuating capture loop.
        return
      }
      // Dirty-check: same glass union, no scroll since the last
      // capture and still fresh — this preDraw is our own
      // post-capture invalidation, not new content. Skip without
      // scheduling anything; a slow idle refresh (250ms) still
      // catches non-scroll motion (timers, media) behind glass.
      if (!state.contentDirty && state.lastUnion == requested &&
        state.lastCaptureAtMs != 0L && elapsed < IDLE_REFRESH_MS
      ) {
        return
      }
    }

    // Small controls capture at 0.35: the backdrop is blurred and
    // refracted, full resolution was pure cost. Expensive roots
    // step down further.
    var scale = when {
      state.captureCostEmaMs > 14.0 -> 0.2f
      state.captureCostEmaMs > 8.0 -> 0.25f
      else -> 0.35f
    }
    if (largeSurface) scale = frozenScale
    val bitmapWidth = max(1, ceil(requested.width() * scale).toInt())
    val bitmapHeight = max(1, ceil(requested.height() * scale).toInt())
    val target = obtainBitmap(state, bitmapWidth, bitmapHeight)

    val startedAt = SystemClock.uptimeMillis()
    // Hide each dedicated wrapper (childless glass backdrop +
    // foreground RN sibling) for the software capture draw, so
    // neither ghosts into the backdrop nor has its dirty flags
    // cleared by traversal. INVISIBLE keeps layout; visibility is
    // restored in finally, before the hardware traversal, and the
    // restore itself invalidates the wrapper subtree.
    val wrappers = active.mapNotNull { it.parent as? View }.distinct()
    val previousVisibility = wrappers.map { it.visibility }
    capturing = true
    try {
      for (wrapper in wrappers) wrapper.visibility = View.INVISIBLE
      target.eraseColor(if (active.first().isDark()) Color.rgb(5, 10, 24) else Color.rgb(248, 250, 253))
      val canvas = Canvas(target)
      canvas.clipRect(0, 0, bitmapWidth, bitmapHeight)
      canvas.scale(scale, scale)
      canvas.translate(-requested.left.toFloat(), -requested.top.toFloat())
      canvas.clipRect(requested)
      root.draw(canvas)
      state.captureRect = Rect(requested)
      state.captureScale = scale
      state.version += 1
      state.lastCaptureAtMs = now
      state.contentDirty = false
      state.lastUnion = Rect(requested)
      if (!anyLargeMoving) state.frozenRecaptureOwed = false
    } catch (_: RuntimeException) {
      // A backdrop failure must never take navigation down with it.
      state.degraded = true
    } finally {
      capturing = false
      wrappers.forEachIndexed { index, wrapper ->
        wrapper.visibility = previousVisibility[index]
        wrapper.invalidate()
      }
    }

    // The software capture cleared dirty flags across the hierarchy
    // it traversed (preDraw runs before hardware display-list
    // recording). Re-dirty each glass subtree so this frame's
    // hardware traversal records the glass and its foreground
    // children instead of reusing empty display lists — the cause
    // of the invisible island/Responder labels in APK 0.3.
    for (view in active) view.invalidateSubtree()

    val costMs = (SystemClock.uptimeMillis() - startedAt).toDouble()
    state.captureCostEmaMs =
      if (state.captureCostEmaMs == 0.0) costMs else state.captureCostEmaMs * 0.82 + costMs * 0.18
    // Large (drawer) captures are rare and amortized; counting
    // them here would degrade the shared app root — and with it
    // the island's lens — after a few seconds of an open sheet.
    if (!largeSurface && state.captureCostEmaMs > 20.0) {
      state.expensiveFrames += 1
      if (state.expensiveFrames >= 20) state.degraded = true
    } else if (!largeSurface) {
      state.expensiveFrames = 0
    }
  }

  private const val FROZEN_SCALE = 0.25f
  private const val FROZEN_FROSTED_SCALE = 0.15f
  private const val MOTION_THRESHOLD_PX = 2
  // Bounds unchanged for this long = settled: recapture once and
  // restore the full AGSL lens.
  private const val SETTLE_MS = 140L
  private const val SETTLED_REFRESH_MS = 2_000L
  // Non-scroll motion behind small glass refreshes at most 4x/s.
  private const val IDLE_REFRESH_MS = 250L

  private fun obtainBitmap(state: RootState, width: Int, height: Int): Bitmap {
    val existing = state.bitmap
    if (existing != null && !existing.isRecycled && existing.width == width && existing.height == height) {
      return existing
    }
    existing?.recycle()
    return Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also { state.bitmap = it }
  }
}
