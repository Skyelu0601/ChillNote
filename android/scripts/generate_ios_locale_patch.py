#!/usr/bin/env python3
"""Generate an apply_patch payload for Android strings backed by iOS xcstrings.

The script only prints a patch. It intentionally skips Android-only copy when no
safe iOS semantic equivalent exists, allowing Android's English resources to be
used as the fallback instead of attaching an incorrect translation.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

from validate_localizations import (
    format_token_errors,
    placeholder_signature,
    scan_format_tokens,
)


ROOT = Path(__file__).resolve().parents[2]
ANDROID_STRINGS = ROOT / "android/app/src/main/res/values/strings.xml"
IOS_STRINGS = ROOT / "ios/chillnote/Resources/Localizable.xcstrings"

LOCALES = {
    "pt-BR": ("pt-BR", "values-pt"),
    "pt-PT": ("pt-PT", "values-pt-rPT"),
    "de": ("de", "values-de"),
    "es": ("es", "values-es"),
    "fr": ("fr", "values-fr"),
    "ja": ("ja", "values-ja"),
    "ko": ("ko", "values-ko"),
    "zh-Hans": ("zh-Hans", "values-zh-rCN"),
    "zh-Hant": ("zh-Hant", "values-zh-rTW"),
}

# These mappings connect Android resource names to the exact, currently used
# iOS semantic key. Android's base copy must stay identical to the iOS English
# value (apart from platform-specific terms and placeholder syntax); do not use
# this table to justify divergent wording.
SEMANTIC_KEY_OVERRIDES = {
    "home_create_note": "home.header.accessibility.create_blank_note",
    "common_retry": "common.retry",
    "common_ok": "common.ok",
    "common_undo": "common.undo",
    "common_continue": "common.continue",
    "common_cancel": "common.cancel",
    "common_delete": "common.delete",
    "common_save": "common.save",
    "home_notes_syncing": "home.notes.syncing",
    "note_source_accessibility_open": "note_source.accessibility.open",
    "note_pin_action": "home.notes.action.pin",
    "note_unpin_action": "home.notes.action.unpin",
    "note_detail_recording_duration_progress": "note_detail.recording.duration_progress",
    "settings_export_failed_title": "settings.alert.export_failed.title",
    "note_actions": "note_detail.header.accessibility.more_actions",
    "note_move_to_published": "home.notes.action.mark_published",
    "home_section_trash": "sidebar.nav.recycle_bin",
    "tags_add": "note_detail.tag.add",
    "tags_create_title": "note_detail.add_tag.title",
    "note_tags_title": "sidebar.tags.title",
    "auth_login_send_code": "auth.login.send_code",
    "auth_login_code_sent_to_format": "auth.login.code_sent_to_format",
    "auth_login_back_to_options": "auth.login.back_to_options",
    "auth_login_email_button": "auth.login.email_button",
    "auth_login_email_title": "auth.login.email_title",
    "auth_login_email_help": "auth.login.email_help",
    "auth_login_email_placeholder": "auth.login.email_placeholder",
    "auth_login_email_invalid": "auth.login.email_invalid",
    "auth_login_code_title": "auth.login.code_title",
    "auth_login_change_email": "auth.login.change_email",
    "auth_login_verification_code_placeholder": "auth.login.verification_code_placeholder",
    "auth_login_verify_button": "auth.login.verify_button",
    "auth_login_resend_code": "auth.login.resend_code",
    "auth_login_resend_countdown_format": "auth.login.resend_countdown_format",
    "auth_login_legal_markdown": "auth.login.legal_markdown",
    "quick_capture_link_import_placeholder_title": "quick_capture.link_import.placeholder.title",
    "quick_capture_link_import_placeholder_format": "quick_capture.link_import.placeholder.body",
    "share_extension_reading_content": "share_extension.reading_content",
    "share_extension_saving": "share_extension.saving",
    "share_extension_saved": "share_extension.saved",
    "share_extension_failed": "share_extension.failed",
    "share_extension_no_link": "share_extension.no_link",
    "share_extension_source_format": "share_extension.source_format",
    "link_import_processing": "quick_capture.link_import.status.processing",
    "link_import_failed": "quick_capture.link_import.status.failed",
    "home_select_notes": "home.header.title_menu.select_notes",
    "home_accessibility_open_sidebar": "home.header.accessibility.title_menu",
    "home_accessibility_search": "home.header.accessibility.search",
    "home_accessibility_empty_recycle_bin": "home.header.accessibility.empty_recycle_bin",
    "quick_capture_paste_link": "quick_capture.more.paste_link.title",
    "quick_capture_text": "quick_capture.accessibility.text",
    "note_pinned_accessibility": "home.notes.accessibility.pinned",
    "note_workspace_note": "note_detail.workspace.tab.note",
    "note_workspace_create": "note_detail.workspace.tab.create",
    "note_workspace_record": "note_detail.workspace.tab.record",
    "note_workspace_manage_skills": "note_detail.ai_skills.manage",
    "note_workspace_start_recording": "note_detail.record.action.start",
    "note_workspace_record_metadata": "note_detail.record.metadata",
    "onboarding_first_action_ai_skills": "onboarding.first_action.ai_skills",
    "onboarding_first_action_record_tab": "onboarding.first_action.record_tab",
    "onboarding_first_action_step_progress": "onboarding.first_action.step_progress",
    "note_detail_trash_deleted_in_days": "note_detail.trash.deleted_in_days",
    "note_detail_trash_deleted_today": "note_detail.trash.deleted_today",
    "note_header_add_topic": "note_detail.tag.add",
    "note_header_export_markdown": "note_detail.header.action.export_markdown",
    "note_header_delete_note": "note_detail.header.action.delete_note",
    "note_detail_delete_confirmation_title": "note_detail.alert.delete.title",
    "note_detail_delete_confirmation_message": "note_detail.alert.delete.message",
    "note_header_restore_action": "home.notes.action.restore",
    "note_header_accessibility_back": "note_detail.header.accessibility.back",
    "note_header_accessibility_more_actions": "note_detail.header.accessibility.more_actions",
    "sidebar_membership_upgrade": "sidebar.membership.upgrade",
    "sidebar_credits_locked": "sidebar.credits.locked",
    "sidebar_credits_remaining": "sidebar.credits.remaining",
    "home_batch_tag_empty": "home.batch_tag.empty",
    "home_batch_tag_partial": "home.batch_tag.partial",
    "home_batch_delete_title": "home.alert.delete_notes.title",
    "home_ask_soft_limit_message": "home.alert.ask_soft_limit.message",
    "home_ask_hard_limit_message": "home.alert.ask_hard_limit.message",
    "auth_login_google_button": "auth.login.google_button",
    "auth_login_apple_button": "auth.login.apple_button",
    "auth_apple_failed": "error.auth.apple_init_failed",
    "auth_login_error_invalid_verification_code": "auth.login.error.invalid_verification_code",
    "auth_login_error_network": "auth.login.error.network",
    "auth_login_error_send_failed": "auth.login.error.send_failed",
    "auth_login_error_too_many_requests": "auth.login.error.too_many_requests",
    "auth_login_error_verification_failed": "auth.login.error.verification_failed",
    "settings_unknown_email": "settings.account.unknown_email",
    "settings_ui_account_title": "settings.account.title",
    "settings_ui_subscription_plan": "settings.account.subscription_plan",
    "settings_ui_pro_active": "settings.account.pro_active",
    "settings_ui_free_plan": "settings.account.free_plan",
    "settings_ui_manage": "settings.account.manage",
    "settings_ui_upgrade": "settings.account.upgrade",
    "settings_ui_permissions": "settings.data.permissions",
    "settings_ui_user_agreement": "settings.support.user_agreement",
    "settings_ui_delete_account": "settings.account.delete_account",
    "settings_ui_sign_out": "settings.account.sign_out",
    "settings_sign_out_confirm_message": "settings.alert.sign_out.message",
    "settings_terms": "subscription.terms_of_use",
    "settings_delete_account_confirm_title": "settings.alert.delete_account.title",
    "settings_delete_account_confirm_message": "settings.alert.delete_account.message",
    "settings_export_progress_packaging": "notes_export.progress.packaging_zip",
    "settings_export_progress_preparing": "notes_export.progress.preparing_package",
    "settings_export_progress_writing": "notes_export.progress.writing_markdown_files",
    "subscription_current_pro": "subscription.brand.pro_title",
    "credits_upgrade_badge": "credits_upgrade.badge",
    "ai_skills_result_show_more": "ai_skills.result.action.show_more",
    "ai_skills_result_show_less": "ai_skills.result.action.show_less",
    "following_action_add": "following.action.add",
    "following_action_check_now": "following.action.check_now",
    "following_action_follow": "following.action.follow",
    "following_action_following": "following.action.following",
    "following_action_pause": "following.action.pause",
    "following_action_resume": "following.action.resume",
    "following_action_unfollow": "following.action.unfollow",
    "following_add_follow_link_cta": "following.add.follow_link_cta",
    "following_add_import_latest_toggle": "following.add.import_latest_toggle",
    "following_add_paste_placeholder": "following.add.paste_placeholder",
    "following_add_paste_title": "following.add.paste_title",
    "following_add_search_hint": "following.add.search_hint",
    "following_add_search_instead": "following.add.search_instead",
    "following_add_search_placeholder": "following.add.search_placeholder",
    "following_add_search_title": "following.add.search_title",
    "following_add_searching": "following.add.searching",
    "following_add_title": "following.add.title",
    "following_empty_cta": "following.empty.cta",
    "following_empty_message": "following.empty.message",
    "following_empty_title": "following.empty.title",
    "following_error_generic": "following.error.generic",
    "following_error_invalid_link": "following.error.invalid_link",
    "following_error_title": "following.error.title",
    "following_footer_hint": "following.footer.hint",
    "following_platform_podcast": "following.platform.podcast",
    "following_status_check_failed": "following.status.check_failed",
    "following_status_check_partial": "following.status.check_partial",
    "following_status_insufficient_credits": "following.status.insufficient_credits",
    "following_status_monthly_limit": "following.status.monthly_limit",
    "following_status_paused_badge": "following.status.paused_badge",
    "following_status_pro_required": "following.status.pro_required",
    "following_status_too_long": "following.status.too_long",
    "following_title": "following.title",
    "following_toast_added": "following.toast.added",
    "following_toast_imported_latest": "following.toast.imported_latest",
    "following_toast_up_to_date": "following.toast.up_to_date",
    "subscription_products_unavailable": "subscription.unavailable",
    "subscription_manage": "subscription.manage",
    "subscription_upgrade_title": "subscription.upgrade_title",
    "subscription_restore_purchases": "subscription.restore_purchases",
    "subscription_onboarding_no_payment": "subscription.onboarding.no_payment_due_now",
    "subscription_onboarding_trial_title": "subscription.onboarding.trial_title_fallback",
    "subscription_onboarding_annual_price": "subscription.onboarding.annual_billing_after_trial",
    "subscription_onboarding_feature_video": "subscription.onboarding.feature.video_to_text",
    "subscription_active_privileges": "subscription.active_privileges",
    "subscription_badge_best_value": "subscription.badge.best_value",
    "subscription_badge_flexible": "subscription.badge.flexible",
    "subscription_badge_free_trial_format": "subscription.badge.free_trial",
    "subscription_benefit_custom_skills_title": "subscription.benefit.custom_skills.title",
    "subscription_benefit_custom_skills_subtitle": "subscription.benefit.custom_skills.subtitle",
    "subscription_benefit_flexible_capture_title": "subscription.benefit.flexible_capture.title",
    "subscription_benefit_flexible_capture_subtitle": "subscription.benefit.flexible_capture.subtitle",
    "subscription_benefit_unlimited_chat_title": "subscription.benefit.unlimited_chat.title",
    "subscription_benefit_unlimited_chat_subtitle": "subscription.benefit.unlimited_chat.subtitle",
    "subscription_benefit_deep_dives_title": "subscription.benefit.deep_dives.title",
    "subscription_benefit_deep_dives_subtitle": "subscription.benefit.deep_dives.subtitle",
    "subscription_billing_period_yearly": "subscription.billing_period.yearly",
    "subscription_cta_start_free_trial_format": "subscription.cta.start_free_trial",
    "subscription_discount_save_percent": "subscription.discount.save_percent",
    "subscription_equivalent_monthly_billed_yearly_format": "subscription.equivalent_monthly_billed_yearly",
    "subscription_free_trial_then_price_format": "subscription.free_trial_then_price",
    "subscription_interval_yearly": "subscription.interval.yearly",
    "subscription_loading_prices": "subscription.loading_prices",
    "subscription_onboarding_cta_next": "subscription.onboarding.cta.next",
    "subscription_onboarding_trial_title_format": "subscription.onboarding.trial_title",
    "subscription_onboarding_weekly_price_after_trial_format": "subscription.onboarding.weekly_price_after_trial",
    "subscription_plan_annual": "subscription.plan.annual",
    "subscription_plan_monthly": "subscription.plan.monthly",
    "subscription_price_per_year_format": "subscription.price_per_year",
    "subscription_privacy_policy": "subscription.privacy_policy",
    "subscription_renews_on": "subscription.renews_on",
    "subscription_status_active": "subscription.status.active",
    "subscription_terms_of_use": "subscription.terms_of_use",
    "subscription_footer_renewal_disclaimer": "subscription.footer.renewal_disclaimer",
    "voice_error_permission": "speech_recognizer.error.microphone_permission_required",
    "voice_error_start": "speech_recognizer.error.failed_to_start_recording_short",
    "voice_error_empty": "error.recording.pending.audio_empty",
    "voice_processing_error": "error.recording.pending.unknown",
    "voice_processing_stage_transcribing_title": "voice_processing.stage.transcribing.title",
    "voice_processing_stage_transcribing_subtitle": "voice_processing.stage.transcribing.subtitle",
    "voice_processing_stage_refining_title": "voice_processing.stage.refining.title",
    "voice_processing_stage_refining_subtitle": "voice_processing.stage.refining.subtitle",
    "voice_processing_persistent_hint": "voice_processing.persistent_hint",
    "voice_start": "quick_capture.accessibility.record",
    "voice_refined": "note_detail.overlay.refined",
    "voice_show_original": "note_detail.overlay.show_original",
    "pending_recordings_title": "pending_recordings.title",
    "pending_recordings_empty": "pending_recordings.empty",
    "pending_recordings_save_as_note": "pending_recordings.save_as_note",
    "pending_recordings_saving": "pending_recordings.saving",
    "pending_recordings_saved": "pending_recordings.saved",
    "pending_recordings_toast_note_saved": "pending_recordings.toast.note_saved",
    "pending_recordings_toast_save_failed": "pending_recordings.toast.save_failed",
    "pending_recordings_error_unable_to_prepare_playback": "pending_recordings.error.unable_to_prepare_playback",
    "pending_recordings_error_unable_to_start_playback": "pending_recordings.error.unable_to_start_playback",
    "pending_recordings_error_transcription_failed": "error.recording.pending.unknown",
    "transcription_failure_title": "transcription.failure.title",
    "onboarding_login_prompt": "onboarding.flow.login.prompt",
    "onboarding_login_action": "onboarding.flow.login.action",
    "onboarding_page_save_video_title": "onboarding.flow.save_video.title",
    "onboarding_page_extract_title": "onboarding.flow.extract_ideas.title",
    "onboarding_page_hooks_title": "onboarding.flow.generate_hooks.stage.title",
    "onboarding_page_skills_title": "onboarding.flow.ai_skills.title",
    "subscription_onboarding_title": "subscription.onboarding.title",
    "subscription_cta_start_annual": "subscription.cta.start_annual",
    "creator_skills_title": "home.creator_skills.title",
    "recipes_title": "recipes.title",
    "note_detail_ai_skills_title": "note_detail.ai_skills.sheet.title",
    "note_detail_ai_skills_empty_title": "note_detail.ai_skills.empty.title",
    "note_detail_ai_skills_empty_message": "note_detail.ai_skills.empty.message",
    "creator_skills_no_notes": "home.recipe_picker.empty.message",
    "creator_skills_translate_title": "translate_sheet.title",
    "creator_skills_installed": "recipes.section.installed",
    "creator_skills_available": "recipes.section.available",
    "creator_skills_add": "recipes.action.add",
    "creator_skills_remove": "recipes.action.remove",
    "creator_skills_custom_description": "recipes.custom_skill",
    "creator_skills_custom_name": "recipes.create_sheet.name_placeholder",
    "creator_skills_custom_instruction": "recipes.create_sheet.prompt",
    "creator_skills_choose_note": "home.recipe_picker.choose_notes",
    "creator_skills_custom_create": "recipes.custom.create.title",
    "creator_skills_custom_badge": "recipes.custom.create.badge",
    "creator_skills_custom_subtitle": "recipes.custom.create.subtitle",
    "ai_skill_preview_title": "note_detail.ai_skills.preview.title",
    "ai_skill_preview_context_note": "note_detail.ai_skills.preview.note_context",
    "ai_skill_preview_context_selection": "note_detail.ai_skills.preview.selection_context",
    "ai_skill_error_title": "note_detail.ai_skills.error.title",
    "ai_skills_result_copy_action": "ai_skills.result.action.copy_block",
    "ai_skills_result_copied": "ai_skills.result.copy_success",
    "recipes_delete_skill_title": "recipes.alert.delete_skill.title",
    "recipes_delete_skill_message": "recipes.alert.delete_skill.message",
    "recipe_why_viral_name": "agent_recipe.why_viral.name",
    "recipe_summarize_name": "agent_recipe.summarize.name",
    "recipe_translate_name": "agent_recipe.translate.name",
    "recipe_humanizer_name": "agent_recipe.humanizer.name",
    "recipe_rewrite_name": "agent_recipe.rewrite.name",
    "recipe_style_match_name": "agent_recipe.style_match.name",
    "recipe_hook_generator_name": "agent_recipe.hook_generator.name",
    "recipe_caption_pack_name": "agent_recipe.caption_pack.name",
    "recipe_title_thumbnail_name": "agent_recipe.title_thumbnail.name",
    "recipe_repurpose_pack_name": "agent_recipe.repurpose_pack.name",
    "recipe_why_viral_description": "agent_recipe.why_viral.description",
    "recipe_summarize_description": "agent_recipe.summarize.description",
    "recipe_translate_description": "agent_recipe.translate.description",
    "recipe_humanizer_description": "agent_recipe.humanizer.description",
    "recipe_rewrite_description": "agent_recipe.rewrite.description",
    "recipe_style_match_description": "agent_recipe.style_match.description",
    "recipe_hook_generator_description": "agent_recipe.hook_generator.description",
    "recipe_caption_pack_description": "agent_recipe.caption_pack.description",
    "recipe_title_thumbnail_description": "agent_recipe.title_thumbnail.description",
    "recipe_repurpose_pack_description": "agent_recipe.repurpose_pack.description",
    "caption_pack_settings_title": "caption_pack.settings.title",
    "caption_pack_settings_platforms": "caption_pack.settings.platforms",
    "caption_pack_platform_tiktok": "caption_pack.platform.tiktok",
    "caption_pack_platform_instagram_reels": "caption_pack.platform.instagram_reels",
    "caption_pack_platform_youtube_shorts": "caption_pack.platform.youtube_shorts",
    "caption_pack_platform_youtube_long_video": "caption_pack.platform.youtube_long_video",
    "caption_pack_settings_goal": "caption_pack.settings.goal",
    "caption_pack_goal_start_discussion": "caption_pack.goal.start_discussion",
    "caption_pack_goal_get_saves": "caption_pack.goal.get_saves",
    "caption_pack_goal_get_shares": "caption_pack.goal.get_shares",
    "caption_pack_goal_drive_follows": "caption_pack.goal.drive_follows",
    "caption_pack_settings_tone": "caption_pack.settings.tone",
    "caption_pack_tone_casual_useful": "caption_pack.tone.casual_useful",
    "caption_pack_tone_educational": "caption_pack.tone.educational",
    "caption_pack_tone_bold": "caption_pack.tone.bold",
    "caption_pack_tone_story_driven": "caption_pack.tone.story_driven",
    "caption_pack_tone_creator_voice": "caption_pack.tone.creator_voice",
    "caption_pack_settings_output_style": "caption_pack.settings.output_style",
    "caption_pack_output_style_concise": "caption_pack.output_style.concise",
    "caption_pack_output_style_balanced": "caption_pack.output_style.balanced",
    "caption_pack_output_style_detailed": "caption_pack.output_style.detailed",
    "brand_voice_settings_title": "brand_voice.settings.title",
    "brand_voice_settings_tone_label": "brand_voice.settings.tone_label",
    "brand_voice_settings_tone_placeholder": "brand_voice.settings.tone_placeholder",
    "brand_voice_settings_tone_help": "brand_voice.settings.tone_help",
    "brand_voice_settings_audience_label": "brand_voice.settings.audience_label",
    "brand_voice_settings_audience_placeholder": "brand_voice.settings.audience_placeholder",
    "brand_voice_settings_audience_help": "brand_voice.settings.audience_help",
    "brand_voice_settings_cta_label": "brand_voice.settings.cta_label",
    "brand_voice_settings_cta_placeholder": "brand_voice.settings.cta_placeholder",
    "brand_voice_settings_cta_help": "brand_voice.settings.cta_help",
    "brand_voice_settings_avoid_label": "brand_voice.settings.avoid_label",
    "brand_voice_settings_avoid_help": "brand_voice.settings.avoid_help",
    "brand_voice_settings_sample_label": "brand_voice.settings.sample_label",
    "brand_voice_settings_sample_help": "brand_voice.settings.sample_help",
    "repurpose_pack_settings_title": "repurpose_pack.settings.title",
    "repurpose_pack_settings_formats": "repurpose_pack.settings.formats",
    "repurpose_pack_settings_thread_length": "repurpose_pack.settings.thread_length",
    "repurpose_pack_settings_tone": "repurpose_pack.settings.tone",
    "repurpose_pack_settings_cta": "repurpose_pack.settings.cta",
    "repurpose_pack_format_x_post": "repurpose_pack.format.x_post",
    "repurpose_pack_format_linkedin": "repurpose_pack.format.linkedin",
    "repurpose_pack_format_threads": "repurpose_pack.format.threads",
    "repurpose_pack_format_facebook_page": "repurpose_pack.format.facebook_page",
    "repurpose_pack_format_newsletter": "repurpose_pack.format.newsletter",
    "repurpose_pack_format_instagram_carousel": "repurpose_pack.format.instagram_carousel",
    "repurpose_pack_format_pinterest_pin": "repurpose_pack.format.pinterest_pin",
    "repurpose_pack_format_youtube_community": "repurpose_pack.format.youtube_community",
    "repurpose_pack_thread_length_short": "repurpose_pack.thread_length.short",
    "repurpose_pack_thread_length_medium": "repurpose_pack.thread_length.medium",
    "repurpose_pack_thread_length_long": "repurpose_pack.thread_length.long",
    "ai_chat_context_notes_format": "ai_chat.context_notes_format",
    "ai_chat_empty_title": "ai_chat.empty.ready_title",
    "ai_chat_empty_message": "ai_chat.empty.ready_message",
    "ai_chat_empty_no_notes_title": "ai_chat.empty.no_notes_title",
    "ai_chat_empty_no_notes_message": "ai_chat.empty.no_notes_message",
    "ai_chat_input_placeholder": "ai_chat.input_placeholder",
    "ai_chat_saved": "ai_chat.message.saved",
    "ai_chat_skills_title": "ai_chat.skills_title",
    "ai_chat_skills_empty": "ai_chat.skills_empty",
    "ai_chat_thinking": "ai_chat.thinking",
    "teleprompter_action_open": "note_detail.header.action.teleprompter",
    "teleprompter_accessibility_camera_settings": "teleprompter.accessibility.camera_settings",
    "teleprompter_accessibility_close": "teleprompter.accessibility.close",
    "teleprompter_action_edit_script": "teleprompter.action.edit_script",
    "teleprompter_action_preview": "teleprompter.action.preview",
    "teleprompter_action_prompt_settings": "teleprompter.action.prompt_settings",
    "teleprompter_script_empty_placeholder": "teleprompter.script.empty_placeholder",
    "teleprompter_camera_resolution": "teleprompter.camera.resolution",
    "teleprompter_prompt_speed": "teleprompter.prompt.speed",
    "teleprompter_prompt_font_size": "teleprompter.prompt.font_size",
    "teleprompter_prompt_text_color": "teleprompter.prompt.text_color",
    "teleprompter_prompt_slow": "teleprompter.prompt.slow",
    "teleprompter_prompt_fast": "teleprompter.prompt.fast",
    "teleprompter_prompt_small": "teleprompter.prompt.small",
    "teleprompter_prompt_large": "teleprompter.prompt.large",
    "teleprompter_camera_countdown": "teleprompter.camera.countdown",
    "teleprompter_camera_switch": "teleprompter.camera.switch",
    "teleprompter_countdown_none": "teleprompter.countdown.off",
    "teleprompter_countdown_three": "teleprompter.countdown.three",
    "teleprompter_countdown_five": "teleprompter.countdown.five",
    "teleprompter_start_recording": "teleprompter.accessibility.start_recording",
    "teleprompter_stop_recording": "teleprompter.accessibility.stop_recording",
    "teleprompter_clip_delete": "teleprompter.clip.delete",
    "teleprompter_text_color_white": "teleprompter.color.white",
    "teleprompter_text_color_yellow": "teleprompter.color.yellow",
    "teleprompter_text_color_black": "teleprompter.color.black",
    "teleprompter_text_color_pink": "teleprompter.color.pink",
    "teleprompter_text_color_green": "teleprompter.color.green",
    "teleprompter_text_color_blue": "teleprompter.color.blue",
    "teleprompter_text_color_purple": "teleprompter.color.purple",
    "teleprompter_editor_title": "teleprompter.editor.title",
    "teleprompter_preview_title": "teleprompter.preview.title",
    "teleprompter_preview_save_to_gallery": "teleprompter.preview.save_to_photos",
    "teleprompter_preview_saved": "teleprompter.preview.save_success",
    "teleprompter_preview_save_failed": "teleprompter.preview.save_failed",
    "teleprompter_preview_save_permission_denied": "teleprompter.preview.save_permission_denied",
    "teleprompter_permission_title": "teleprompter.permission.title",
    "teleprompter_permission_message": "teleprompter.permission.message",
    "teleprompter_permission_open_settings": "teleprompter.permission.open_settings",
    "teleprompter_error_title": "teleprompter.error.title",
    "teleprompter_error_camera_unavailable": "teleprompter.error.camera_unavailable",
    "teleprompter_error_export_failed": "teleprompter.error.export_failed",
    "teleprompter_error_low_storage": "teleprompter.error.low_storage",
    "teleprompter_error_permission_required": "teleprompter.error.permission_required",
    "teleprompter_error_record_failed": "teleprompter.error.record_failed",
    "teleprompter_error_recording_interrupted": "teleprompter.error.recording_interrupted",
    "teleprompter_error_too_many_clips": "teleprompter.error.too_many_clips",
    "note_export_markdown": "settings.export.format_markdown",
    "note_export_failed_title": "note_detail.alert.export_failed.title",
    "note_export_failed_message": "note_detail.export.error.unable_to_export_note",
    "settings_export_all_notes": "settings.data.export_all_notes",
    "settings_export_no_notes": "settings.export.no_notes",
    "settings_export_failed": "export.error.unable_to_export_notes",
    "settings_export_cta": "settings.export.cta",
    "settings_export_sheet_exporting": "settings.export.exporting",
    "settings_export_format": "settings.export.format",
    "settings_export_format_markdown": "settings.export.format_markdown",
    "settings_export_nav_title": "settings.export.nav_title",
    "settings_export_subtitle": "settings.export.subtitle",
    "settings_export_title": "settings.export.title",
    "settings_export_total_notes": "settings.export.total_notes",
    "export_progress_summary_format": "export.progress.summary",
    "export_success_summary": "export.success.summary",
    "export_progress_cancelled": "export.progress.cancelled",
    "export_progress_complete": "export.progress.complete",
    "settings_voice_title": "settings.voice.title",
    "settings_voice_auto": "settings.voice.mode.auto_detect",
    "settings_voice_prefer": "settings.voice.mode.preferred_language",
    "settings_voice_auto_help": "settings.voice.auto_help",
    "settings_voice_preferred_help": "settings.voice.preferred_help",
    "settings_voice_search": "settings.voice.search_placeholder",
    "settings_voice_not_set": "settings.voice.summary.not_set",
    "settings_send_feedback": "settings.support.send_feedback",
    "about_brand": "about.brand",
    "about_intro": "about.intro",
    "about_subtitle": "about.subtitle",
    "notification_import_ready_title": "notification.import_ready.title",
    "notification_import_ready_body": "notification.import_ready.body",
    "notification_first_creation_title": "notification.first_creation.title",
    "notification_first_creation_body": "notification.first_creation.body",
    "notification_weekly_topics_title": "notification.weekly_topics.title",
    "notification_weekly_topics_body": "notification.weekly_topics.body",
    "notification_permission_import_title": "notification.permission.import.title",
    "notification_permission_import_message": "notification.permission.import.message",
    "notification_permission_import_enable": "notification.permission.import.enable",
    "notification_permission_import_not_now": "notification.permission.import.not_now",
    "tags_color_option_format": "tag.color.accessibility",
    "trash_empty_confirm_title": "home.alert.empty_recycle_bin.title",
    "trash_empty_confirm_message": "home.alert.empty_recycle_bin.message",
}

# The iOS capture heading is intentionally styled as three adjacent spans. Keep
# Android's single Text resource sourced from the same three active iOS keys.
COMPOSITE_KEY_OVERRIDES = {
    "onboarding_page_capture_title": (
        "onboarding.flow.capture.title.prefix",
        "onboarding.flow.capture.title.highlight",
        "onboarding.flow.capture.title.suffix",
    ),
}


def normalized(value: str) -> str:
    value = value.replace("%1$s", "%@").replace("%2$s", "%@")
    value = value.replace("%1$d", "%lld").replace("%2$d", "%lld")
    value = value.replace("…", "...").replace("’", "'")
    return re.sub(r"\s+", " ", value).strip().lower()


def key_tokens(key: str) -> set[str]:
    ignored = {"action", "title", "message", "label", "placeholder", "format", "common"}
    return set(re.split(r"[._]+", key)) - ignored


def localized_value(entry: dict, language: str) -> str | None:
    unit = entry.get("localizations", {}).get(language, {}).get("stringUnit", {})
    return unit.get("value")


def restore_android_placeholders(localized: str, english: str) -> str:
    android_tokens, _ = scan_format_tokens(english)
    placeholders = [token for token in android_tokens if token.consumes_argument]
    if not placeholders:
        return localized
    by_type = {
        "s": [token.raw for token in placeholders if token.conversion.lower() == "s"],
        "d": [token.raw for token in placeholders if token.conversion.lower() == "d"],
    }
    by_index = {
        token.index: (token.raw, token.conversion.lower())
        for token in placeholders
        if token.index is not None and token.conversion.lower() in {"s", "d"}
    }
    positions = {"s": 0, "d": 0}

    def replace(match: re.Match[str]) -> str:
        kind = "s" if match.group("kind") == "@" else "d"
        index_text = match.group("index")
        if index_text:
            indexed = by_index.get(int(index_text))
            if indexed:
                indexed_placeholder, indexed_kind = indexed
                if indexed_kind == kind:
                    return indexed_placeholder
            return match.group(0)
        choices = by_type[kind]
        if not choices:
            return match.group(0)
        index = min(positions[kind], len(choices) - 1)
        positions[kind] += 1
        return choices[index]

    return re.sub(
        r"%(?:(?P<index>\d+)\$)?[-+ 0#,(]*\d*(?:\.\d+)?(?P<kind>lld|ld|d|@)",
        replace,
        localized,
    )


def android_xml_escape(value: str) -> str:
    value = value.replace("\n", "\\n")
    value = value.replace("'", "\\'")
    return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def choose_exact_key(android_name: str, english: str, ios_strings: dict) -> str | None:
    candidates = []
    for key, entry in ios_strings.items():
        ios_english = localized_value(entry, "en")
        if ios_english and normalized(ios_english) == normalized(english):
            overlap = len(key_tokens(android_name) & key_tokens(key))
            candidates.append((overlap, key))
    return max(candidates)[1] if candidates else None


def safe_localized_value(
    android_name: str,
    english: str,
    ios_key: str | None,
    ios_language: str,
    ios_strings: dict,
) -> str:
    """Return a compatible translation, falling back safely when iOS data is stale."""
    if not ios_key:
        return english

    ios_entry = ios_strings.get(ios_key)
    if ios_entry is None:
        print(
            f"warning: {android_name}: iOS key {ios_key!r} no longer exists; keeping English",
            file=sys.stderr,
        )
        return english

    value = localized_value(ios_entry, ios_language) or english
    value = restore_android_placeholders(value, english)
    token_errors = format_token_errors(value)
    if token_errors or placeholder_signature(value) != placeholder_signature(english):
        details = "; ".join(token_errors) if token_errors else "placeholder signature differs"
        print(
            f"warning: {android_name}: unsafe translation from {ios_key!r} ({details}); "
            "keeping English",
            file=sys.stderr,
        )
        return english
    return value


def safe_composite_localized_value(
    android_name: str,
    english: str,
    ios_keys: tuple[str, ...],
    ios_language: str,
    ios_strings: dict,
) -> str:
    """Join the active iOS styled spans into one safe Android string."""
    parts: list[str] = []
    for ios_key in ios_keys:
        ios_entry = ios_strings.get(ios_key)
        if ios_entry is None:
            print(
                f"warning: {android_name}: iOS key {ios_key!r} no longer exists; keeping English",
                file=sys.stderr,
            )
            return english
        value = localized_value(ios_entry, ios_language)
        if value is None:
            value = localized_value(ios_entry, "en")
        if value is None:
            return english
        parts.append(value)

    combined = "".join(parts).strip()
    combined = restore_android_placeholders(combined, english)
    token_errors = format_token_errors(combined)
    if token_errors or placeholder_signature(combined) != placeholder_signature(english):
        return english
    return combined


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("locale", choices=LOCALES)
    parser.add_argument(
        "--update-existing",
        action="store_true",
        help="Print an apply_patch payload that replaces only English fallbacks in an existing locale file.",
    )
    args = parser.parse_args()
    ios_language, values_dir = LOCALES[args.locale]

    ios_strings = json.loads(IOS_STRINGS.read_text())["strings"]
    android_root = ET.parse(ANDROID_STRINGS).getroot()
    plural_count = len(android_root.findall("plurals"))
    if plural_count and not args.update_existing:
        parser.error(
            f"full locale generation is disabled because the Android source contains "
            f"{plural_count} plurals; add strings and plurals manually, then run "
            "--update-existing and validate_localizations.py"
        )
    if plural_count:
        print(
            f"note: leaving {plural_count} existing plural resources unchanged; "
            "validate them with validate_localizations.py",
            file=sys.stderr,
        )

    translated = []
    for node in android_root.findall("string"):
        name = node.attrib["name"]
        english = "".join(node.itertext())
        composite_keys = COMPOSITE_KEY_OVERRIDES.get(name)
        if composite_keys:
            value = safe_composite_localized_value(
                name,
                english,
                composite_keys,
                ios_language,
                ios_strings,
            )
        else:
            ios_key = SEMANTIC_KEY_OVERRIDES.get(name) or choose_exact_key(name, english, ios_strings)
            value = safe_localized_value(name, english, ios_key, ios_language, ios_strings)
        translated.append((name, android_xml_escape(value)))

    target = f"android/app/src/main/res/{values_dir}/strings.xml"
    if args.update_existing:
        target_root = ET.parse(ROOT / target).getroot()
        current_values = {
            node.attrib["name"]: "".join(node.itertext())
            for node in target_root.findall("string")
        }
        changes = [
            (name, current_values[name], value)
            for name, value in translated
            if name in current_values
            and current_values[name] == next(
                "".join(node.itertext())
                for node in android_root.findall("string")
                if node.attrib["name"] == name
            )
            and android_xml_escape(current_values[name]) != value
        ]
        print("*** Begin Patch")
        print(f"*** Update File: {target}")
        for name, current, value in changes:
            print("@@")
            print(f'-    <string name="{name}">{android_xml_escape(current)}</string>')
            print(f'+    <string name="{name}">{value}</string>')
        print("*** End Patch")
        return

    print("*** Begin Patch")
    print(f"*** Add File: {target}")
    print("+<resources>")
    for name, value in translated:
        print(f'+    <string name="{name}">{value}</string>')
    print("+</resources>")
    print("*** End Patch")


if __name__ == "__main__":
    main()
