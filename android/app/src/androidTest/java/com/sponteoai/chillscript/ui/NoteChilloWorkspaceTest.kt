package com.sponteoai.chillscript.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.ai.BuiltInRecipes
import com.sponteoai.chillscript.chillo.ChilloController
import com.sponteoai.chillscript.chillo.ChilloDataSource
import com.sponteoai.chillscript.chillo.ChilloScreen
import com.sponteoai.chillscript.ui.editor.IOSCreateWorkspace
import com.sponteoai.chillscript.ui.theme.ChillScriptTheme
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NoteChilloWorkspaceTest {
    @get:Rule val rule = createComposeRule()
    private fun text(id: Int) = InstrumentationRegistry.getInstrumentation().targetContext.getString(id)

    @Test fun createOpensChilloWithNoteTitleAndReturnsToSkills() {
        val noteTitle = "Sample note about short videos"
        val controller = ChilloController(object : ChilloDataSource {
            override val json = Json { ignoreUnknownKeys = true }

            override suspend fun request(path: String, method: String, body: JsonObject?): JsonObject {
                check(method == "GET")
                val response = when (path) {
                    "/library" -> """{"total":1,"available":1,"indexed":0,"pending":0,"consentVersion":1}"""
                    "/conversations" -> """{"conversations":[]}"""
                    else -> error("Unexpected request: $path")
                }
                return json.parseToJsonElement(response).jsonObject
            }
        }, contextNoteId = "sample-note")

        rule.setContent {
            var showChillo by remember { mutableStateOf(false) }
            ChillScriptTheme {
                if (showChillo) {
                    ChilloScreen(
                        controller = controller,
                        onBack = { showChillo = false },
                        onOpenNote = { false },
                        onInsufficientCredits = {},
                        contextNoteTitle = { noteTitle },
                    )
                } else {
                    IOSCreateWorkspace(
                        recipes = BuiltInRecipes.all.filter { it.id == "rewrite" },
                        enabled = true,
                        canTalkToChillo = true,
                        onTalkToChillo = { showChillo = true },
                        onSelect = {},
                        onManageSkills = {},
                        minimumHeight = 0.dp,
                        onFirstSkillBounds = {},
                    )
                }
            }
        }

        val talk = rule.onNodeWithText(text(R.string.note_workspace_talk_to_chillo))
        val manage = rule.onNodeWithText(text(R.string.note_workspace_manage_skills))
        talk.assertIsDisplayed()
        assertTrue(talk.fetchSemanticsNode().boundsInRoot.top < manage.fetchSemanticsNode().boundsInRoot.top)
        talk.performClick()
        rule.onNodeWithText(text(R.string.chillo_context_title)).assertIsDisplayed()
        rule.onNodeWithText(noteTitle).assertIsDisplayed()
        rule.onNodeWithContentDescription(text(R.string.common_back)).performClick()
        talk.assertIsDisplayed()
        manage.assertIsDisplayed()
    }
}
