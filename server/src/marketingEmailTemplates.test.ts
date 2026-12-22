import assert from "node:assert/strict";
import test from "node:test";
import { renderMarketingWinbackEmail } from "./marketingEmailTemplates.js";

const unsubscribeURL = "https://api.chillnoteai.com/email/unsubscribe?token=test-token";

test("all win-back templates contain one CTA and a real unsubscribe URL", () => {
  const expectations = [
    ["marketing_winback_1", "Find a saved video by what someone said", "Search my notes", "day rate"],
    ["marketing_winback_2", "You can now follow podcasts and YouTube channels in ChillScript", "Explore Following", "YouTube channel link"],
    ["marketing_winback_3", "What should I film next?", "Ask Chillo", "Show me which clips or episodes"]
  ] as const;

  for (const [kind, subject, button, excerpt] of expectations) {
    const email = renderMarketingWinbackEmail({
      kind,
      callToActionURL: "https://www.chillnoteai.com",
      unsubscribeURL,
      postalAddress: "ChillScript, 123 Test Street, Test City"
    });
    assert.equal(email.subject, subject);
    assert.equal(email.html.match(/class="email-button"/g)?.length, 1);
    assert.ok(email.html.includes(`href="${unsubscribeURL}"`));
    assert.ok(email.html.includes(`>${button}&nbsp;`));
    assert.ok(email.text.includes(`${button}: https://www.chillnoteai.com`));
    for (const content of [email.html, email.text]) {
      assert.ok(content.includes(excerpt));
      assert.ok(content.includes("ChillScript, 123 Test Street, Test City"));
    }
    assert.match(email.html, /Manage email choices/);
    assert.match(email.html, /test-token/);
    assert.match(email.text, /Manage email choices: https:\/\/api\.chillnoteai\.com/);
  }
});

test("marketing URLs are HTML escaped", () => {
  const email = renderMarketingWinbackEmail({
    kind: "marketing_winback_1",
    callToActionURL: "https://example.com/?a=1&b=<unsafe>",
    unsubscribeURL: "https://example.com/unsubscribe?a=1&b=<unsafe>",
    postalAddress: "123 Test Street & <unsafe>"
  });
  assert.doesNotMatch(email.html, /<unsafe>/);
  assert.match(email.html, /&amp;b=&lt;unsafe&gt;/);
});
