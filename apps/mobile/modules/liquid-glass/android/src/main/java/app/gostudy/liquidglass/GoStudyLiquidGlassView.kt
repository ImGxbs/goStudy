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
 * Clean-room Android Liquid Glass prototype for exactly two floating
 * controls: the island and the Responder pill.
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
 * The capture is shared by island + Responder, throttled, adaptively
 * downscaled, and permanently degraded to the translucent tint if it
 * repeatedly misses the frame budget. Expo Go never loads this code;
 * the JS wrapper keeps the previous fallback there.
 */
class GoStudyLiquidGlassView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext) {

  private var cornerRadiusDp = 999f
  private var tintColor: Int = Color.argb(150, 2, 6, 18)
  private var dark = true
  private var refraction = 1f
  private var blurRadiusDp = 5f
  private var effectDirty = true

  // Any avoids loading API 31/33 types on older Android versions.
  private var renderNode: Any? = null
  private var runtimeShader: Any? = null

  private val clipPath = Path()
  private val fallbackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val bitmapPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)

  private var observedTree: ViewTreeObserver? = null
  private val preDrawListener = ViewTreeObserver.OnPreDrawListener {
    BackdropCaptureCoordinator.captureIfNeeded(rootView)
    true
  }

  init {
    setWillNotDraw(false)
    setBackgroundColor(Color.TRANSPARENT)
  }

  fun setCornerRadiusDp(radius: Float) {
    cornerRadiusDp = radius.coerceAtLeast(0f)
    effectDirty = true
    invalidate()
  }

  fun setTintColor(color: String) {
    tintColor = try {
      Color.parseColor(color)
    } catch (_: IllegalArgumentException) {
      tintColor
    }
    effectDirty = true
    invalidate()
  }

  fun setDark(value: Boolean) {
    dark = value
    effectDirty = true
    invalidate()
  }

  fun setRefraction(value: Float) {
    refraction = value.coerceIn(0f, 2f)
    effectDirty = true
    invalidate()
  }

  fun setBlurRadiusDp(value: Float) {
    blurRadiusDp = value.coerceIn(0f, 24f)
    effectDirty = true
    invalidate()
  }

  internal fun isDark(): Boolean = dark

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    BackdropCaptureCoordinator.register(this)
    val tree = viewTreeObserver
    if (tree.isAlive) {
      observedTree = tree
      tree.addOnPreDrawListener(preDrawListener)
    }
    invalidate()
  }

  override fun onDetachedFromWindow() {
    observedTree?.let { tree ->
      if (tree.isAlive) tree.removeOnPreDrawListener(preDrawListener)
    }
    observedTree = null
    BackdropCaptureCoordinator.unregister(this)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      (renderNode as? RenderNode)?.discardDisplayList()
    }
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
    clipPath.reset()
    clipPath.addRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), radiusPx, radiusPx, Path.Direction.CW)

    // Translucent tint first: this is also the complete fallback if
    // capture is unavailable, degraded, or the canvas is software.
    fallbackPaint.color = tintColor
    canvas.drawPath(clipPath, fallbackPaint)

    val snapshot = BackdropCaptureCoordinator.snapshot()
    // Single edge owner (0.3 double-border bug): on API 33+ the
    // AGSL shader draws the Fresnel/specular rim, so the stroke
    // below must not stack a second parallel outline inside it.
    // The stroke remains the only rim where the shader cannot run
    // (Android 12 blur tier, software canvas, degraded capture).
    var shaderOwnsRim = false
    if (snapshot != null && !BackdropCaptureCoordinator.degraded) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && canvas.isHardwareAccelerated) {
        drawBackdropWithRenderNode(canvas, snapshot, radiusPx)
        shaderOwnsRim = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
      } else {
        drawBackdropBitmap(canvas, snapshot)
      }
    }

    if (!shaderOwnsRim) {
      rimPaint.strokeWidth = max(1f, dp(1f))
      rimPaint.color = if (dark) Color.argb(96, 255, 255, 255) else Color.argb(140, 255, 255, 255)
      val inset = rimPaint.strokeWidth / 2f
      val rimPath = Path()
      rimPath.addRoundRect(
        RectF(inset, inset, width - inset, height - inset),
        max(0f, radiusPx - inset),
        max(0f, radiusPx - inset),
        Path.Direction.CW,
      )
      canvas.drawPath(rimPath, rimPaint)
    }
  }

  private fun drawBackdropBitmap(canvas: Canvas, snapshot: BackdropCaptureCoordinator.Snapshot) {
    val margin = dp(BACKDROP_MARGIN_DP).roundToInt()
    val desired = desiredBackdropRect(margin) ?: return
    val intersection = Rect(desired)
    if (!intersection.intersect(snapshot.rect)) return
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
    fallbackPaint.color = tintColor
    canvas.drawPath(clipPath, fallbackPaint)
    canvas.restoreToCount(save)
  }

  @RequiresApi(Build.VERSION_CODES.S)
  private fun drawBackdropWithRenderNode(
    canvas: Canvas,
    snapshot: BackdropCaptureCoordinator.Snapshot,
    radiusPx: Float,
  ) {
    val margin = dp(BACKDROP_MARGIN_DP).roundToInt()
    val nodeWidth = width + margin * 2
    val nodeHeight = height + margin * 2
    val node = (renderNode as? RenderNode) ?: RenderNode("goStudyLiquidGlass").also {
      renderNode = it
    }
    node.setPosition(0, 0, nodeWidth, nodeHeight)

    val desired = desiredBackdropRect(margin) ?: return
    val intersection = Rect(desired)
    if (!intersection.intersect(snapshot.rect)) return
    val source = sourceRect(snapshot, intersection)
    val destination = RectF(
      (intersection.left - desired.left).toFloat(),
      (intersection.top - desired.top).toFloat(),
      (intersection.right - desired.left).toFloat(),
      (intersection.bottom - desired.top).toFloat(),
    )

    val recording = node.beginRecording(nodeWidth, nodeHeight)
    try {
      recording.drawBitmap(snapshot.bitmap, source, destination, bitmapPaint)
    } finally {
      node.endRecording()
    }

    if (effectDirty || Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      // Shader uniforms include current geometry, so refresh the
      // effect on API 33+; blur-only API 31-32 only needs prop edits.
      node.setRenderEffect(
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          liquidGlassEffect(nodeWidth, nodeHeight, margin.toFloat(), radiusPx)
        } else {
          blurEffect()
        },
      )
      effectDirty = false
    }

    val save = canvas.save()
    canvas.clipPath(clipPath)
    canvas.translate(-margin.toFloat(), -margin.toFloat())
    canvas.drawRenderNode(node)
    canvas.restoreToCount(save)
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
    radiusPx: Float,
  ): RenderEffect {
    val shader = (runtimeShader as? RuntimeShader) ?: RuntimeShader(LIQUID_GLASS_AGSL).also {
      runtimeShader = it
    }
    shader.setFloatUniform("size", nodeWidth.toFloat(), nodeHeight.toFloat())
    shader.setFloatUniform("glassOrigin", marginPx, marginPx)
    shader.setFloatUniform("glassSize", width.toFloat(), height.toFloat())
    shader.setFloatUniform("radius", radiusPx)
    shader.setFloatUniform("bevel", min(dp(20f), min(width, height) / 2f))
    shader.setFloatUniform("refractionPx", dp(14f) * refraction)
    shader.setFloatUniform("dispersionPx", dp(2.2f) * refraction)
    shader.setFloatUniform(
      "tint",
      Color.red(tintColor) / 255f,
      Color.green(tintColor) / 255f,
      Color.blue(tintColor) / 255f,
      Color.alpha(tintColor) / 255f,
    )
    shader.setFloatUniform("saturation", if (dark) 1.18f else 1.10f)
    shader.setFloatUniform("specularStrength", if (dark) 0.85f else 0.65f)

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
      uniform float radius;
      uniform float bevel;
      uniform float refractionPx;
      uniform float dispersionPx;
      uniform float4 tint;
      uniform float saturation;
      uniform float specularStrength;

      half4 main(float2 coord) {
        float2 center = glassOrigin + glassSize * 0.5;
        float2 p = coord - center;
        float2 halfSize = glassSize * 0.5;
        float r = min(radius, min(halfSize.x, halfSize.y));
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

        float rim = smoothstep(-3.0, 0.0, sdf);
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

  private val views: MutableSet<GoStudyLiquidGlassView> =
    Collections.newSetFromMap(WeakHashMap<GoStudyLiquidGlassView, Boolean>())

  @Volatile
  var capturing: Boolean = false
    private set

  @Volatile
  var degraded: Boolean = false
    private set

  private var bitmap: Bitmap? = null
  private var captureRect = Rect()
  private var captureScale = 0.5f
  private var version = 0L
  private var lastCaptureAtMs = 0L
  private var captureCostEmaMs = 0.0
  private var expensiveFrames = 0
  private var retryScheduled = false

  fun register(view: GoStudyLiquidGlassView) {
    views.add(view)
  }

  fun unregister(view: GoStudyLiquidGlassView) {
    views.remove(view)
  }

  fun snapshot(): Snapshot? {
    val current = bitmap ?: return null
    if (current.isRecycled || captureRect.isEmpty) return null
    return Snapshot(current, Rect(captureRect), captureScale, version)
  }

  fun captureIfNeeded(root: View?) {
    if (root == null || capturing || degraded) return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    if (!root.isAttachedToWindow || root.width <= 0 || root.height <= 0) return

    val now = SystemClock.uptimeMillis()
    val minIntervalMs = if (captureCostEmaMs > 10.0) 33L else 16L
    val elapsed = now - lastCaptureAtMs
    if (lastCaptureAtMs != 0L && elapsed < minIntervalMs) {
      if (!retryScheduled) {
        retryScheduled = true
        root.postDelayed(
          {
            retryScheduled = false
            root.invalidate()
          },
          minIntervalMs - elapsed,
        )
      }
      return
    }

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

    var union: Rect? = null
    for (view in active) {
      val bounds = view.boundsInRoot(root) ?: continue
      bounds.inset(-marginPx, -marginPx)
      if (union == null) union = Rect(bounds) else union.union(bounds)
    }
    val requested = union ?: return
    if (!requested.intersect(0, 0, root.width, root.height) || requested.isEmpty) return

    val scale = when {
      captureCostEmaMs > 14.0 -> 0.25f
      captureCostEmaMs > 8.0 -> 0.35f
      else -> 0.5f
    }
    val bitmapWidth = max(1, ceil(requested.width() * scale).toInt())
    val bitmapHeight = max(1, ceil(requested.height() * scale).toInt())
    val target = obtainBitmap(bitmapWidth, bitmapHeight)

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
      captureRect = Rect(requested)
      captureScale = scale
      version += 1
      lastCaptureAtMs = now
    } catch (_: RuntimeException) {
      // A backdrop failure must never take navigation down with it.
      degraded = true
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
    captureCostEmaMs = if (captureCostEmaMs == 0.0) costMs else captureCostEmaMs * 0.82 + costMs * 0.18
    if (captureCostEmaMs > 20.0) {
      expensiveFrames += 1
      if (expensiveFrames >= 20) degraded = true
    } else {
      expensiveFrames = 0
    }
  }

  private fun obtainBitmap(width: Int, height: Int): Bitmap {
    val existing = bitmap
    if (existing != null && !existing.isRecycled && existing.width == width && existing.height == height) {
      return existing
    }
    existing?.recycle()
    return Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also { bitmap = it }
  }
}
