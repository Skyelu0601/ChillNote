package com.sponteoai.chillscript.ai

import android.content.Context
import com.sponteoai.chillscript.preferences.CreatorSkillPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.util.UUID

@Suppress("UseKtx") // These writes need the boolean result from SharedPreferences.commit().
class RecipeStore(context: Context) {
    private val preferences = context.getSharedPreferences("creator_skills", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }
    private var customRecipes = readCustom()

    init {
        CreatorSkillPreferences.initialize(context)
        installDefaultRecipesIfNeeded()
    }

    private val mutableInstalled = MutableStateFlow(loadInstalled())
    val installed: StateFlow<List<AgentRecipe>> = mutableInstalled.asStateFlow()

    val available: List<AgentRecipe>
        get() = BuiltInRecipes.all + customRecipes.getOrElse { emptyList() }
    val customRecipesLoadFailure: Throwable?
        get() = customRecipes.exceptionOrNull()

    fun toggle(recipe: AgentRecipe) {
        val ids = mutableInstalled.value.mapTo(mutableSetOf()) { it.id }
        if (!ids.add(recipe.id)) ids.remove(recipe.id)
        saveInstalledIds(ids)
        mutableInstalled.value = loadInstalled()
    }

    fun addCustom(name: String, prompt: String, systemIcon: String = "sparkles"): AgentRecipe {
        val recipe = AgentRecipe(
            id = "custom_${UUID.randomUUID()}",
            name = name.trim(),
            description = "Custom skill",
            prompt = prompt.trim(),
            category = RecipeCategory.SHAPE,
            isCustom = true,
            systemIcon = systemIcon.ifBlank { "sparkles" },
        )
        val custom = customRecipes.getOrElse { emptyList() } + recipe
        saveCustom(custom)
        saveInstalledIds(mutableInstalled.value.mapTo(mutableSetOf()) { it.id } + recipe.id)
        mutableInstalled.value = loadInstalled()
        return recipe
    }

    fun deleteCustom(recipe: AgentRecipe) {
        if (!recipe.isCustom) return
        val custom = customRecipes.getOrElse { emptyList() }.filterNot { it.id == recipe.id }
        saveCustom(custom)
        saveInstalledIds(mutableInstalled.value.mapTo(mutableSetOf()) { it.id }.apply { remove(recipe.id) })
        mutableInstalled.value = loadInstalled()
    }

    fun clearUserData() {
        check(preferences.edit().clear().commit()) { "Could not clear creator skill preferences" }
        customRecipes = Result.success(emptyList())
        installDefaultRecipesIfNeeded()
        mutableInstalled.value = loadInstalled()
    }

    private fun installDefaultRecipesIfNeeded() {
        val additionalInstalled = preferences.getBoolean(KEY_ADDITIONAL_DEFAULTS_INSTALLED, false)
        val whyViralInstalled = preferences.getBoolean(KEY_WHY_VIRAL_DEFAULT_INSTALLED, false)
        if (additionalInstalled && whyViralInstalled) return

        val installedIds = preferences.getStringSet(KEY_INSTALLED_IDS, null)
        val updatedIds = if (installedIds == null) {
            BuiltInRecipes.defaultIds
        } else {
            buildSet {
                addAll(installedIds)
                if (!additionalInstalled) addAll(BuiltInRecipes.additionalDefaultIds)
                if (!whyViralInstalled) add("why_viral")
            }
        }
        check(preferences.edit()
            .putStringSet(KEY_INSTALLED_IDS, updatedIds)
            .putBoolean(KEY_ADDITIONAL_DEFAULTS_INSTALLED, true)
            .putBoolean(KEY_WHY_VIRAL_DEFAULT_INSTALLED, true)
            .commit()
        ) {
            "Could not save default creator skills"
        }
    }

    private fun loadInstalled(): List<AgentRecipe> {
        val all = available.associateBy { it.id }
        val ids = preferences.getStringSet(KEY_INSTALLED_IDS, BuiltInRecipes.defaultIds).orEmpty() +
            customRecipes.getOrElse { emptyList() }.map { it.id }
        return ids.mapNotNull(all::get).sortedBy { recipe ->
            BuiltInRecipes.defaultOrder.indexOf(recipe.id).let { if (it < 0) Int.MAX_VALUE else it }
        }
    }

    private fun readCustom(): Result<List<AgentRecipe>> = runCatching {
        json.decodeFromString(ListSerializer(AgentRecipe.serializer()), preferences.getString(KEY_CUSTOM, "[]") ?: "[]")
    }

    private fun saveCustom(recipes: List<AgentRecipe>) {
        val encoded = json.encodeToString(ListSerializer(AgentRecipe.serializer()), recipes)
        check(preferences.edit().putString(KEY_CUSTOM, encoded).commit()) {
            "Could not save custom creator skills"
        }
        customRecipes = Result.success(recipes)
    }

    private fun saveInstalledIds(ids: Set<String>) {
        check(preferences.edit().putStringSet(KEY_INSTALLED_IDS, ids).commit()) {
            "Could not save installed creator skills"
        }
    }

    private companion object {
        const val KEY_INSTALLED_IDS = "installed_ids"
        const val KEY_ADDITIONAL_DEFAULTS_INSTALLED = "additional_default_recipes_installed"
        const val KEY_WHY_VIRAL_DEFAULT_INSTALLED = "why_viral_default_recipe_installed"
        const val KEY_CUSTOM = "custom_recipes"
    }
}
