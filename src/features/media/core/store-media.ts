import { fileRouteOf } from "../../../core/contract/file-keys.ts";
import { isRedditOrXLink, statusIdOf } from "../../../core/contract/links.ts";
import { isXImageUrl, isXProfileImage } from "../../../core/contract/x-images.ts";
import type { ClaimedJob, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { scanMarkdown } from "../../../core/kernel/markdown-images.ts";
import { type ImageRules, type MediaRowValue, prepareMedia } from "./article-images.ts";
import type { Concluded, Content } from "./details.ts";

const X_ORIGIN = "https://x.com/";

const ARTICLE_IMAGE_RULES: ImageRules = { stopAt: isRedditOrXLink, unsaved: null };

const X_PHOTO_RULES: ImageRules = {
  stopAt: (address) => !isXImageUrl(address) && !isXProfileImage(address),
  unsaved: "A photo was not saved.",
};

interface StoredMedia {
  readonly fetched: Concluded;
  readonly rows: readonly MediaRowValue[];
  readonly written: readonly string[];
}

type Found = Extract<Concluded, { status: "ok" }>;

interface PostTextPlan {
  readonly postText: string;
  readonly rows: readonly MediaRowValue[];
  readonly written: readonly string[];
}

const nothing = (fetched: Concluded): StoredMedia => ({ fetched, rows: [], written: [] });

function withContent(
  fetched: Readonly<Found>,
  content: Readonly<Content>,
  { rows, written }: Readonly<PostTextPlan>,
): StoredMedia {
  return { fetched: { ...fetched, found: { ...fetched.found, content } }, rows, written };
}

function attributionOf(
  thread: Readonly<Extract<Content, { kind: "thread" }>["thread"]>,
  rows: readonly MediaRowValue[],
) {
  if (!thread.xAttribution) return null;
  const stored = new Map(rows.map((row) => [row.sourceUrl, row.fileKey]));
  return Object.fromEntries(
    Object.entries(thread.xAttribution).map(([handle, profile]) => {
      const url = thread.profileImages?.[handle];
      const key = url === undefined ? null : (stored.get(url) ?? null);
      return [handle, { ...profile, picture: key === null ? null : fileRouteOf(key) }];
    }),
  );
}

async function storeThreadMedia(
  ports: JobPorts,
  job: Readonly<ClaimedJob>,
  fetched: Readonly<Found>,
  content: Readonly<Extract<Content, { kind: "thread" }>>,
  deadline: AbortSignal,
): Promise<StoredMedia> {
  const { postText } = content.thread;

  if (postText === null || statusIdOf(job.address) === null) return nothing(fetched);

  const images = scanMarkdown(postText, false).images.filter(({ destination }) =>
    isXImageUrl(destination),
  );

  const profileImages = Object.values(content.thread.profileImages ?? {});
  if (images.length === 0 && profileImages.length === 0) return nothing(fetched);

  const plan = await prepareMedia(
    ports,
    job.imagePrefix,
    { postText, videos: [], images, profileImages, url: X_ORIGIN, rules: X_PHOTO_RULES },
    deadline,
  );

  const xAttribution = attributionOf(content.thread, plan.rows);
  return withContent(
    fetched,
    { ...content, thread: { ...content.thread, postText: plan.postText, xAttribution } },
    plan,
  );
}

export async function storeMedia(
  ports: JobPorts,
  job: Readonly<ClaimedJob>,
  fetched: Readonly<Concluded>,
  deadline: AbortSignal,
): Promise<StoredMedia> {
  const content = fetched.status === "ok" ? fetched.found.content : null;

  if (fetched.status !== "ok" || content === null) return nothing(fetched);

  if (content.kind === "thread") return storeThreadMedia(ports, job, fetched, content, deadline);

  if (content.kind !== "article" && content.kind !== "page") return nothing(fetched);

  const plan = await prepareMedia(
    ports,
    job.imagePrefix,
    { ...content, rules: ARTICLE_IMAGE_RULES },
    deadline,
  );

  return withContent(fetched, { ...content, postText: plan.postText }, plan);
}
