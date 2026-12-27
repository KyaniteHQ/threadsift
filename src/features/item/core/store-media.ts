import { isRedditOrXLink, statusIdOf } from "../../../core/contract/links.ts";
import {
  PHOTO_NOT_SAVED,
  X_AUTHOR_PICTURES_MAX,
  isXImageUrl,
  isXProfileImage,
} from "../../../core/contract/x-images.ts";
import type { ClaimedIntakeJob, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { offsetAfter, scanMarkdown } from "../../../core/kernel/markdown-images.ts";
import { PageReadTimeout } from "../../../core/kernel/page-read-timeout.ts";
import type { Concluded, Content } from "../../source/core/details.ts";
import { prepareMedia } from "./article-images.ts";
import type { ImageRules, MediaRowValue } from "./article-images.ts";
import { savedImagesOf } from "./media-writes.ts";

const COUNT_DEADLINE_MS = 30_000;

const UNCOUNTED = 0;

const X_ORIGIN = "https://x.com/";

const ARTICLE_IMAGE_RULES: ImageRules = { stopAt: isRedditOrXLink, unsaved: null };

const X_PHOTO_RULES: ImageRules = {
  stopAt: (address) => !isXImageUrl(address) && !isXProfileImage(address),
  unsaved: PHOTO_NOT_SAVED,
};

interface StoredMedia {
  readonly fetched: Concluded;
  readonly rows: ReadonlyArray<MediaRowValue>;
  readonly written: ReadonlyArray<string>;
}

type Found = Extract<Concluded, { status: "ok" }>;

interface PostTextPlan {
  readonly postText: string;
  readonly rows: ReadonlyArray<MediaRowValue>;
  readonly written: ReadonlyArray<string>;
}

const nothing = (fetched: Concluded): StoredMedia => ({ fetched, rows: [], written: [] });

function imageSink(ports: JobPorts, job: Readonly<ClaimedIntakeJob>) {
  return { ...ports, savedImages: () => savedImagesOf(ports.db, job.itemId) };
}

function withContent(
  fetched: Readonly<Found>,
  content: Readonly<Content>,
  { rows, written }: Readonly<PostTextPlan>,
): StoredMedia {
  return { fetched: { ...fetched, found: { ...fetched.found, content } }, rows, written };
}

async function storeThreadMedia(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  fetched: Readonly<Found>,
  content: Readonly<Extract<Content, { kind: "thread" }>>,
  deadline: AbortSignal,
): Promise<StoredMedia> {
  const { thread } = content;
  const { postText } = thread;

  if (thread.source !== "x" || postText === null || statusIdOf(job.address) === null) {
    return nothing(fetched);
  }

  const images = scanMarkdown(postText, false).images.filter(({ destination }) =>
    isXImageUrl(destination),
  );

  const pictures = (thread.authors ?? [])
    .flatMap((author) => (author.pictureSource === null ? [] : [author.pictureSource]))
    .slice(0, X_AUTHOR_PICTURES_MAX);
  if (images.length === 0 && pictures.length === 0) return nothing(fetched);

  const plan = await prepareMedia(
    imageSink(ports, job),
    job.imagePrefix,
    {
      postText,
      videos: [],
      images,
      pictures,
      url: X_ORIGIN,
      rules: X_PHOTO_RULES,
    },
    deadline,
  );

  const posts = thread.posts.map((post) => ({
    ...post,
    start: offsetAfter(plan.edits, post.start),
    end: offsetAfter(plan.edits, post.end),
  }));

  return withContent(
    fetched,
    { ...content, thread: { ...thread, postText: plan.postText, posts } },
    plan,
  );
}

async function countedWords(pages: JobPorts["pages"], postText: string): Promise<number> {
  try {
    return await pages.words(postText, AbortSignal.timeout(COUNT_DEADLINE_MS));
  } catch (error) {
    if (error instanceof PageReadTimeout) return UNCOUNTED;

    throw error;
  }
}

export async function storeMedia(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  fetched: Readonly<Concluded>,
  deadline: AbortSignal,
): Promise<StoredMedia> {
  const content = fetched.status === "ok" ? fetched.found.content : null;

  if (fetched.status !== "ok" || content === null) return nothing(fetched);

  if (content.kind === "thread") return storeThreadMedia(ports, job, fetched, content, deadline);

  if (content.kind !== "article" && content.kind !== "page") return nothing(fetched);

  const plan = await prepareMedia(
    imageSink(ports, job),
    job.imagePrefix,
    { ...content, rules: ARTICLE_IMAGE_RULES },
    deadline,
  );

  const { postText } = plan;

  return withContent(
    fetched,
    content.kind === "article"
      ? { ...content, postText, articleWords: await countedWords(ports.pages, postText) }
      : { ...content, postText },
    plan,
  );
}
