import { topicPath } from "../../../src/core/contract/topic-path.ts";
import { TOPIC_PAGE, topicLinkLabel } from "../base/topic-text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";

export function TopicLink({
  name,
  topicKey,
  className = "rd-topic",
}: Readonly<{ name: string; topicKey: string; className?: string }>) {
  return (
    <InternalLink className={className} to={topicPath(topicKey)} aria-label={topicLinkLabel(name)}>
      <bdi dir="auto">{name}</bdi>
    </InternalLink>
  );
}

export function TopicPageLink({ topicKey }: Readonly<{ topicKey: string }>) {
  return (
    <InternalLink className="fl-link" to={topicPath(topicKey)}>
      {TOPIC_PAGE.openPage}
    </InternalLink>
  );
}
