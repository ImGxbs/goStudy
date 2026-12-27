package app.gostudy.liquidglass

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GoStudyLiquidGlassModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GoStudyLiquidGlass")

    View(GoStudyLiquidGlassView::class) {
      Name("GoStudyLiquidGlassView")

      Prop("cornerRadius") { view: GoStudyLiquidGlassView, radius: Double ->
        view.setCornerRadiusDp(radius.toFloat())
      }
      Prop("topCornerRadius") { view: GoStudyLiquidGlassView, radius: Double ->
        view.setTopCornerRadiusDp(radius.toFloat())
      }
      Prop("bottomCornerRadius") { view: GoStudyLiquidGlassView, radius: Double ->
        view.setBottomCornerRadiusDp(radius.toFloat())
      }
      Prop("tintColor") { view: GoStudyLiquidGlassView, color: String ->
        view.setTintColor(color)
      }
      Prop("dark") { view: GoStudyLiquidGlassView, dark: Boolean ->
        view.setDark(dark)
      }
      Prop("refraction") { view: GoStudyLiquidGlassView, refraction: Double ->
        view.setRefraction(refraction.toFloat())
      }
      Prop("blurRadius") { view: GoStudyLiquidGlassView, blurRadius: Double ->
        view.setBlurRadiusDp(blurRadius.toFloat())
      }
      Prop("rimWidth") { view: GoStudyLiquidGlassView, rimWidth: Double? ->
        view.setRimWidthDp(rimWidth?.toFloat())
      }
    }
  }
}
