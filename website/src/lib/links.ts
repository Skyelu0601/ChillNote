export const storeLinks = {
  appStore: "https://apps.apple.com/us/app/chillnote-ai-quick-capture/id6758427839",
  googlePlay: "https://play.google.com/store/apps/details?id=com.sponteoai.chillscript",
} as const;

export function attributedStoreLink(
  platform: "appStore" | "googlePlay",
  medium: string,
  campaign: string
): string {
  const url = new URL(storeLinks[platform]);
  if (platform === "googlePlay") {
    url.searchParams.set(
      "referrer",
      new URLSearchParams({
        utm_source: "website",
        utm_medium: medium,
        utm_campaign: campaign,
      }).toString()
    );
  } else {
    url.searchParams.set("ct", `${medium}_${campaign}`.slice(0, 40));
    url.searchParams.set("mt", "8");
  }
  return url.toString();
}
