import Foundation
import OSLog
import SwiftUI

final class RecipeManager: ObservableObject {
    static let shared = RecipeManager()
    private static let logger = Logger(subsystem: "com.chillnote.app", category: "recipe-manager")
    private static let additionalDefaultRecipeIDs = ["style_match", "title_thumbnail"]
    private static let defaultRecipes = (
        ["hook_generator", "why_viral", "caption_pack", "rewrite", "repurpose_pack"] + additionalDefaultRecipeIDs
    ).compactMap { id in AgentRecipe.allRecipes.first { $0.id == id } }
    static let retiredRecipeIds: Set<String> = [
        "draft_email",
        "devils_advocate",
        "fix_grammar",
        "release_notes",
        "merge_notes",
        "twitter_post",
        "linkedin_post",
        "brainstorm",
        "expand",
        "timed_script",
        "youtube_script"
    ]

    @AppStorage("savedRecipesJSON") private var savedRecipesJSON: String = "[]"
    @AppStorage("customRecipesJSON") private var customRecipesJSON: String = "[]"
    @AppStorage("defaultRecipesInstalled") private var defaultRecipesInstalled = false
    @AppStorage("hookRecipeInstalled") private var hookRecipeInstalled = false
    @AppStorage("captionPackRecipeInstalled") private var captionPackRecipeInstalled = false
    @AppStorage("rewriteRecipeInstalled") private var rewriteRecipeInstalled = false
    @AppStorage("repurposePackRecipeInstalled") private var repurposePackRecipeInstalled = false
    @AppStorage("additionalDefaultRecipesInstalled") private var additionalDefaultRecipesInstalled = false
    @AppStorage("whyViralRecipeInstalled") private var whyViralRecipeInstalled = false

    @Published var savedRecipes: [AgentRecipe] = [] {
        didSet { saveToDisk() }
    }

    @Published var savedRecipeIds: Set<String> = []
    @Published var customRecipes: [AgentRecipe] = [] {
        didSet { saveCustomToDisk() }
    }

    private let defaults: UserDefaults
    private let ownersKey = "customRecipeOwnerByID"
    private var owners: [String: String] {
        get { defaults.dictionary(forKey: ownersKey) as? [String: String] ?? [:] }
        set { defaults.set(newValue, forKey: ownersKey) }
    }

    init(userDefaults: UserDefaults = .standard) {
        defaults = userDefaults
        _savedRecipesJSON = AppStorage(wrappedValue: "[]", "savedRecipesJSON", store: userDefaults)
        _customRecipesJSON = AppStorage(wrappedValue: "[]", "customRecipesJSON", store: userDefaults)
        _defaultRecipesInstalled = AppStorage(wrappedValue: false, "defaultRecipesInstalled", store: userDefaults)
        _hookRecipeInstalled = AppStorage(wrappedValue: false, "hookRecipeInstalled", store: userDefaults)
        _captionPackRecipeInstalled = AppStorage(wrappedValue: false, "captionPackRecipeInstalled", store: userDefaults)
        _rewriteRecipeInstalled = AppStorage(wrappedValue: false, "rewriteRecipeInstalled", store: userDefaults)
        _repurposePackRecipeInstalled = AppStorage(wrappedValue: false, "repurposePackRecipeInstalled", store: userDefaults)
        _additionalDefaultRecipesInstalled = AppStorage(wrappedValue: false, "additionalDefaultRecipesInstalled", store: userDefaults)
        _whyViralRecipeInstalled = AppStorage(wrappedValue: false, "whyViralRecipeInstalled", store: userDefaults)
        loadFromDisk()
#if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-reset-preview-skill-favorites") {
            savedRecipes = Self.defaultRecipes
            savedRecipeIds = Set(savedRecipes.map(\.id))
        }
#endif
        installDefaultRecipesIfNeeded()
        installHookRecipeIfNeeded()
        installCaptionPackRecipeIfNeeded()
        installRewriteRecipeIfNeeded()
        installRepurposePackRecipeIfNeeded()
        installAdditionalDefaultRecipesIfNeeded()
        installWhyViralRecipeIfNeeded()
    }

    func toggleRecipe(_ recipe: AgentRecipe) {
        if savedRecipeIds.contains(recipe.id) {
            removeRecipe(recipe)
        } else {
            addRecipe(recipe)
        }
    }

    func addRecipe(_ recipe: AgentRecipe) {
        guard !savedRecipeIds.contains(recipe.id) else { return }
        savedRecipes.append(recipe)
        savedRecipeIds.insert(recipe.id)
    }

    func removeRecipe(_ recipe: AgentRecipe) {
        savedRecipes.removeAll { $0.id == recipe.id }
        savedRecipeIds.remove(recipe.id)
    }

    func isAdded(_ recipe: AgentRecipe) -> Bool {
        savedRecipeIds.contains(recipe.id)
    }

    func addCustomRecipe(name: String, systemIcon: String, prompt: String, ownerUserId: String? = nil) -> AgentRecipe {
        let recipe = AgentRecipe(
            id: "custom_\(UUID().uuidString)",
            systemIcon: systemIcon,
            name: name,
            description: L10n.text("recipes.custom_skill"),
            prompt: prompt,
            category: .shape,
            isCustom: true
        )
        if let ownerUserId, !ownerUserId.isEmpty { owners[recipe.id] = ownerUserId }
        customRecipes.append(recipe)
        addRecipe(recipe)
        return recipe
    }

    func deleteCustomRecipe(_ recipe: AgentRecipe) {
        owners[recipe.id] = nil
        customRecipes.removeAll { $0.id == recipe.id }
        removeRecipe(recipe)
    }

    func visibleRecipes(for userId: String?) -> [AgentRecipe] {
        let ownership = owners
        return savedRecipes.filter { recipe in
            guard let owner = ownership[recipe.id] else { return true }
            return userId?.caseInsensitiveCompare(owner) == .orderedSame
        }
    }

    func clearUserData(for userId: String) {
        // Pre-existing device-wide recipes have no reliable account attribution.
        let ids = Set(owners.filter { $0.value.caseInsensitiveCompare(userId) == .orderedSame }.keys)
        guard !ids.isEmpty else { return }
        customRecipes.removeAll { ids.contains($0.id) }
        savedRecipes.removeAll { $0.isCustom && ids.contains($0.id) }
        owners = owners.filter { !ids.contains($0.key) }
        savedRecipeIds = Set(savedRecipes.map(\.id))
    }

    func installDefaultRecipesIfNeeded() {
        guard !defaultRecipesInstalled else { return }
        guard savedRecipes.isEmpty else {
            defaultRecipesInstalled = true
            return
        }

        savedRecipes = Self.defaultRecipes
        defaultRecipesInstalled = true
    }

    func installCaptionPackRecipeIfNeeded() {
        guard !captionPackRecipeInstalled else { return }
        guard let recipe = AgentRecipe.allRecipes.first(where: { $0.id == "caption_pack" }) else { return }

        if !savedRecipeIds.contains(recipe.id) {
            addRecipe(recipe)
        }
        captionPackRecipeInstalled = true
    }

    func installHookRecipeIfNeeded() {
        guard !hookRecipeInstalled else { return }
        guard let recipe = AgentRecipe.allRecipes.first(where: { $0.id == "hook_generator" }) else { return }

        if !savedRecipeIds.contains(recipe.id) {
            addRecipe(recipe)
        }
        hookRecipeInstalled = true
    }

    func installRewriteRecipeIfNeeded() {
        guard !rewriteRecipeInstalled else { return }
        guard let recipe = AgentRecipe.allRecipes.first(where: { $0.id == "rewrite" }) else { return }

        if !savedRecipeIds.contains(recipe.id) {
            addRecipe(recipe)
        }
        rewriteRecipeInstalled = true
    }

    func installRepurposePackRecipeIfNeeded() {
        guard !repurposePackRecipeInstalled else { return }
        guard let recipe = AgentRecipe.allRecipes.first(where: { $0.id == "repurpose_pack" }) else { return }

        if !savedRecipeIds.contains(recipe.id) {
            addRecipe(recipe)
        }
        repurposePackRecipeInstalled = true
    }

    private func installAdditionalDefaultRecipesIfNeeded() {
        guard !additionalDefaultRecipesInstalled else { return }
        let missingRecipes = Self.defaultRecipes.filter {
            Self.additionalDefaultRecipeIDs.contains($0.id) && !savedRecipeIds.contains($0.id)
        }
        if !missingRecipes.isEmpty {
            savedRecipes.append(contentsOf: missingRecipes)
        }
        additionalDefaultRecipesInstalled = true
    }

    private func installWhyViralRecipeIfNeeded() {
        guard !whyViralRecipeInstalled else { return }
        defer { whyViralRecipeInstalled = true }
        guard !savedRecipeIds.contains("why_viral"),
              let recipe = AgentRecipe.allRecipes.first(where: { $0.id == "why_viral" }) else { return }
        if let hookIndex = savedRecipes.firstIndex(where: { $0.id == "hook_generator" }) {
            savedRecipes.insert(recipe, at: hookIndex + 1)
        } else {
            savedRecipes.append(recipe)
        }
        savedRecipeIds.insert(recipe.id)
    }

    private func loadFromDisk() {
        if let data = customRecipesJSON.data(using: .utf8) {
            do {
                customRecipes = try JSONDecoder().decode([AgentRecipe].self, from: data)
            } catch {
                Self.logger.error("Failed to decode custom recipes: \(error.localizedDescription, privacy: .public)")
                customRecipes = []
            }
        } else {
            Self.logger.error("Failed to read custom recipes JSON as UTF-8")
            customRecipes = []
        }

        if let data = savedRecipesJSON.data(using: .utf8) {
            do {
                let decoded = try JSONDecoder().decode([AgentRecipe].self, from: data)
                savedRecipes = decoded.filter { !Self.retiredRecipeIds.contains($0.id) }.compactMap { recipe in
                    recipe.isCustom ? recipe : AgentRecipe.allRecipes.first { $0.id == recipe.id }
                }
            } catch {
                Self.logger.error("Failed to decode saved recipes: \(error.localizedDescription, privacy: .public)")
                savedRecipes = []
                savedRecipeIds = []
            }
        } else {
            Self.logger.error("Failed to read saved recipes JSON as UTF-8")
            savedRecipes = []
            savedRecipeIds = []
        }
        // Newer versions stored custom skills separately from the old installed list.
        let installedIDs = Set(savedRecipes.map(\.id))
        savedRecipes += customRecipes.filter { !installedIDs.contains($0.id) }
        savedRecipeIds = Set(savedRecipes.map { $0.id })
    }

    private func saveToDisk() {
        do {
            let encoded = try JSONEncoder().encode(savedRecipes)
            guard let jsonString = String(data: encoded, encoding: .utf8) else {
                Self.logger.error("Failed to encode saved recipes JSON as UTF-8")
                return
            }
            savedRecipesJSON = jsonString
            savedRecipeIds = Set(savedRecipes.map { $0.id })
        } catch {
            Self.logger.error("Failed to encode saved recipes: \(error.localizedDescription, privacy: .public)")
        }
    }


    private func saveCustomToDisk() {
        do {
            let encoded = try JSONEncoder().encode(customRecipes)
            guard let jsonString = String(data: encoded, encoding: .utf8) else {
                Self.logger.error("Failed to encode custom recipes JSON as UTF-8")
                return
            }
            customRecipesJSON = jsonString
        } catch {
            Self.logger.error("Failed to encode custom recipes: \(error.localizedDescription, privacy: .public)")
        }
    }
}
