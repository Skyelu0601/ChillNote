package com.sponteoai.chillscript.ai

import android.content.SharedPreferences
import java.lang.reflect.Proxy
import com.sponteoai.chillscript.preferences.RepurposeFormat
import com.sponteoai.chillscript.preferences.RepurposePackPreferences
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AgentRecipeTest {
    @Test fun builtInLibraryMatchesIosSkillSet() {
        assertEquals(10, BuiltInRecipes.all.size)
        assertTrue(BuiltInRecipes.defaultIds.all { id -> BuiltInRecipes.all.any { it.id == id } })
    }

    @Test fun skillResultOnlyOffersAppendAndReplaceEntireNote() {
        val source = "one two three"
        val selection = TextSelection(4, 7)
        assertEquals("one two three\n\nNEW", AISkillTextApplication.apply(source, "NEW", selection, AISkillApplyMode.APPEND_TO_END))
        assertEquals("NEW", AISkillTextApplication.apply(source, "NEW", selection, AISkillApplyMode.REPLACE_ALL))
        assertEquals(
            listOf(
                AISkillApplyMode.APPEND_TO_END,
                AISkillApplyMode.REPLACE_ALL,
            ),
            AISkillTextApplication.availableModes(selection),
        )
    }

    @Test fun collapsedSelectionOffersTheSameTwoModes() {
        val selection = TextSelection(4, 4)
        assertEquals(
            listOf(AISkillApplyMode.APPEND_TO_END, AISkillApplyMode.REPLACE_ALL),
            AISkillTextApplication.availableModes(selection),
        )
    }

    @Test fun translateInstructionIsIncludedAtRuntime() {
        val recipe = BuiltInRecipes.all.first { it.id == "translate" }
        val (prompt, _) = recipe.requestPrompts("你好", "French")
        assertTrue(prompt.contains("Target language: French"))
    }
    @Test fun customSkillsWithoutCategoryKeepTheirPromptAndIcon() {
        val data = """{"id":"custom_new","name":"Mine","description":"Custom","prompt":"Keep these words","isCustom":true,"systemIcon":"star"}"""
        val json = kotlinx.serialization.json.Json
        val recipe = json.decodeFromString(AgentRecipe.serializer(), data)
        assertEquals(RecipeCategory.SHAPE, recipe.category)
        assertEquals("Keep these words", recipe.prompt)
        assertEquals("star", recipe.systemIcon)
        assertEquals(recipe, json.decodeFromString(AgentRecipe.serializer(), json.encodeToString(AgentRecipe.serializer(), recipe)))
    }
    @Test fun brandVoiceExamplesMigrateAndStayDeleted() {
        val legacy = com.sponteoai.chillscript.preferences.BrandVoicePreferences.load(repurposeSettings(mapOf(
            "brandVoiceSample" to "Legacy writing", "brandVoiceTone" to "Old tone",
        )))
        assertEquals(listOf("Legacy writing"), legacy.samples)
        val multiple = com.sponteoai.chillscript.preferences.BrandVoicePreferences.load(repurposeSettings(mapOf(
            "brandVoiceSamples" to "[\"First example\",\"  \",\"Second example\"]",
        )))
        assertEquals(listOf("First example", "Second example"), multiple.samples)
        assertTrue(multiple.promptProfile.contains("Writing example 2:\nSecond example"))
        assertTrue(!multiple.promptProfile.contains("Old tone"))
        val deleted = com.sponteoai.chillscript.preferences.BrandVoicePreferences.load(repurposeSettings(mapOf(
            "brandVoiceSamples" to "[]", "brandVoiceSample" to "Legacy writing",
        )))
        assertTrue(!deleted.isConfigured)
    }

    @Test fun repurposeDefaultsAndLegacySelectionsArePreserved() {
        val defaults = listOf(RepurposeFormat.TIKTOK, RepurposeFormat.INSTAGRAM_REELS)
        assertEquals(defaults, RepurposePackPreferences.load(null).selectedFormats)
        assertEquals(defaults, RepurposePackPreferences.load(repurposeSettings(mapOf("repurposePackFormatInstagramCarousel" to true))).selectedFormats)
        val previous = RepurposePackPreferences.load(repurposeSettings(mapOf(
            "repurposePackFormatXPost" to true, "repurposePackFormatInstagramCarousel" to true,
        )))
        assertEquals(listOf(RepurposeFormat.X_POST), previous.selectedFormats)
        val selected = RepurposePackPreferences.load(repurposeSettings(mapOf(
            "repurposePackFormatYouTubeShorts" to true, "repurposePackFormatNewsletter" to true,
            "repurposePackShortVideoSeconds" to 90, "repurposePackIncludeCTA" to false,
            "repurposePackTone" to "bold", "repurposePackLongVideoMinutes" to 8,
        )))
        assertEquals(listOf(RepurposeFormat.YOUTUBE_SHORTS, RepurposeFormat.NEWSLETTER), selected.selectedFormats)
        assertEquals(8, selected.longVideoMinutes)
        assertEquals("", selected.lengthInstruction)
    }

    @Test fun captionPackPlatformRulesRequestPublishingCaptionsNotVideoScripts() {
        val recipe = BuiltInRecipes.all.first { it.id == "caption_pack" }
        val (_, systemPrompt) = recipe.requestPrompts("My edited draft")
        assertTrue(systemPrompt.contains("ready-to-publish caption text"))
        assertTrue(systemPrompt.contains("Output Title, Description, and Hashtags."))
        assertTrue(!systemPrompt.contains("ready-to-record video script"))
        assertTrue(!systemPrompt.contains("rather than writing a caption"))
        assertTrue(!systemPrompt.contains("Do not output a description or tags"))
    }

    @Test fun repurposePromptRequestsVideoScriptsForDefaultPlatforms() {
        val recipe = BuiltInRecipes.all.first { it.id == "repurpose_pack" }
        val (_, systemPrompt) = recipe.requestPrompts("My edited draft")
        assertTrue(systemPrompt.contains("ready-to-record video script"))
        assertTrue(systemPrompt.contains("## Instagram Reels"))
    }

    private fun repurposeSettings(values: Map<String, Any>): SharedPreferences =
        Proxy.newProxyInstance(SharedPreferences::class.java.classLoader, arrayOf(SharedPreferences::class.java)) { _, method, args ->
            when (method.name) {
                "getBoolean", "getString", "getInt" -> values[args!![0] as String] ?: args[1]
                else -> error("Unexpected preferences call: ${method.name}")
            }
        } as SharedPreferences


}
