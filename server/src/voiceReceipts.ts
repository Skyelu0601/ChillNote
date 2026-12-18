import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";

const prefixes = {
  voice: "Process this voice transcript into clean, directly usable text.\n\nVoice transcript:\n",
  media: "Polish this media transcript for an AI creator note.\n\nRaw transcript:\n"
};
const day = 86_400_000;
type Tx = Prisma.TransactionClient;
export type Claim = { userId: string; key: string; lease: string };
type Result = { kind: "run"; claim: Claim } | { kind: "replay"; text: string }
  | { kind: "denied"; balance: number } | { kind: "busy" } | { kind: "expired" } | { kind: "missing" };

export function audioKey(userId: string, audio: string) {
  const bytes = Buffer.from(audio, "base64");
  if (!bytes.length) return null;
  return "audio:" + createHash("sha256").update(userId + "\0").update(bytes).digest("hex");
}

export function voiceReceipts(db: PrismaClient, initial: number, cost: number, secret: string) {
  if (!secret) throw new Error("Missing receipt encryption secret");
  const derive = (purpose: string) => createHmac("sha256", secret).update("voice-receipts/v1/" + purpose).digest();
  const encryptionKey = derive("replay");
  const polishKey = (userId: string, prompt: string) => {
    // iOS strips leading timestamps before polishing. Android keeps them.
    if (prompt.startsWith(prefixes.voice)) {
      const text = prompt.slice(prefixes.voice.length).trim().replace(/^(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*)+/gm, "");
      prompt = prefixes.voice + text.trim();
    }
    return "polish:" + createHmac("sha256", derive("prompt")).update(userId + "\0" + prompt.trim().normalize()).digest("hex");
  };

  function seal({ userId, key }: Claim, text: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey, iv);
    cipher.setAAD(Buffer.from(JSON.stringify([userId, key])));
    const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  }

  function open(userId: string, key: string, value: Buffer) {
    const cipher = createDecipheriv("aes-256-gcm", encryptionKey, value.subarray(0, 12));
    cipher.setAAD(Buffer.from(JSON.stringify([userId, key])));
    cipher.setAuthTag(value.subarray(12, 28));
    return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString("utf8");
  }

  // Serialize only short ledger operations. Never hold a row lock during AI calls.
  function locked<T>(userId: string, action: (tx: Tx, balance: number) => Promise<T>) {
    return db.$transaction(async tx => {
      await tx.$executeRaw`INSERT INTO "UserCredits" ("userId","balance","initialGrantAmount","updatedAt")
        VALUES (${userId},${initial},${initial},NOW()) ON CONFLICT ("userId") DO NOTHING`;
      const [row] = await tx.$queryRaw<{balance:number}[]>`SELECT balance FROM "UserCredits"
        WHERE "userId"=${userId} FOR UPDATE`;
      return action(tx, row.balance);
    });
  }
  const unused = (tx: Tx, userId: string) => tx.voiceCreditReceipt.findFirst({
    where: { userId, state: "ready", key: { startsWith: "open:" } }, orderBy: { createdAt: "asc" }
  });
  const debit = (tx: Tx, userId: string) => tx.userCredits.update({
    where: { userId }, data: { balance: { decrement: cost } }
  });

  // Old clients have no recording ID. Repeated preflights share an unused debit.
  // Additional distinct uploads must fund themselves once that debit is claimed.
  async function reserve(userId: string) {
    return locked(userId, async (tx, balance) => {
      if (await unused(tx, userId)) return { allowed: true, balance };
      if (balance < cost) return { allowed: false, balance };
      await debit(tx, userId);
      await tx.voiceCreditReceipt.create({ data: { userId, key: "open:" + randomUUID(), cost, state: "ready" } });
      return { allowed: true, balance: balance - cost };
    });
  }

  async function claim(userId: string, key: string, timeout: number): Promise<Result> {
    return locked<Result>(userId, async (tx, balance) => {
      const where = { userId_key: { userId, key } };
      const row = await tx.voiceCreditReceipt.findUnique({ where });
      if (row?.state === "done") {
        if (!row.replay || Date.now() - row.updatedAt.getTime() >= day) return { kind: "expired" };
        return { kind: "replay", text: open(userId, key, row.replay) };
      }
      if (row?.leaseUntil && row.leaseUntil.getTime() > Date.now()) return { kind: "busy" };
      const lease = randomUUID();
      const leaseUntil = new Date(Date.now() + Math.max(300_000, timeout + 60_000));
      const data = { key, state: "processing", lease, leaseUntil };
      if (row) {
        // Reclaim an interrupted worker without a second debit.
        await tx.voiceCreditReceipt.update({ where, data });
      } else {
        if (!key.startsWith("audio:")) return { kind: "missing" };
        const prepaid = await unused(tx, userId);
        if (prepaid) {
          await tx.voiceCreditReceipt.update({ where: { userId_key: { userId, key: prepaid.key } }, data });
        } else {
          if (balance < cost) return { kind: "denied", balance };
          await debit(tx, userId);
          await tx.voiceCreditReceipt.create({ data: { userId, cost, ...data } });
        }
      }
      return { kind: "run", claim: { userId, key, lease } };
    });
  }

  async function grant(tx: Tx, userId: string, prompt: string) {
    const key = polishKey(userId, prompt);
    await tx.voiceCreditReceipt.createMany({ data: [{ userId, key, state: "ready", cost: 0 }], skipDuplicates: true });
    // A new paid recording can produce the same transcript as an earlier one.
    await tx.voiceCreditReceipt.updateMany({ where: { userId, key, state: "done" },
      data: { state: "ready", replay: null } });
  }

  async function finish(ticket: Claim, text: string, includePolish: boolean) {
    if (!text.trim()) throw new Error("Empty AI result");
    await db.$transaction(async tx => {
      const done = await tx.voiceCreditReceipt.updateMany({ where: { ...ticket, state: "processing" },
        data: { state: "done", lease: null, leaseUntil: null, replay: seal(ticket, text) } });
      if (!done.count) throw new Error("Stale receipt lease");
      if (includePolish) await grant(tx, ticket.userId, prefixes.voice + text.trim());
    });
  }

  async function fail(ticket: Claim) {
    const { userId, key } = ticket;
    await locked(userId, async tx => {
      const row = await tx.voiceCreditReceipt.findFirst({ where: { ...ticket, state: "processing" } });
      if (!row) return;
      const where = { ...ticket, state: "processing" };
      if (row.cost === 0) {
        await tx.voiceCreditReceipt.updateMany({ where, data: { state: "ready", lease: null, leaseUntil: null } });
      } else if ((await tx.voiceCreditReceipt.deleteMany({ where })).count) {
        await tx.userCredits.update({ where: { userId }, data: { balance: { increment: row.cost } } });
      }
    });
  }

  return {
    reserve, claim, finish, fail,
    followup(userId: string, prompt: string) {
      if (!Object.values(prefixes).some(prefix => prompt.startsWith(prefix))) return null;
      return polishKey(userId, prompt);
    },
    async media(userId: string, text: string) {
      const value = text.trim();
      let end = value.length;
      if (end > 30000) {
        let count = 0;
        for (const part of new Intl.Segmenter().segment(value)) {
          if (++count > 30000) { end = part.index; break; }
        }
      }
      await db.$transaction(tx => grant(tx, userId, prefixes.media + value.slice(0, end)));
    },
    async prune() {
      await db.$executeRaw`UPDATE "VoiceCreditReceipt" SET replay=NULL
        WHERE state='done' AND replay IS NOT NULL AND "updatedAt" < NOW() - INTERVAL '24 hours'`;
    }
  };
}
