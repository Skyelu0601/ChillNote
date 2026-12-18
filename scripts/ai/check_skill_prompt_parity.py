#!/usr/bin/env python3
"""Check the active native skill prompts, not retired UI/template helpers.

Run from any directory: python3 scripts/ai/check_skill_prompt_parity.py
Native unit tests separately cover request/settings wiring. This check follows
the standalone Create flow; archived note-chat prompts are outside its scope.
"""
from pathlib import Path
import difflib
import re
import sys
import textwrap

ROOT = Path(__file__).resolve().parents[2]
IOS = ROOT / "ios/chillnote"
ANDROID = ROOT / "android/app/src/main/java/com/sponteoai/chillscript"


def multiline(source, marker):
    tail = source[source.index(marker):]
    match = re.search(r'"""\n(.*?)\n\s*"""', tail, re.S)
    if not match:
        raise ValueError(f"Expected a multiline literal after {marker!r}")
    return textwrap.dedent(match[1]).strip()


def catalog(source, swift, preferences):
    pattern = r'AgentRecipe\(\s*id: "([^"]+)"' if swift else r'AgentRecipe\("([^"]+)"'
    entries = list(re.finditer(pattern, source))
    result = {}
    for index, match in enumerate(entries):
        key = match[1]
        if key in result:
            raise ValueError(f"Duplicate skill: {key}")
        chunk = source[match.start():entries[index + 1].start() if index + 1 < len(entries) else len(source)]
        if key == "repurpose_pack":
            result[key] = multiline(preferences, "adaptationRules =")
        elif key in {"translate", "style_match", "caption_pack"}:
            # These skills construct their prompts at runtime below.
            result[key] = "runtime/" + key
        else:
            result[key] = multiline(chunk, "prompt:" if swift else "AgentRecipe(")
    if not result:
        raise ValueError("No built-in skills found")
    return result


def runtime_systems(source, swift):
    marker = "func generateResult(" if swift else "fun AgentRecipe.requestPrompts("
    source = source[source.index(marker):]
    pattern = r'systemInstruction = """\n(.*?)\n\s*"""' if swift else r'val systemPrompt = """\n(.*?)\n\s*"""'
    literals = re.findall(pattern, source, re.S)
    if len(literals) != 6:
        raise ValueError("Expected translation, caption, two brand-voice, repurpose, and default branches")
    result = {}
    for index, literal in enumerate(literals):
        value = textwrap.dedent(literal).strip()
        for key in ["languageRule", "targetLanguage", "styleInstruction", "platformRules", "platformCTAInstruction", "outputTemplate"]:
            value = value.replace("\\(" + key + ")" if swift else "$" + key, "{" + key + "}")
        replacements = {
            "\\(RepurposePackPreferences.adaptationRules)": "{repurpose_rules}",
            "${com.sponteoai.chillscript.preferences.RepurposePackPreferences.adaptationRules}": "{repurpose_rules}",
            "\\(preferences.selectedFormatRules)": "{format_rules}",
            '${formats.joinToString("\\n") { it.formatRule }}': "{format_rules}",
            "\\(preferences.selectedOutputTemplate)": "{format_template}",
            '${formats.joinToString("\\n\\n") { it.outputTemplate }}': "{format_template}",
        }
        for expression, placeholder in replacements.items():
            value = value.replace(expression, placeholder)
        result[f"runtime/{index}"] = value
    return result


def repurpose_rules(source, swift):
    source = source[source.index("enum RepurposeFormat" if swift else "enum class RepurposeFormat"):]
    source = source[:source.index("outputTemplate")]
    rules = re.findall(r'"(- [^\n]+)"', source)
    if len(rules) != 8:
        raise ValueError("Expected all 8 Repurpose platform rules")
    return {"repurpose/" + rule.split(":", 1)[0][2:]: rule for rule in rules}


def main():
    try:
        ios_model = (IOS / "Models/AgentRecipe.swift").read_text()
        android_model = (ANDROID / "ai/AgentRecipe.kt").read_text()
        android_preferences = (ANDROID / "preferences/CreatorSkillPreferences.kt").read_text()
        left = catalog(ios_model, True, ios_model)
        right = catalog(android_model, False, android_preferences)
        if len(left) != 10 or left.keys() != right.keys():
            raise ValueError("The two catalogs must contain the same 10 skill IDs")
        left.update(runtime_systems(ios_model, True))
        right.update(runtime_systems(android_model, False))
        for key in ["sourceGroundingRules", "finalOutputCheck"]:
            left["shared/" + key] = multiline(ios_model, key + " =")
            right["shared/" + key] = multiline(android_model, key + " =")
        left.update(repurpose_rules(ios_model, True))
        right.update(repurpose_rules(android_preferences, False))
        differences = []
        for key in left:
            if left[key] != right[key]:
                differences.extend(difflib.unified_diff(left[key].splitlines(), right[key].splitlines(),
                                                       fromfile=f"iOS/{key}", tofile=f"Android/{key}", lineterm=""))
        if differences:
            print("\n".join(differences), file=sys.stderr)
            return 1
        humanizer_rules = left["humanizer"].split("Check and remove these 29 AI-writing patterns:", 1)[1]
        if re.findall(r"^(\d+)\. ", humanizer_rules, re.M) != [str(i) for i in range(1, 30)]:
            raise ValueError("Humanizer must retain all 29 numbered rules")
        print(f"PASS: {len(left)} active prompt/settings sections match; Humanizer retains all 29 rules.")
        return 0
    except (ValueError, IndexError, KeyError) as error:
        print(f"FAIL: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
