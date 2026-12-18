package com.sponteoai.chillscript.ai

import android.content.Context
import android.content.ContextWrapper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class RecipeFavoritesTest {
    @Test
    fun installedSkillsPersistWithoutFavoriteLimits() {
        val prefix = "skill_test_${UUID.randomUUID()}_"
        val context = object : ContextWrapper(InstrumentationRegistry.getInstrumentation().targetContext) {
            override fun getSharedPreferences(name: String, mode: Int) = super.getSharedPreferences(prefix + name, mode)
        }
        try {
            val store = RecipeStore(context)
            assertEquals(
                listOf("hook_generator", "why_viral", "caption_pack", "rewrite", "repurpose_pack", "style_match", "title_thumbnail"),
                store.installed.value.map { it.id },
            )
            BuiltInRecipes.all.filterNot { it in store.installed.value }.forEach(store::toggle)
            assertEquals(BuiltInRecipes.all.size, store.installed.value.size)
            assertEquals(store.installed.value, RecipeStore(context).installed.value)
            store.installed.value.toList().forEach(store::toggle)
            assertTrue(RecipeStore(context).installed.value.isEmpty())
            val custom = store.addCustom("Test skill", "Rewrite the input")
            assertTrue(custom in store.installed.value)
            assertTrue(custom in RecipeStore(context).installed.value)
            store.deleteCustom(custom)
            assertFalse(custom in RecipeStore(context).available)
        } finally {
            context.getSharedPreferences("creator_skills", Context.MODE_PRIVATE).edit().clear().commit()
        }
    }

    @Test
    fun upgradingAddsNewDefaultsOnlyOnceAndKeepsExistingSelections() {
        val prefix = "skill_test_${UUID.randomUUID()}_"
        val context = object : ContextWrapper(InstrumentationRegistry.getInstrumentation().targetContext) {
            override fun getSharedPreferences(name: String, mode: Int) = super.getSharedPreferences(prefix + name, mode)
        }
        val preferences = context.getSharedPreferences("creator_skills", Context.MODE_PRIVATE)
        try {
            val previousIds = setOf("summarize", "rewrite", "style_match")
            assertTrue(preferences.edit().putStringSet("installed_ids", previousIds).commit())

            val store = RecipeStore(context)
            assertEquals(previousIds + setOf("title_thumbnail", "why_viral"), store.installed.value.map { it.id }.toSet())
            store.toggle(store.installed.value.single { it.id == "title_thumbnail" })
            store.toggle(store.installed.value.single { it.id == "why_viral" })
            assertEquals(previousIds, RecipeStore(context).installed.value.map { it.id }.toSet())
        } finally {
            preferences.edit().clear().commit()
        }
    }
}
