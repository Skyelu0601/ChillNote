import type { MarketingWinbackKind } from "./emailMarketing.js";
import type { RenderedEmail } from "./emailTemplates.js";

type MarketingTemplateInput = {
  kind: MarketingWinbackKind;
  callToActionURL: string;
  unsubscribeURL: string;
  postalAddress: string;
};

type MarketingCopy = {
  subject: string;
  preheader: string;
  color: string;
  heading: string;
  paragraphs: string[];
  prompt?: string;
  button: string;
};

const COPY: Record<MarketingWinbackKind, MarketingCopy> = {
  marketing_winback_1: {
    subject: "Find a saved video by what someone said",
    preheader: "A few words from the video are enough, even if you’ve forgotten the title.",
    color: "#DAE8FF",
    heading: "Search your saved videos",
    paragraphs: [
      "Next time you save a video for research, share it to ChillScript. We’ll turn the audio into text and keep the original link with it.",
      "Say you’re looking for a video where someone mentioned a “day rate.” Search those two words in your notes, even if the video was called “A week in my life.”"
    ],
    button: "Search my notes"
  },
  marketing_winback_2: {
    subject: "You can now follow podcasts and YouTube channels in ChillScript",
    preheader: "Pick an episode and get the transcript without copying another link.",
    color: "#FFEDBC",
    heading: "New in Pro",
    paragraphs: [
      "We’ve added a Following tab for the shows and channels you come back to.",
      "Search for a podcast by name or paste a YouTube channel link. Once you follow it, you’ll see recent episodes there.",
      "Tap Transcribe on the one you want. The transcript goes to your Inbox, where you can search for a quote without replaying the episode."
    ],
    button: "Explore Following"
  },
  marketing_winback_3: {
    subject: "What should I film next?",
    preheader: "Ask Chillo for three ideas based on videos and podcasts you’ve saved.",
    color: "#D9F5E7",
    heading: "Chat with your library",
    paragraphs: [
      "Open Chillo in ChillScript and try asking about the videos and podcasts you’ve already transcribed.",
      "Pick one that sounds interesting and keep going. “For the second idea, did anyone in my notes have a different take?”"
    ],
    prompt: "“Look through the videos and podcasts I’ve saved. What are three topics worth making a video about? Show me which clips or episodes gave you each idea.”",
    button: "Ask Chillo"
  }
};

function escapeHTML(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderMarketingWinbackEmail(input: MarketingTemplateInput): RenderedEmail {
  const copy = COPY[input.kind];
  const paragraphs = [...copy.paragraphs];
  if (copy.prompt) paragraphs.splice(1, 0, copy.prompt);
  const body = paragraphs.map(paragraph => {
    const style = paragraph === copy.prompt
      ? "border-left:3px solid #2854EA;padding-left:16px;font-size:20px;line-height:30px;"
      : "";
    const content = escapeHTML(paragraph).replace(/\b(Following|Transcribe)\b/g, "<strong>$1</strong>");
    return `<p style="margin:0 0 20px;${style}">${content}</p>`;
  }).join("\n");
  const text = [
    copy.heading,
    ...paragraphs,
    `${copy.button}: ${input.callToActionURL}`,
    "ChillScript Creator Notes · Promotional email",
    input.postalAddress,
    `Manage email choices: ${input.unsubscribeURL}`,
    "Questions? Reply to this email or contact support@chillnoteai.com."
  ].join("\n\n");

  return {
    subject: copy.subject,
    text,
    html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${escapeHTML(copy.subject)}</title>
  <style>
    @media only screen and (max-width:520px) {
      .shell { padding:10px !important; }
      .banner { padding:20px 22px 14px !important; }
      .heading { font-size:24px !important; line-height:28px !important; }
      .folder { width:74px !important; }
      .content { padding:24px 22px !important; font-size:16px !important; line-height:25px !important; }
      .email-button { display:block !important; text-align:center !important; }
      .footer { padding:18px 22px !important; }
    }
  </style>
</head>
<body style="margin:0;background:#EEF1F6;color:#14213C;font-family:Arial,sans-serif">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHTML(copy.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#EEF1F6">
    <tr><td class="shell" align="center" style="padding:24px 12px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#FFFFFF" style="max-width:600px;border-radius:20px">
        <tr><td class="banner" bgcolor="${copy.color}" style="border-radius:20px 20px 0 0;padding:30px 42px 24px;background-image:linear-gradient(rgba(255,255,255,.42) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.42) 1px,transparent 1px);background-size:25px 25px">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="padding-right:8px"><img src="https://www.chillnoteai.com/assets/chillscript-logo.png" width="32" height="32" alt="" style="display:block;border-radius:8px"></td>
            <td style="font-size:21px;font-weight:bold;letter-spacing:-0.8px">ChillScript</td>
          </tr></table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="padding:16px 8px 0 0"><h1 class="heading" style="margin:0;font-size:37px;line-height:43px;letter-spacing:-1.3px">${escapeHTML(copy.heading)}</h1></td>
            <td align="right" style="padding-top:16px"><img class="folder" src="https://www.chillnoteai.com/assets/email-library.png" width="134" alt="" style="display:block;height:auto"></td>
          </tr></table>
        </td></tr>
        <tr><td class="content" style="padding:36px 42px;font-size:18px;line-height:28px">
          ${body}
          <a class="email-button" href="${escapeHTML(input.callToActionURL)}" style="display:inline-block;padding:15px 25px;border-radius:30px;background:#254FF0;color:white;text-decoration:none;font-size:16px;line-height:24px;font-weight:bold">${escapeHTML(copy.button)}&nbsp;&nbsp;&rarr;</a>
        </td></tr>
        <tr><td class="footer" style="padding:20px 42px;border-top:1px solid #EDF0F6;color:#53617A;font-size:12px;line-height:19px">
          ChillScript Creator Notes · Promotional email<br>
          ${escapeHTML(input.postalAddress)}<br>
          <a href="${escapeHTML(input.unsubscribeURL)}" style="color:#42516C">Manage email choices or unsubscribe</a><br>
          Questions? Reply to this email or contact <a href="mailto:support@chillnoteai.com" style="color:#42516C">support@chillnoteai.com</a>.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
  };
}
