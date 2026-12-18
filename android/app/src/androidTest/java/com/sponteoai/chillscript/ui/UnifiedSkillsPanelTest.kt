package com.sponteoai.chillscript.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.ai.*
import com.sponteoai.chillscript.ui.skills.AISkillPreviewDialog
import com.sponteoai.chillscript.ui.skills.CreatorSkillSettingsDialog
import com.sponteoai.chillscript.ui.theme.ChillScriptTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class UnifiedSkillsPanelTest {
    @get:Rule val composeRule = createComposeRule()

    @Test fun captionsSettingsShowPlatformCheckboxesAndPreferenceMenus() {
        val resources = InstrumentationRegistry.getInstrumentation().targetContext.resources
        composeRule.setContent {
            ChillScriptTheme { CreatorSkillSettingsDialog(recipeId = "caption_pack", onDismiss = {}) }
        }

        val title = composeRule.onNodeWithText(resources.getString(R.string.recipe_caption_pack_name))
        title.assertIsDisplayed()
        val tiktok = composeRule.onNodeWithText(resources.getString(R.string.caption_pack_platform_tiktok))
        tiktok.assertIsOn().performClick().assertIsOff()
        tiktok.performClick().assertIsOn()
        val goal = composeRule.onNodeWithText(resources.getString(R.string.caption_pack_settings_goal))
        goal.performClick()
        composeRule.onNodeWithText(resources.getString(R.string.caption_pack_goal_get_saves)).performClick()
        composeRule.onNodeWithText(resources.getString(R.string.caption_pack_goal_get_saves)).assertIsDisplayed()
    }

    @Test fun originalResultPanelOffersAppendAndReplace() {
        val resources = InstrumentationRegistry.getInstrumentation().targetContext.resources
        var applied: AISkillApplyMode? = null
        composeRule.setContent {
            ChillScriptTheme {
                AISkillPreviewDialog(
                    recipe = BuiltInRecipes.all.first { it.id == "hook_generator" },
                    result = "1. Capture the thought before it disappears.",
                    selection = TextSelection(0, 0),
                    modes = listOf(AISkillApplyMode.APPEND_TO_END, AISkillApplyMode.REPLACE_ALL),
                    showsFirstActionHint = true,
                    onDismiss = {}, onApply = { applied = it },
                )
            }
        }
        composeRule.onNodeWithText(resources.getString(R.string.onboarding_first_action_ai_skill_result)).assertIsDisplayed()
        composeRule.onNodeWithText(resources.getString(R.string.ai_skill_apply_append)).assertIsDisplayed()
        composeRule.onNodeWithText(resources.getString(R.string.ai_skill_apply_replace_all)).assertIsDisplayed().performClick()
        composeRule.runOnIdle { assertEquals(AISkillApplyMode.REPLACE_ALL, applied) }
    }
}
