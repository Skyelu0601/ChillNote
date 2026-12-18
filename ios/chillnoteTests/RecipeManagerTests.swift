import XCTest
@testable import chillnote

@MainActor
final class RecipeManagerTests: XCTestCase {
    private var defaults: UserDefaults!
    private var suiteName: String!
    override func setUp() {
        suiteName = "recipe-manager-tests-" + UUID().uuidString
        defaults = UserDefaults(suiteName: suiteName)!
    }
    override func tearDown() { defaults.removePersistentDomain(forName: suiteName) }

    func testNewInstallStartsWithSevenSkillsInOrder() {
        let manager = RecipeManager(userDefaults: defaults)
        XCTAssertEqual(manager.savedRecipes.map(\.id), [
            "hook_generator", "why_viral", "caption_pack", "rewrite", "repurpose_pack", "style_match", "title_thumbnail"
        ])
    }

    func testUpgradeAddsNewDefaultsOnlyOnceAndKeepsExistingSelections() throws {
        let previous = AgentRecipe.allRecipes.filter { ["summarize", "rewrite", "style_match"].contains($0.id) }
        let data = try JSONEncoder().encode(previous)
        defaults.set(String(decoding: data, as: UTF8.self), forKey: "savedRecipesJSON")
        for key in ["defaultRecipesInstalled", "hookRecipeInstalled", "captionPackRecipeInstalled",
                    "rewriteRecipeInstalled", "repurposePackRecipeInstalled"] {
            defaults.set(true, forKey: key)
        }

        let manager = RecipeManager(userDefaults: defaults)
        XCTAssertEqual(manager.savedRecipes.map(\.id), previous.map(\.id) + ["title_thumbnail", "why_viral"])
        for addedID in ["title_thumbnail", "why_viral"] {
            let added = try XCTUnwrap(manager.savedRecipes.first { $0.id == addedID })
            manager.removeRecipe(added)
        }
        XCTAssertEqual(RecipeManager(userDefaults: defaults).savedRecipes, previous)
    }

    func testCustomSkillIsInstalledAndSurvivesReopening() {
        let manager = RecipeManager(userDefaults: defaults)
        let custom = manager.addCustomRecipe(name: "My skill", systemIcon: "star", prompt: "My instructions")
        XCTAssertEqual(manager.savedRecipes.filter { $0.id == custom.id }, [custom])
        XCTAssertTrue(manager.isAdded(custom))
        let reopened = RecipeManager(userDefaults: defaults)
        XCTAssertEqual(reopened.customRecipes, [custom])
        XCTAssertEqual(reopened.savedRecipes.filter { $0.id == custom.id }, [custom])
        manager.deleteCustomRecipe(custom)
        XCTAssertFalse(RecipeManager(userDefaults: defaults).customRecipes.contains(custom))
    }

    func testInstalledSkillsHaveNoFourSkillLimitAndCanAllBeRemoved() {
        let manager = RecipeManager(userDefaults: defaults)
        for recipe in AgentRecipe.allRecipes { manager.addRecipe(recipe) }
        XCTAssertEqual(manager.savedRecipes.count, AgentRecipe.allRecipes.count)
        XCTAssertEqual(RecipeManager(userDefaults: defaults).savedRecipes, manager.savedRecipes)
        for recipe in manager.savedRecipes { manager.removeRecipe(recipe) }
        XCTAssertTrue(RecipeManager(userDefaults: defaults).savedRecipes.isEmpty)
    }

    func testNewerCustomRecipesWithoutCategoryRemainReadable() throws {
        defaults.set("""
        [{"id":"custom_new","systemIcon":"star","name":"Mine","description":"Custom","prompt":"Keep my words","isCustom":true}]
        """, forKey: "customRecipesJSON")
        let manager = RecipeManager(userDefaults: defaults)
        let recipe = try XCTUnwrap(manager.customRecipes.first)
        XCTAssertEqual(recipe.category, .shape)
        XCTAssertEqual(recipe.prompt, "Keep my words")
        XCTAssertTrue(manager.savedRecipes.contains(recipe))
        XCTAssertEqual(RecipeManager(userDefaults: defaults).customRecipes, [recipe])
    }

    func testCachedBuiltInInstructionsResolveToOriginalCatalog() throws {
        let stale = AgentRecipe(id: "rewrite", systemIcon: "star", name: "Old cache", description: "", prompt: "Chat prompt")
        defaults.set(String(data: try JSONEncoder().encode([stale]), encoding: .utf8), forKey: "savedRecipesJSON")
        let manager = RecipeManager(userDefaults: defaults)
        XCTAssertEqual(manager.savedRecipes.first { $0.id == "rewrite" }, AgentRecipe.allRecipes.first { $0.id == "rewrite" })
        XCTAssertFalse(AgentRecipe.allRecipes.contains { $0.id == "timed_script" })
        XCTAssertTrue(AgentRecipe.allRecipes.contains { $0.id == "title_thumbnail" })
    }
}
