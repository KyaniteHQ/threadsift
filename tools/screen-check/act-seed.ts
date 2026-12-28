import { codePointCount } from "../../src/core/contract/code-points.ts";
import { selectorAt } from "../../src/core/contract/highlight-anchor.ts";
import { ItemDetailResponseSchema } from "../../src/core/contract/item-route-wire.ts";
import { projectText } from "../../src/core/contract/text-projection.ts";
import type { Instance } from "../sample-instance/instance.ts";
import { pasteAll } from "../sample-instance/seed.ts";

export const RIGHT_TO_LEFT = {
  topic: "גיבוי ביתי",
  title: "מבחן שחזור חודשי תופס את מה שהגיבוי מדווח כהצלחה",
  author: "דנה כהן",
  sentence: "שחזור קטן בכל חודש מוכיח שהגיבוי באמת עובד.",
} as const;

const NOTE = "לבדוק את זה שוב בחודש הבא";

export async function seedRightToLeft(instance: Readonly<Instance>): Promise<number> {
  const { author, sentence, title, topic } = RIGHT_TO_LEFT;
  const { rtl: id } = await pasteAll(instance, [
    {
      key: "rtl",
      url: "https://homelab-notes.example/right-to-left",
      page: {
        title,
        author,
        markdown: `## ${title}\n\n${Array.from({ length: 80 }, () => sentence).join(" ")}\n\n- ${sentence}\n- ${sentence}`,
      },
      digest: {
        title,
        topic,
        tags: ["גיבוי"],
        summary: `${sentence}\n${sentence}`,
        keyPoints: [sentence],
      },
    },
  ]);

  if (id === undefined) throw new Error("The right-to-left Item was not saved.");

  const path = `/api/items/${String(id)}`;

  await instance.send("PUT", `${path}/note`, { body: NOTE, revision: 0 });

  const { item } = ItemDetailResponseSchema.parse(await instance.send("GET", path));
  const text = projectText(item.postText ?? "");
  const exact = sentence.slice(0, 12);

  await instance.send("POST", `${path}/highlights`, {
    target: { kind: "post" },
    revision: item.highlights.revisions.post,
    selector: { ...selectorAt(text, codePointCount(text, text.indexOf(exact)), exact.length) },
  });
  await instance.send("POST", "/api/tokens", { name: topic, scopes: ["read"] });

  return id;
}
