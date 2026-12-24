import type { Metadata } from "next";
import { MarketingShell } from "@/components/marketing-shell";

export const metadata: Metadata = {
  title: "Privacy Policy | ChillScript",
  description:
    "Read how ChillScript handles account data, notes, audio processing, AI requests, retention, and security.",
};

export default function PrivacyPage() {
  return (
    <MarketingShell>
      <article className="legal-document">
        <p className="eyebrow">Legal</p>
        <h1>Privacy Policy</h1>
        <p><strong>Last Updated:</strong> December 17, 2026</p>

        <p>
          <strong>Sponteoai</strong> respects your privacy and is committed to protecting it. This policy describes the
          information we may collect when you use <strong>ChillScript</strong>, including the iOS and Android apps,
          website, and related services.
        </p>

        <h2>1. Information We Collect</h2>
        <h3>Account Information</h3>
        <p>
          When you sign in, we collect the account identifiers and email address needed to authenticate you, sync your
          data, and send essential account or active-subscription messages. We send marketing email only when you choose
          to receive it, and you can unsubscribe at any time.
        </p>

        <h3>Notes and Text Content</h3>
        <p>
          Notes you save are stored securely so they can sync across devices. Text you intentionally submit to AI may be
          sent only for that requested action, such as rewriting, summarizing, translating, or running an AI Skill.
        </p>

        <h3>Audio Data</h3>
        <p>
          We process audio only when you actively record or transcribe. Raw audio is handled transiently for the active
          request and is not retained on our servers after processing is complete.
        </p>

        <h3>Device and Diagnostic Data</h3>
        <p>
          We collect device and compatibility information, and send sanitized crash reports to PostHog to find and
          fix stability problems. Reports include exception types, code call stacks, and app and operating system
          versions. Raw exception messages are removed before transmission. Limited diagnostic events may also be
          stored locally for debugging. We do not sell personal data or upload detailed behavioral tracking data to third-party
          advertising platforms.
        </p>

        <h3>Product Analytics</h3>
        <p>
          Our iOS and Android apps and public website use PostHog to measure app launches, foreground and background
          activity, anonymous page views, free-tool feature usage, store download clicks, app versions, and general
          device information. On mobile apps, a randomly generated identifier is used before sign-in; after sign-in, an
          internal account identifier links activity across your devices, and crash reports use these same identifiers
          so we can measure how many users are affected. On the public website, analytics run without tracking cookies
          using an ephemeral session identifier. We do not send note content, submitted media URLs, transcripts,
          recordings, email addresses, or login links to PostHog. Session recording is disabled.
        </p>

        <h3>Advertising Attribution</h3>
        <p>
          Earlier iOS and Android versions may use AppsFlyer to measure which advertising campaigns lead to app installs
          and subscriptions. AppsFlyer may process an AppsFlyer-generated identifier, device and app information, IP
          address, install or referral data, and campaign details. RevenueCat sends subscription lifecycle and revenue
          events to AppsFlyer so we can measure campaign performance. We do not send note content, recordings, email
          addresses, or login links for advertising attribution. Those iOS versions use AppsFlyer&apos;s no-IDFA SDK variant
          and do not request App Tracking Transparency permission for that integration.
        </p>

        <h2>2. How We Use Information</h2>
        <ul>
          <li>Authenticate your account and keep you signed in.</li>
          <li>Sync notes and topics across devices.</li>
          <li>Process AI features you intentionally request.</li>
          <li>Maintain performance, security, and compatibility.</li>
          <li>Understand app usage and improve the mobile experience.</li>
          <li>Measure app-install and subscription performance by advertising campaign.</li>
          <li>Send essential account and subscription communications.</li>
          <li>Send optional product news and offers when you have chosen to receive marketing email.</li>
        </ul>
        <p><strong>No Model Training:</strong> We and our third-party partners do not use your notes or recordings to train models.</p>

        <h2>3. AI Processing Disclosure</h2>
        <p>
          AI processing happens only when you intentionally use an AI feature and after you explicitly consent to AI data
          processing in the app. Voice transcription may send audio and technical parameters. Text AI features may send
          selected note text, prompt text, or source text needed to complete the specific request. Link import features
          may send the public URL you submit (such as a TikTok, Instagram, YouTube, or podcast link) so we can retrieve
          public captions, metadata, or media for transcription.
        </p>

        <h2>4. Third-Party Processors</h2>
        <p>
          ChillScript may send the minimum data needed for an active request to secure AI processors, including Google
          Gemini via Google Cloud, for transcription, summarization, note improvement, translation, and related AI tasks.
        </p>

        <p>
          When you submit a public social video link for import (such as TikTok, Instagram, or YouTube), ChillScript may
          send that public URL to Apify to fetch publicly available captions, media, or creator metadata needed to build
          your transcript. ChillScript does not send your private notes, voice recordings, or account credentials to
          Apify. See the <a className="inline-link" href="https://apify.com/privacy-policy">Apify privacy policy</a>.
        </p>

        <p>
          PostHog processes product analytics and crash diagnostic data in the United States. See the <a className="inline-link" href="https://posthog.com/privacy">PostHog privacy policy</a>.
        </p>

        <p>
          AppsFlyer processes mobile attribution data and receives subscription events from RevenueCat for campaign
          measurement. See the <a className="inline-link" href="https://www.appsflyer.com/legal/privacy-policy/">AppsFlyer privacy policy</a> and <a className="inline-link" href="https://www.revenuecat.com/privacy/">RevenueCat privacy policy</a>.
        </p>

        <p>
          Amazon Web Services processes email addresses and limited delivery metadata when Amazon Simple Email Service
          sends ChillScript account, subscription, or optional marketing messages. See the <a className="inline-link" href="https://aws.amazon.com/privacy/">AWS privacy notice</a>.
        </p>

        <h2>5. Data Retention and Security</h2>
        <ul>
          <li>Raw audio is processed transiently and is not retained on server disk after processing.</li>
          <li>Local temporary recordings may remain on your device for crash recovery or pending transcription and are deleted after successful processing or within 7 days.</li>
          <li>Text notes remain stored until you delete them or delete your account.</li>
          <li>Data is encrypted in transit using TLS/SSL.</li>
        </ul>

        <h2>6. Your Rights and Control</h2>
        <p>
          You may edit or delete note content at any time. You can permanently delete your account in the app settings
          or use our <a className="inline-link" href="/delete-account">account deletion page</a> if you no longer have access to the app.
          You can also unsubscribe from marketing email using the link in any marketing message. Unsubscribing from
          marketing does not disable essential account, security, or active-subscription messages.
        </p>

        <h2>7. Children's Privacy</h2>
        <p>ChillScript is not intended for children under 13, and we do not knowingly collect personal information from children under 13.</p>

        <h2>8. Contact</h2>
        <p>Questions about this policy? Contact us at <strong>support@chillnoteai.com</strong>.</p>
      </article>
    </MarketingShell>
  );
}
